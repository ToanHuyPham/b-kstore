import { coverUrl } from './bookdoc';
import type { BookSummary } from './commands';

type Props = { book: Pick<BookSummary, 'id' | 'title' | 'cover_hash' | 'cover_color'>; className?: string };

/**
 * Bìa Sách: ảnh bìa nếu có, không thì bìa tự vẽ một màu có tên Sách (US-06).
 * Chỉ để nhìn: tên Sách luôn có chữ ở cạnh bìa nên trình đọc màn hình bỏ qua bìa.
 */
export function Cover({ book, className = '' }: Props) {
  if (book.cover_hash) {
    return (
      <span className={`cover ${className}`} aria-hidden="true">
        <img src={coverUrl(book.id, book.cover_hash)} alt="" draggable={false} decoding="async" />
      </span>
    );
  }
  return (
    <span
      className={`cover drawn ${className}`}
      aria-hidden="true"
      data-color={book.cover_color}
      style={{ background: book.cover_color, color: inkOn(book.cover_color) }}
    >
      <b>{book.title}</b>
    </span>
  );
}

/** Chữ đen trên nền sáng, chữ trắng trên nền tối. */
export function inkOn(hex: string): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return '#ffffff';
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.55 ? '#1f1b16' : '#ffffff';
}
