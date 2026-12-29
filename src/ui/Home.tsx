import { useEffect, useState, type RefObject } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import type { Backup } from './backup';
import {
  booksList,
  editDiscard,
  homeGet,
  settingsGet,
  settingsUpdate,
  tagsList,
  type BookSummary,
  type BooksSort,
  type Draft,
  type HomeInfo,
  type TagSummary,
} from './commands';
import { Cover } from './Cover';
import { ConfirmDialog } from './Dialog';
import { Glide } from './Glide';
import { Icon } from './icons';
import { MoreMenu } from './MoreMenu';
import { backupWarning, clock } from './text';

/** Những gì đang hiện, để quay lại màn hình chính là thấy ngay, đúng Nhãn đang lọc, trong lúc đọc lại. */
export type HomeMemory = { info: HomeInfo | null; tags: TagSummary[]; sort: BooksSort | null; tagId: number | null; books: BookSummary[] | null };

type Props = {
  memory: RefObject<HomeMemory | null>;
  /** Mọi Sách, không theo Nhãn đang lọc, để lấy bìa cho thẻ Đọc tiếp. */
  allBooks: BookSummary[];
  /** Đổi mỗi khi Sách hay Nhãn vừa đổi, để đọc lại. */
  version: number;
  onOpenBook: (bookId: number) => void;
  /** Mở Tài liệu ở nút Đọc tiếp. */
  onRead: (bookId: number, documentId: number) => void;
  /** Viết tiếp bài còn dở. */
  onResume: (documentId: number) => void;
  /** Vừa bỏ một bản nháp. */
  onChanged: () => void;
  onCreateBook: () => void;
  /** Bấm Thêm cả thư mục, để thư mục thành Sách mới. */
  onAddFolder: () => void;
  /** Đang có một lượt thêm file. */
  importing: boolean;
  onManageTags: () => void;
  backup: Backup;
};

/**
 * Màn hình chính: bài viết dở (US-39), Đọc tiếp, lưới Sách, lọc theo Nhãn, cách xếp (US-04, US-07),
 * dải vàng khi chưa backup được (US-34).
 */
export function Home({ memory, allBooks, version, onOpenBook, onRead, onResume, onChanged, onCreateBook, onAddFolder, importing, onManageTags, backup }: Props) {
  const [info, setInfo] = useState<HomeInfo | null>(memory.current?.info ?? null);
  const [tags, setTags] = useState<TagSummary[]>(memory.current?.tags ?? []);
  const [sort, setSort] = useState<BooksSort | null>(memory.current?.sort ?? null);
  const [tagId, setTagId] = useState<number | null>(memory.current?.tagId ?? null);
  const [books, setBooks] = useState<BookSummary[] | null>(memory.current?.books ?? null);
  /** Danh sách đang hiện là của Nhãn và cách xếp nào. */
  const [scope, setScope] = useState('');
  const [error, setError] = useState<ApiError | null>(null);
  const [dropping, setDropping] = useState<Draft | null>(null);
  useEffect(() => {
    memory.current = { info, tags, sort, tagId, books };
  });

  useEffect(() => {
    let alive = true;
    Promise.all([homeGet(), tagsList(), settingsGet()]).then(
      ([h, t, s]) => {
        if (!alive) return;
        setInfo(h);
        setTags(t);
        setSort(s.books_sort);
        // Nhãn đang lọc vừa bị xóa hoặc không còn Sách nào: bỏ lọc.
        setTagId((id) => (t.some((x) => x.id === id && x.book_count > 0) ? id : null));
      },
      (e: ApiError) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
  }, [version]);

  useEffect(() => {
    if (sort === null) return;
    let alive = true;
    booksList(tagId).then(
      (list) => {
        if (!alive) return;
        setBooks(list);
        setScope(`${tagId} ${sort}`);
      },
      (e: ApiError) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
  }, [version, tagId, sort]);

  async function changeSort(next: BooksSort) {
    try {
      setSort((await settingsUpdate({ books_sort: next })).books_sort);
    } catch (e) {
      setError(e as ApiError);
    }
  }

  async function act(action: () => Promise<void>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e as ApiError);
    }
  }

  async function drop(d: Draft) {
    setDropping(null);
    try {
      await editDiscard(d.session_id);
    } catch (e) {
      setError(e as ApiError);
    }
    onChanged();
  }

  const shownTags = tags.filter((t) => t.book_count > 0);
  const next = info?.continue_reading;
  const nextBook = next && allBooks.find((b) => b.id === next.book_id);
  const addFolder = (role: 'button' | 'menuitem') => (
    <button
      type="button"
      role={role}
      disabled={importing}
      title={importing ? 'Đang thêm file. Hãy chờ xong rồi thêm tiếp.' : 'Thư mục thành Sách, mỗi thư mục con thành một Mục'}
      onClick={onAddFolder}
    >
      <Icon name="folder" />
      Thêm cả thư mục
    </button>
  );
  const warning = backup.status && backupWarning(backup.status);
  const hasFolder = backup.status?.folder != null;

  return (
    <>
      <h1 className="page-title">Thư viện</h1>
      {warning && (
        <div className="notice" role="note">
          <p>{warning}</p>
          <div className="row">
            {hasFolder && (
              <button type="button" disabled={backup.running} onClick={() => act(backup.run)}>
                {backup.running ? 'Đang backup…' : 'Backup ngay'}
              </button>
            )}
            <button type="button" disabled={backup.running} onClick={() => act(backup.choose)}>
              {hasFolder ? 'Đổi thư mục' : 'Chọn thư mục backup'}
            </button>
          </div>
        </div>
      )}
      {error && <Alert message={error.message} />}
      {info?.drafts.map((d) => (
        <section key={d.session_id} className="now" aria-label="Bài viết dở">
          <div>
            <small>Bạn đang viết dở</small>
            <strong>{d.title}</strong>
          </div>
          <button type="button" onClick={() => setDropping(d)}>
            Bỏ thay đổi
          </button>
          <button type="button" className="primary" onClick={() => onResume(d.document_id)}>
            Viết tiếp
            <Icon name="next" />
          </button>
        </section>
      ))}
      {dropping && (
        <ConfirmDialog
          title="Bỏ mọi thay đổi trong lần sửa này?"
          message={`Bản nháp của "${dropping.title}" sẽ mất hẳn, không vào Thùng rác.`}
          action="Bỏ thay đổi"
          onConfirm={() => void drop(dropping)}
          onClose={() => setDropping(null)}
        />
      )}
      {next && (
        <section className="now" aria-label="Đọc tiếp">
          {nextBook && <Cover book={nextBook} className="mini" />}
          <div>
            <small>{next.book_title}</small>
            <strong>{next.document_title}</strong>
            {next.page_count !== null && (
              <small>
                {next.kind === 'slide' ? 'Slide' : next.kind === 'sheet' ? 'Sheet' : 'Trang'} {next.page_no ?? 1}/{next.page_count}
              </small>
            )}
            {!!next.time_ms && <small>Đang ở {clock(next.time_ms)}</small>}
          </div>
          <button type="button" className="primary" onClick={() => onRead(next.book_id, next.document_id)}>
            Đọc tiếp
            <Icon name="next" />
          </button>
        </section>
      )}
      {books?.length === 0 && tagId === null ? (
        <div className="empty-hero">
          <div className="empty-books" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <b>Chưa có Sách nào.</b>
          <small>Một Sách gom nhiều file cùng chủ đề: PDF, Word, ghi chú, ảnh, ghi âm. Tạo một Sách rồi kéo file vào, hoặc kéo cả thư mục vào đây.</small>
          <div className="acts">
            <button type="button" className="primary" onClick={onCreateBook}>
              <Icon name="plus" />
              Tạo Sách
            </button>
            {addFolder('button')}
          </div>
        </div>
      ) : (
        books && (
          <>
            <div className="books-head">
              <h2>Sách</h2>
              {/* Chưa Sách nào có Nhãn thì không có gì để lọc. */}
              <nav className="chips" aria-label="Lọc theo Nhãn" hidden={shownTags.length === 0}>
                <button type="button" aria-pressed={tagId === null} onClick={() => setTagId(null)}>
                  Tất cả
                </button>
                {shownTags.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={tagId === t.id}
                    onClick={() => setTagId(tagId === t.id ? null : t.id)}
                  >
                    {t.name}
                  </button>
                ))}
              </nav>
              <select
                className="sort"
                aria-label="Xếp Sách"
                value={sort ?? 'recent'}
                onChange={(e) => changeSort(e.target.value as BooksSort)}
              >
                <option value="recent">Mới đọc gần đây</option>
                <option value="title">Tên A–Z</option>
              </select>
              <MoreMenu label="Thao tác với Thư viện">
                {addFolder('menuitem')}
                <button type="button" role="menuitem" onClick={onManageTags}>
                  <Icon name="tag" />
                  Sửa Nhãn
                </button>
              </MoreMenu>
            </div>
            <Glide order={books.map((b) => b.id).join()} rows=".book-grid > li" scope={scope} halo={8}>
              <ul className="book-grid" aria-label="Sách">
                {books.map((b) => (
                  <li key={b.id}>
                    <button type="button" className="book-card" onClick={() => onOpenBook(b.id)}>
                      <Cover book={b} />
                      {b.done_count > 0 && b.done_count < b.document_count && (
                        <span className="card-bar" aria-hidden="true">
                          <i style={{ width: `${(b.done_count / b.document_count) * 100}%` }} />
                        </span>
                      )}
                      <strong>{b.title}</strong>
                      <small>
                        {b.done_count}/{b.document_count} đã đọc
                      </small>
                      {b.tags.length > 0 && <small className="card-tags">{b.tags.map((t) => t.name).join(', ')}</small>}
                    </button>
                  </li>
                ))}
                <li>
                  <button type="button" className="book-card new" onClick={onCreateBook}>
                    <span className="cover-ph" aria-hidden="true">
                      <Icon name="plus" />
                    </span>
                    <strong>Tạo Sách</strong>
                  </button>
                </li>
              </ul>
            </Glide>
          </>
        )
      )}
    </>
  );
}
