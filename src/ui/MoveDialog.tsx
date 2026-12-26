import { useEffect, useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { bookGet, booksList, type BookDetail, type BookSummary } from './commands';
import { Dialog } from './Dialog';

type Props = {
  count: number;
  /** Sách đang mở, chọn sẵn. */
  book: BookDetail;
  busy: boolean;
  /** `place` là "Sách › Mục", để báo khi xong. */
  onMove: (sectionId: number, place: string) => void;
  onClose: () => void;
};

/** Chọn Sách và Mục để chuyển Tài liệu tới (US-26). */
export function MoveDialog({ count, book, busy, onMove, onClose }: Props) {
  const [books, setBooks] = useState<BookSummary[]>([book]);
  const [target, setTarget] = useState(book);
  const [sectionId, setSectionId] = useState(book.sections[0].id);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    booksList(null).then(setBooks, (e: ApiError) => setError(e.message));
  }, []);

  async function choose(bookId: number) {
    setError(null);
    try {
      const next = bookId === book.id ? book : await bookGet(bookId);
      setTarget(next);
      setSectionId(next.sections[0].id);
    } catch (e) {
      setError((e as ApiError).message);
    }
  }

  const section = target.sections.find((s) => s.id === sectionId)!;
  return (
    <Dialog
      title={`Chuyển ${count} Tài liệu tới`}
      onClose={onClose}
      footer={
        <>
          <span className="gap" />
          <button type="button" onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="primary" disabled={busy} onClick={() => onMove(sectionId, `${target.title} › ${section.title}`)}>
            Chuyển
          </button>
        </>
      }
    >
      {error && <Alert message={error} />}
      <label className="field">
        <span>Sách</span>
        <select value={target.id} onChange={(e) => void choose(Number(e.target.value))}>
          {books.map((b) => (
            <option key={b.id} value={b.id}>
              {b.title}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Mục</span>
        <select value={sectionId} onChange={(e) => setSectionId(Number(e.target.value))}>
          {target.sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
      </label>
      <p className="lead">Tài liệu nằm ở cuối Mục đó. Bookmark, Chỗ đang đọc và Trạng thái đọc đi theo.</p>
    </Dialog>
  );
}
