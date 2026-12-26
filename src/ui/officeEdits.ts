/**
 * Lấy bản vừa lưu trong Word, Excel, PowerPoint về (US-40). Rust nhìn file mỗi giây và báo `saved`; ở đây gọi `office_take`,
 * đọc file y như lúc Thêm file, rồi `import_commit` thành bản đang dùng.
 */
import { useEffect, useRef, useState } from 'react';
import type { ApiError } from './api';
import { importCancel, importCommit, officeTake, type OfficeApp } from './commands';
import { convertItem } from './importer';
import { onDocumentChanged } from './windowEvents';

export const OFFICE_NAME: Record<OfficeApp, string> = { word: 'Word', excel: 'Excel', powerpoint: 'PowerPoint' };

/** Việc lấy bản vừa lưu của một Tài liệu. `error` là lý do lần gần nhất không lấy được. */
export type Taking = { busy: boolean; error: string | null };

/** Câu của Thêm file nói "thêm lại"; ở đây việc cần làm là lưu lại. */
const reason = (e: ApiError, app: string) =>
  e.code === 'FILE_PASSWORD' ? `File này có password. Hãy bỏ password trong ${app} rồi lưu lại.` : e.message;

/** Lấy một bản, trả về số Bookmark vừa mất chỗ. `null` khi file đang bị Office giữ: Rust sẽ báo lại. Lỗi thì ném ra, bản đang dùng vẫn như cũ. */
async function take(documentId: number, beforeCommit: () => Promise<void>): Promise<number | null> {
  const item = await officeTake(documentId);
  if (!item) return null;
  if (item.state === 'rejected' || !item.item_id) throw item.error ?? new Error('Không dùng được file này.');
  try {
    const { converted, failure } = await convertItem({ ...item, item_id: item.item_id });
    await beforeCommit();
    return (await importCommit(item.item_id, true, converted, failure)).lost_bookmarks;
  } catch (e) {
    // Ghi lỗi thì Rust đã bỏ file; lỗi trước đó thì file còn trong tmp/.
    void importCancel([item.item_id]).catch(() => {});
    throw e;
  }
}

/**
 * Nghe Rust báo, mỗi Tài liệu mỗi lúc lấy một bản. `onTaken` khi bản mới đã thành bản đang dùng,
 * `onClosed` khi hết lần sửa; `keptDir` là thư mục còn giữ file người dùng lưu thành tên khác.
 */
export function useOfficeEdits(hooks: {
  beforeCommit: () => Promise<void>;
  onTaken: (documentId: number, lostBookmarks: number) => void;
  onClosed: (documentId: number, keptDir: string | null) => void;
}): { takings: Record<number, Taking>; forget: (documentId: number) => void } {
  const [takings, setTakings] = useState<Record<number, Taking>>({});
  const latest = useRef(hooks);
  latest.current = hooks;

  useEffect(() => {
    const busy = new Set<number>();
    const set = (id: number, taking: Taking) => setTakings((all) => ({ ...all, [id]: taking }));
    return onDocumentChanged(({ document_id: id, app, change, kept_dir }) => {
      if (change === 'closed') {
        set(id, { busy: false, error: null });
        latest.current.onClosed(id, kept_dir);
        return;
      }
      // Đang lấy thì thôi: lưu thêm lần nữa trong lúc đó, Rust vẫn báo lại sau khi xong.
      if (busy.has(id)) return;
      busy.add(id);
      set(id, { busy: true, error: null });
      take(id, () => latest.current.beforeCommit())
        .then(
          (lost) => {
            set(id, { busy: false, error: null });
            if (lost !== null) latest.current.onTaken(id, lost);
          },
          (e: ApiError) => set(id, { busy: false, error: reason(e, OFFICE_NAME[app]) }),
        )
        .finally(() => busy.delete(id));
    });
  }, []);

  /** Người dùng đã bỏ bản không lấy được: thôi báo lỗi của nó, kẻo lần sửa sau vẫn hiện. */
  const forget = (documentId: number) => setTakings((all) => ({ ...all, [documentId]: { busy: false, error: null } }));
  return { takings, forget };
}
