import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { Arrange } from './Arrange';
import { BookDialog } from './BookDialog';
import { BookPage } from './BookPage';
import {
  bookGet,
  booksList,
  importPick,
  MAX_FILES_PER_IMPORT,
  tagsList,
  settingsGet,
  type BookDetail,
  type BookSummary,
  type Settings,
  type TagSummary,
} from './commands';
import { Dialog } from './Dialog';
import { Home } from './Home';
import { Icon, StatusIcon } from './icons';
import { ImportRun, type ImportState } from './importer';
import { ImportTray } from './ImportTray';
import { Reader } from './Reader';
import { SettingsDialog } from './SettingsDialog';
import { TagsDialog } from './TagsDialog';
import { closeWindow, onCloseRequested, onFileDrop } from './windowEvents';

/** Màn hình đang mở ở cột giữa. */
type View =
  | { screen: 'home' }
  | { screen: 'book'; bookId: number }
  | { screen: 'arrange'; bookId: number }
  | { screen: 'read'; bookId: number; documentId: number };
type Open =
  | null
  | { kind: 'create'; tags: TagSummary[] }
  | { kind: 'edit'; tags: TagSummary[] }
  | { kind: 'tags' }
  | { kind: 'settings' };

/** Dùng khi chưa đọc được cài đặt, giống mặc định của Rust. */
const DEFAULT_SETTINGS: Settings = { books_sort: 'recent', theme: 'system', font_size: 18, pdf_zoom: 'fit-page', play_rate: 1 };

/** Thư viện đang mở: cột trái có danh sách Sách, cột giữa là màn hình chính, Sách, Sắp xếp Mục lục hoặc Đọc. */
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
  const files = useImport(refresh);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const flushReading = useRef<() => Promise<void>>(() => Promise.resolve());
  useCloseGuard(view.screen === 'read', files.running, flushReading, files.askToClose);

  useEffect(() => {
    settingsGet().then(setSettings, setError);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = settings.theme;
  }, [settings.theme]);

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
    files.clearNotice();
    setView(next);
  };

  const current = book && book.id === bookId ? book : null;
  // Kéo file từ File Explorer chỉ có tác dụng ở màn hình Sách.
  const dropTarget = view.screen === 'book' ? current : null;
  const dropSectionId = useFileDrop(dropTarget, files.start, files.notify);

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

  let crumb: ReactNode = <b>Tất cả Sách</b>;
  let content: ReactNode = (
    <Home
      version={version}
      onOpenBook={(id) => go({ screen: 'book', bookId: id })}
      onRead={(bookId, documentId) => go({ screen: 'read', bookId, documentId })}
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
          <b>
            {view.screen === 'arrange'
              ? 'Sắp xếp Mục lục'
              : (current?.sections.flatMap((s) => s.documents).find((d) => d.id === view.documentId)?.title ?? '')}
          </b>
        </>
      );
    content =
      current &&
      view.screen !== 'read' &&
      (view.screen === 'book' ? (
        <BookPage
          book={current}
          onOpen={(documentId) => go({ screen: 'read', bookId: view.bookId, documentId })}
          onEdit={() => openDialog('edit')}
          onArrange={() => go({ screen: 'arrange', bookId: view.bookId })}
          onAddFiles={(sectionId) => files.pick(current, sectionId)}
          importing={files.running}
          dropSectionId={dropSectionId}
        />
      ) : (
        <Arrange book={current} onChanged={changed} onDone={() => go({ screen: 'book', bookId: view.bookId })} />
      ));
  }

  const tray = files.state && (
    <ImportTray state={files.state} onStop={files.stop} onDecide={files.decide} onClose={files.close} />
  );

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
              openDocumentId={view.screen === 'read' ? view.documentId : null}
              onRead={(documentId) => go({ screen: 'read', bookId: b.id, documentId })}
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
          <button type="button" className="row" onClick={() => setOpen({ kind: 'settings' })}>
            <Icon name="gear" />
            <span>Cài đặt</span>
          </button>
        </div>
      </nav>
      {view.screen === 'read' ? (
        <Reader
          key={view.documentId}
          documentId={view.documentId}
          settings={settings}
          crumb={crumb}
          onOpen={(documentId) => go({ screen: 'read', bookId: view.bookId, documentId })}
          onBook={() => go({ screen: 'book', bookId: view.bookId })}
          onSettings={() => setOpen({ kind: 'settings' })}
          onSettingsChanged={setSettings}
          onChanged={refresh}
          flush={flushReading}
        >
          {tray}
        </Reader>
      ) : (
        <main className="center lib">
          <div className="top">
            <nav className="crumb" aria-label="Đang ở">
              {crumb}
            </nav>
          </div>
          <div className="scroll">
            <div className="wrap">
              {error && <Alert message={error.message} />}
              {files.notice && <Alert message={files.notice} />}
              {content}
            </div>
          </div>
          {tray}
        </main>
      )}
      {files.askClose && (
        <Dialog
          title="Đang thêm file. Vẫn đóng?"
          onClose={files.keepOpen}
          noX
          footer={
            <>
              <span className="gap" />
              <button type="button" onClick={files.keepOpen}>
                Chờ xong
              </button>
              <button type="button" className="primary danger" onClick={() => void closeWindow()}>
                Đóng
              </button>
            </>
          }
        >
          <p className="lead">File đã thêm xong vẫn giữ. File đang thêm dở sẽ không có trong Sách.</p>
        </Dialog>
      )}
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
      {open?.kind === 'settings' && (
        <SettingsDialog settings={settings} onChanged={setSettings} onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'tags' && <TagsDialog onClose={() => setOpen(null)} onChanged={refresh} />}
    </div>
  );
}

type SideBookProps = {
  book: BookSummary;
  detail: BookDetail | null;
  onOpen: () => void;
  /** Tài liệu đang đọc, để tô đậm. */
  openDocumentId: number | null;
  onRead: (documentId: number) => void;
};

/** Một Sách ở cột trái. Sách đang mở thì hiện Mục lục bên dưới. */
function SideBook({ book, detail, onOpen, openDocumentId, onRead }: SideBookProps) {
  return (
    <>
      <button
        type="button"
        className="row bk"
        aria-current={detail && openDocumentId === null ? 'page' : undefined}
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
                <button
                  key={d.id}
                  type="button"
                  className="row d"
                  aria-current={d.id === openDocumentId ? 'page' : undefined}
                  onClick={() => onRead(d.id)}
                >
                  <StatusIcon status={d.status} />
                  <span>{d.title}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * Lượt Thêm file đang chạy, nếu có: khung tiến độ, nút Dừng, hỏi lại khi bấm đóng cửa sổ (US-09, US-13).
 * Mỗi lúc chỉ một lượt.
 */
function useImport(onAdded: () => void) {
  const [state, setState] = useState<ImportState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [askClose, setAskClose] = useState(false);
  const run = useRef<ImportRun | null>(null);
  const running = state !== null && !state.done;
  const added = useRef(onAdded);
  added.current = onAdded;

  useEffect(() => {
    if (!running) setAskClose(false);
  }, [running]);

  function start(book: BookDetail, sectionId: number, paths: string[]) {
    if (paths.length === 0) return;
    if (run.current && !run.current.state.done) {
      setNotice('Đang thêm file. Hãy chờ xong rồi thêm tiếp.');
      return;
    }
    if (paths.length > MAX_FILES_PER_IMPORT) {
      setNotice(`Mỗi lần thêm tối đa ${MAX_FILES_PER_IMPORT} file. Bạn đang chọn ${paths.length} file.`);
      return;
    }
    const section = book.sections.find((s) => s.id === sectionId);
    if (!section) return;
    setNotice(null);
    const r = new ImportRun(sectionId, section.title, paths, { onChange: setState, onAdded: () => added.current() });
    run.current = r;
    setState(r.state);
    void r.run();
  }

  async function pick(book: BookDetail, sectionId: number) {
    try {
      start(book, sectionId, await importPick());
    } catch (e) {
      setNotice((e as ApiError).message);
    }
  }

  return {
    state,
    running,
    notice,
    askClose,
    start,
    pick,
    notify: setNotice,
    clearNotice: () => setNotice(null),
    stop: () => run.current?.stop(),
    decide: (choice: 'keep' | 'skip', forAll: boolean) => run.current?.decide(choice, forAll),
    close: () => setState(null),
    askToClose: () => setAskClose(true),
    keepOpen: () => setAskClose(false),
  };
}

/**
 * Bấm đóng cửa sổ: đang đọc thì ghi Chỗ đang đọc trước (US-19), đang thêm file thì hỏi lại (US-13).
 * Không đọc, không thêm file thì không nghe, cửa sổ đóng như thường.
 */
function useCloseGuard(
  reading: boolean,
  importing: boolean,
  flush: { readonly current: () => Promise<void> },
  ask: () => void,
) {
  const latest = useRef({ importing, ask });
  latest.current = { importing, ask };
  const active = reading || importing;

  useEffect(() => {
    if (!active) return;
    const close = async () => {
      // Ghi không xong trong 1 giây thì vẫn cho đóng.
      await Promise.race([flush.current(), new Promise((r) => setTimeout(r, 1000))]);
      if (latest.current.importing) latest.current.ask();
      else await closeWindow();
    };
    return onCloseRequested(() => void close());
  }, [active, flush]);
}

/**
 * Kéo file từ File Explorer vào Sách đang mở: thả lên Mục nào thì thêm vào Mục đó.
 * Sách chỉ có một Mục thì thả chỗ nào trong Sách cũng được. Trả về Mục đang được kéo qua, để tô đậm.
 */
function useFileDrop(
  book: BookDetail | null,
  start: (book: BookDetail, sectionId: number, paths: string[]) => void,
  notify: (message: string) => void,
): number | null {
  const [over, setOver] = useState<number | null>(null);
  const latest = useRef({ book, start, notify });
  latest.current = { book, start, notify };
  const enabled = book !== null;

  useEffect(() => {
    if (!enabled) return;
    const sectionAt = (x: number, y: number) => {
      const b = latest.current.book;
      if (!b) return null;
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-section-id]');
      if (el) return Number(el.dataset.sectionId);
      return b.sections.length === 1 ? b.sections[0].id : null;
    };
    const stop = onFileDrop((e) => {
      if (e.type === 'leave') return setOver(null);
      const id = sectionAt(e.x, e.y);
      if (e.type === 'over') return setOver(id);
      setOver(null);
      const { book: b, start: go, notify: say } = latest.current;
      if (!b) return;
      if (id === null) say('Hãy thả file vào một Mục.');
      else go(b, id, e.paths);
    });
    return () => {
      stop();
      setOver(null);
    };
  }, [enabled]);

  return over;
}
