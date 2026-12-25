import { useEffect, useState, type ReactNode } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { Arrange } from './Arrange';
import { BookDialog } from './BookDialog';
import { BookPage } from './BookPage';
import { bookGet, booksList, tagsList, type BookDetail, type BookSummary, type TagSummary } from './commands';
import { Home } from './Home';
import { Icon, StatusIcon } from './icons';
import { TagsDialog } from './TagsDialog';

/** Màn hình đang mở ở cột giữa. */
type View = { screen: 'home' } | { screen: 'book'; bookId: number } | { screen: 'arrange'; bookId: number };
type Open = null | { kind: 'create'; tags: TagSummary[] } | { kind: 'edit'; tags: TagSummary[] } | { kind: 'tags' };

/** Thư viện đang mở: cột trái có danh sách Sách, cột giữa là màn hình chính, Sách hoặc Sắp xếp Mục lục. */
export function Library() {
  const [view, setView] = useState<View>({ screen: 'home' });
  // Tăng mỗi khi Sách, Mục hay Nhãn đổi, để mọi nơi đọc lại.
  const [version, setVersion] = useState(0);
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [book, setBook] = useState<BookDetail | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const bookId = view.screen === 'home' ? null : view.bookId;
  const refresh = () => setVersion((v) => v + 1);

  useEffect(() => {
    booksList(null).then(setBooks, setError);
  }, [version]);

  useEffect(() => {
    if (bookId === null) return setBook(null);
    let alive = true;
    bookGet(bookId).then(
      (b) => alive && setBook(b),
      (e: ApiError) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
  }, [bookId, version]);

  const go = (next: View) => {
    setError(null);
    setView(next);
  };

  async function openDialog(kind: 'create' | 'edit') {
    try {
      setOpen({ kind, tags: await tagsList() });
    } catch (e) {
      setError(e as ApiError);
    }
  }

  /** Sách vừa đổi: hiện ngay bản mới, rồi đọc lại danh sách. */
  const changed = (b: BookDetail) => {
    setBook(b);
    refresh();
  };

  const current = book && book.id === bookId ? book : null;
  let crumb: ReactNode = <b>Tất cả Sách</b>;
  let content: ReactNode = (
    <Home
      version={version}
      onOpenBook={(id) => go({ screen: 'book', bookId: id })}
      onCreateBook={() => openDialog('create')}
      onManageTags={() => setOpen({ kind: 'tags' })}
    />
  );
  if (view.screen !== 'home') {
    const title = current?.title ?? '';
    crumb =
      view.screen === 'book' ? (
        <>
          <button type="button" onClick={() => go({ screen: 'home' })}>
            Tất cả Sách
          </button>
          <Icon name="next" />
          <b>{title}</b>
        </>
      ) : (
        <>
          <button type="button" onClick={() => go({ screen: 'book', bookId: view.bookId })}>
            {title}
          </button>
          <Icon name="next" />
          <b>Sắp xếp Mục lục</b>
        </>
      );
    content =
      current &&
      (view.screen === 'book' ? (
        <BookPage
          book={current}
          onEdit={() => openDialog('edit')}
          onArrange={() => go({ screen: 'arrange', bookId: view.bookId })}
        />
      ) : (
        <Arrange book={current} onChanged={changed} onDone={() => go({ screen: 'book', bookId: view.bookId })} />
      ));
  }

  return (
    <div className="app">
      <nav className="side" aria-label="Thư viện">
        <div className="brand">
          <span className="logo">
            <Icon name="book" />
          </span>
          BookStore
        </div>
        <button type="button" className="find" disabled title="Bản này chưa tìm được">
          <Icon name="search" />
          <span>Tìm</span>
          <kbd>Ctrl K</kbd>
        </button>
        <div className="side-list">
          <button
            type="button"
            className="row"
            aria-current={view.screen === 'home' ? 'page' : undefined}
            onClick={() => go({ screen: 'home' })}
          >
            <Icon name="home" />
            <span>Tất cả Sách</span>
          </button>
          {books.length > 0 && <div className="side-label">Sách</div>}
          {books.map((b) => (
            <SideBook
              key={b.id}
              book={b}
              detail={current?.id === b.id ? current : null}
              onOpen={() => go({ screen: 'book', bookId: b.id })}
            />
          ))}
        </div>
        <div className="side-foot">
          <button type="button" className="row" onClick={() => openDialog('create')}>
            <Icon name="plus" />
            <span>Tạo Sách</span>
          </button>
          <button type="button" className="row" disabled title="Bản này chưa có Thùng rác">
            <Icon name="trash" />
            <span>Thùng rác</span>
          </button>
          <button type="button" className="row" disabled title="Bản này chưa có Cài đặt">
            <Icon name="gear" />
            <span>Cài đặt</span>
          </button>
        </div>
      </nav>
      <main className="center lib">
        <div className="top">
          <nav className="crumb" aria-label="Đang ở">
            {crumb}
          </nav>
        </div>
        <div className="scroll">
          <div className="wrap">
            {error && <Alert message={error.message} />}
            {content}
          </div>
        </div>
      </main>
      {open?.kind === 'create' && (
        <BookDialog
          books={books}
          tags={open.tags}
          onClose={() => setOpen(null)}
          onSaved={(b) => {
            setOpen(null);
            changed(b);
            go({ screen: 'book', bookId: b.id });
          }}
        />
      )}
      {open?.kind === 'edit' && current && (
        <BookDialog
          book={current}
          books={books}
          tags={open.tags}
          onClose={() => setOpen(null)}
          onSaved={(b) => {
            setOpen(null);
            changed(b);
          }}
          onCoverChanged={changed}
        />
      )}
      {open?.kind === 'tags' && <TagsDialog onClose={() => setOpen(null)} onChanged={refresh} />}
    </div>
  );
}

type SideBookProps = { book: BookSummary; detail: BookDetail | null; onOpen: () => void };

/** Một Sách ở cột trái. Sách đang mở thì hiện Mục lục bên dưới. */
function SideBook({ book, detail, onOpen }: SideBookProps) {
  return (
    <>
      <button
        type="button"
        className="row bk"
        aria-current={detail ? 'page' : undefined}
        aria-expanded={detail !== null}
        onClick={onOpen}
      >
        <svg className="chev" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 6l6 6-6 6" />
        </svg>
        <i className="swatch" style={{ background: book.cover_color }} aria-hidden="true" />
        <span>{book.title}</span>
      </button>
      {detail && (
        <div className="kids">
          {detail.sections.map((s) => (
            <div key={s.id}>
              <div className="kid-sec">{s.title}</div>
              {s.documents.map((d) => (
                <div key={d.id} className="row d">
                  <StatusIcon status={d.status} />
                  <span>{d.title}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
