/**
 * Đọc chữ trong ảnh của PDF scan (US-50), chạy ở phía sau trong lúc người dùng đọc tiếp. Mỗi lúc một Tài liệu.
 * Vẽ từng Trang bằng pdf.js, gửi ảnh xám sang Rust; Rust nhờ Windows đọc chữ rồi ghi luôn, nên dừng lúc nào cũng được.
 */
import { useSyncExternalStore } from 'react';
import type { ApiError } from './api';
import { originalUrl } from './bookdoc';
import { ocrPage, ocrPending, type OpenedDocument } from './commands';

export type OcrJob = {
  documentId: number;
  revisionId: number;
  title: string;
  done: number;
  total: number;
  running: boolean;
  /** Vì sao dừng, hoặc có Trang nào không đọc được. */
  note: string | null;
};

let job: OcrJob | null = null;
let stopping = false;
const listeners = new Set<() => void>();
function set(next: OcrJob | null) {
  job = next;
  listeners.forEach((l) => l());
}

/** Lần đọc chữ đang chạy hay vừa xong. */
export const useOcrJob = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => job,
  );

/** Dừng sau Trang đang đọc. */
export const stopOcr = () => void (stopping = true);

type Doc = Pick<OpenedDocument, 'id' | 'revision_id' | 'title'>;

export async function startOcr(doc: Doc) {
  if (job?.running) return;
  stopping = false;
  let now: OcrJob = { documentId: doc.id, revisionId: doc.revision_id, title: doc.title, done: 0, total: 0, running: true, note: null };
  const update = (change: Partial<OcrJob>) => set((now = { ...now, ...change }));
  update({});
  let failed = 0;
  try {
    const pages = await ocrPending(doc.id, doc.revision_id);
    update({ total: pages.length });
    // pdf.js nặng nên chỉ nạp khi cần.
    const { PageImages } = await import('./read/pageImages');
    const images = new PageImages(originalUrl(doc.revision_id));
    try {
      for (const page of pages) {
        if (stopping) break;
        const { width, height, gray } = await images.page(page);
        try {
          await ocrPage(doc.id, doc.revision_id, page, width, height, gray);
          update({ done: now.done + 1 });
        } catch (e) {
          if ((e as ApiError).code !== 'OCR_FAILED') throw e;
          failed++;
        }
      }
    } finally {
      await images.close();
    }
    update({ running: false, note: failed ? `${failed} Trang không đọc được chữ.` : null });
  } catch (e) {
    update({ running: false, note: (e as Partial<ApiError>).code ? (e as ApiError).message : 'Không đọc được PDF này. File có thể đã hỏng.' });
  }
}

/** Cho test: quên lần đọc trước. */
export function resetOcr() {
  stopping = true;
  set(null);
}
