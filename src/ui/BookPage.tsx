import type { BookDetail } from './commands';
import { Cover } from './Cover';
import { Icon, StatusIcon } from './icons';
import { MoreMenu } from './MoreMenu';

type Props = { book: BookDetail; onEdit: () => void; onArrange: () => void };

/** Mở Sách: bìa, tên, mô tả, Nhãn, rồi Mục lục. Mục trống vẫn hiện, ghi "Chưa có Tài liệu" (US-08). */
export function BookPage({ book, onEdit, onArrange }: Props) {
  return (
    <>
      <header className="book-head">
        <Cover book={book} />
        <div>
          <h1>{book.title}</h1>
          {book.description && <p className="book-desc">{book.description}</p>}
          {book.tags.length > 0 && (
            <ul className="book-tags" aria-label="Nhãn">
              {book.tags.map((t) => (
                <li key={t.id}>{t.name}</li>
              ))}
            </ul>
          )}
          <div className="acts">
            <button type="button" disabled title="Bản này chưa thêm được file">
              <Icon name="plus" />
              Thêm file
            </button>
            <MoreMenu label="Thao tác với Sách">
              <button type="button" role="menuitem" onClick={onEdit}>
                <Icon name="gear" />
                Sửa Sách
              </button>
              <button type="button" role="menuitem" onClick={onArrange}>
                <Icon name="swap" />
                Sắp xếp Mục lục
              </button>
            </MoreMenu>
          </div>
        </div>
      </header>
      {book.sections.map((s) => {
        const done = s.documents.filter((d) => d.status === 'done').length;
        return (
          <section key={s.id} className="part" aria-label={`Mục ${s.title}`}>
            <h2>
              {s.title}
              <small>{s.documents.length ? `${done}/${s.documents.length} đã đọc` : 'Chưa có Tài liệu'}</small>
            </h2>
            {s.documents.map((d) => (
              <div key={d.id} className="doc-row">
                <StatusIcon status={d.status} />
                <span className="t">{d.title}</span>
              </div>
            ))}
          </section>
        );
      })}
    </>
  );
}
