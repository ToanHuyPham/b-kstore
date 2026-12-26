import { useState } from 'react';
import type { FolderPlan, FolderSection } from './commands';
import { Dialog } from './Dialog';

type Props = {
  plan: FolderPlan;
  /** Tên Sách đang mở, để thêm vào đó. `null` là tạo Sách mới. */
  bookTitle: string | null;
  /** `title` là tên Sách mới, hoặc tên Mục cho các file nằm ngay trong thư mục khi thêm vào Sách có sẵn. */
  onAdd: (title: string, sections: FolderSection[]) => void;
  onClose: () => void;
};

/** Các loại file bị bỏ qua, ví dụ "Bỏ qua 7 file app không đọc được: .exe (5), không có đuôi (2)." */
function skippedText({ skipped, unreadable }: FolderPlan): string {
  const total = skipped.reduce((n, s) => n + s.count, 0);
  const kinds = skipped.slice(0, 5).map((s) => `${s.ext ? '.' + s.ext : 'không có đuôi'} (${s.count})`);
  if (skipped.length > kinds.length) kinds.push('…');
  const files = total ? `Bỏ qua ${total} file app không đọc được: ${kinds.join(', ')}.` : '';
  return [files, unreadable ? `Không mở được ${unreadable} thư mục con.` : ''].filter(Boolean).join(' ');
}

/** Xem trước khi thêm cả thư mục (US-47): thư mục con nào thành Mục nào, bao nhiêu file, bỏ chọn được từng Mục. */
export function FolderDialog({ plan, bookTitle, onAdd, onClose }: Props) {
  const [title, setTitle] = useState(plan.title);
  const [off, setOff] = useState<ReadonlySet<number>>(new Set());
  const chosen = plan.sections.filter((_, i) => !off.has(i));
  const count = chosen.reduce((n, s) => n + s.paths.length, 0);
  const skipped = skippedText(plan);
  const hasLoose = plan.sections.some((s) => s.title === null);
  const naming = bookTitle === null || hasLoose;

  function toggle(i: number) {
    const next = new Set(off);
    if (!next.delete(i)) next.add(i);
    setOff(next);
  }

  return (
    <Dialog
      title={bookTitle === null ? 'Thêm cả thư mục thành Sách mới' : `Thêm cả thư mục vào Sách ${bookTitle}`}
      onClose={onClose}
      footer={
        <>
          <span className="gap" />
          <button type="button" onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="primary" disabled={count === 0 || !title.trim()} onClick={() => onAdd(title.trim(), chosen)}>
            Thêm {count} file
          </button>
        </>
      }
    >
      {plan.sections.length === 0 ? (
        <p className="lead">Thư mục này không có file nào app đọc được.</p>
      ) : (
        <>
          {naming && (
            <label className="field">
              <span>{bookTitle === null ? 'Tên Sách' : 'Tên Mục cho file nằm ngoài thư mục con'}</span>
              <input type="text" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </label>
          )}
          <ul className="folder-list" aria-label="Mục sẽ có">
            {plan.sections.map((s, i) => (
              <li key={i}>
                <label>
                  <input type="checkbox" checked={!off.has(i)} onChange={() => toggle(i)} />
                  <span>{s.title ?? (bookTitle === null ? 'Nội dung' : title)}</span>
                  <small>{s.paths.length} file</small>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      {skipped && <p className="hint">{skipped}</p>}
      <p className="hint">App chép file vào Thư viện. Thư mục của bạn giữ nguyên.</p>
    </Dialog>
  );
}
