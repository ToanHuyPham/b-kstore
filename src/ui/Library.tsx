import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { Arrange } from './Arrange';
import { useBackup } from './backup';
import { BookDialog } from './BookDialog';
import { BookPage } from './BookPage';
import {
  bookCreate,
  bookDelete,
  bookExport,
  bookGet,
  booksList,
  diagramCreate,
  documentsDelete,
  editBegin,
  folderPick,
  folderScan,
  importPick,
  FONT_SIZES,
  MAX_FILES_PER_IMPORT,
  noteCreate,
  sectionCreate,
  sectionRename,
  tagsList,
  settingsGet,
  settingsUpdate,
  trashRestore,
  type BookDetail,
  type BookSummary,
  type EditSession,
  type FolderPlan,
  type FolderSection,
  type Found,
  type Restored,
  type RestoredLibrary,
  type Settings,
  type TagSummary,
} from './commands';
import { ConfirmDialog, Dialog } from './Dialog';
import logo from '../../src-tauri/icons/nguon.svg';
import { FolderDialog } from './FolderDialog';
import { HighlightsPage } from './Highlights';
import { Home, type HomeMemory } from './Home';
import { Icon, StatusIcon } from './icons';
import { ImportRun, type DupChoice, type ImportGroup, type ImportState } from './importer';
import { useOfficeEdits } from './officeEdits';
import { ImportTray } from './ImportTray';
import { RESIZE, shortcutOf, type Resize, type Shortcut } from './keys';
import { Reader, type FoundAt } from './Reader';
import { RestoreDialog } from './RestoreDialog';
import { Search } from './Search';
import { SettingsDialog } from './SettingsDialog';
import { ShortcutsDialog } from './ShortcutsDialog';
import { TagsDialog } from './TagsDialog';
import { backupAt, exportedText, lostBookmarksText, restoredText } from './text';
import { TrashPage } from './TrashPage';
import { closeWindow, onCloseRequested, onFileDrop, onJobProgress } from './windowEvents';
import type { WritingProps } from './writing';

// Khung soạn khá nặng, chỉ nạp khi bắt đầu viết.
const Writer = lazy(() => import('./Writer'));
const DiagramWriter = lazy(() => import('./DiagramWriter'));

/** Sơ đồ thì mở khung vẽ, còn lại mở khung soạn chữ. */
function WritingScreen({ fontSize, onResizeText, ...rest }: WritingProps & { fontSize: number; onResizeText: (by: Resize) => void }) {
  return rest.session.kind === 'diagram' ? <DiagramWriter {...rest} /> : <Writer {...rest} fontSize={fontSize} onResizeText={onResizeText} />;
}

/** Màn hình đang mở ở cột giữa. */
type View =
  | { screen: 'home' }
  | { screen: 'trash' }
  /** `section` là Mục cần cuộn tới. */
  | { screen: 'book'; bookId: number; section?: { id: number } }
  | { screen: 'arrange'; bookId: number }
  | { screen: 'highlights'; bookId: number }
  /** `revisionId` là đang đọc thử Bản cũ đó. `opened` đổi thì mở lại từ đầu, ví dụ sau khi đổi bản đang dùng. */
  | { screen: 'read'; bookId: number; documentId: number; revisionId?: number; opened?: number; notice?: string; find?: FoundAt; /** Tới Đoạn tô này. */ highlight?: number }
  /** `back` là màn hình trước khi viết, để về khi không có gì để đọc. */
  | { screen: 'write'; bookId: number; session: EditSession; back: View };
/** Câu báo lúc mở lại, chỉ khi có Bookmark vừa mất chỗ. */
const lostNotice = (done: string, lost: number) => (lost ? done + lostBookmarksText(lost) : undefined);

type Open =
  | null
  | { kind: 'create'; tags: TagSummary[] }
  | { kind: 'edit'; tags: TagSummary[] }
  | { kind: 'tags' }
  | { kind: 'settings' }
  | { kind: 'shortcuts' }
  /** `book` là Sách nhận thư mục, `null` là tạo Sách mới. */
  | { kind: 'folder'; plan: FolderPlan; book: BookDetail | null; requestId: string }
  | { kind: 'restore' }
  | { kind: 'delete-book'; book: BookDetail };

/** Câu báo ở dưới cùng: vừa xóa thì có nút Hoàn tác, vừa khôi phục thì có nút Mở. */
type Toast = { message: string; trashId?: number; open?: View };

/** Dùng khi chưa đọc được cài đặt, giống mặc định của Rust. */
const DEFAULT_SETTINGS: Settings = { books_sort: 'recent', theme: 'system', font_size: 18, pdf_zoom: 'fit-page', play_rate: 1, side_hidden: false };

/** Câu báo có nút Hoàn tác hay Mở tự ẩn sau bấy lâu: thứ vừa xóa vẫn còn trong Thùng rác. Câu báo lỗi thì ở lại. */
const TOAST_MS = 10_000;
/** Trạng thái đọc đổi liên tiếp, ví dụ lúc sang Tài liệu khác, thì chờ bấy lâu rồi đọc lại Mục lục một lần. */
const REREAD_MS = 60;

/** Tên riêng của màn hình ở cột giữa, để nhớ chỗ cuộn. Màn hình Đọc và Viết tự lo chỗ cuộn của mình. */
const placeName = (v: View) => (v.screen === 'read' || v.screen === 'write' ? '' : 'bookId' in v ? `${v.screen}-${v.bookId}` : v.screen);

/** Hẹp hơn mức này thì `styles.css` luôn ẩn cột trái. */
const SIDE_MIN_WIDTH = 820;

/** Thư viện đang mở: cột trái có danh sách Sách, cột giữa là màn hình chính, Sách, Sắp xếp Mục lục, Đọc hoặc Viết. */
export function Library({ onRestored }: { onRestored: (r: RestoredLibrary) => void }) {
  const [view, setView] = useState<View>({ screen: 'home' });
  // Tăng mỗi khi Sách, Mục hay Nhãn đổi, để mọi nơi đọc lại.
  const [version, setVersion] = useState(0);
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [book, setBook] = useState<BookDetail | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [finding, setFinding] = useState(false);
  const lastQuery = useRef('');
  const [error, setError] = useState<ApiError | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const bookId = 'bookId' in view ? view.bookId : null;
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const rereading = useRef<ReturnType<typeof setTimeout>>(undefined);
  const refreshSoon = useCallback(() => {
    clearTimeout(rereading.current);
    rereading.current = setTimeout(refresh, REREAD_MS);
  }, [refresh]);
  useEffect(() => () => clearTimeout(rereading.current), []);
  /** Tài liệu vừa có bản đang dùng mới: đang đọc nó thì mở lại để đọc bản mới. */
  const reopen = (documentId: number, notice?: string) =>
    setView((v) =>
      v.screen === 'read' && v.documentId === documentId
        ? { screen: 'read', bookId: v.bookId, documentId, notice, opened: (v.opened ?? 0) + 1 }
        : v,
    );
  const files = useImport((documentId, changed) => {
    refresh();
    if (changed) reopen(documentId);
  });
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  /** Đọc xong cài đặt mới dựng màn hình, để không chớp sai màu hay hiện cột trái rồi lại ẩn. */
  const [ready, setReady] = useState(false);
  const homeMemory = useRef<HomeMemory | null>(null);
  /** Màn hình vừa hiện ở cột giữa: giữ nguyên tới khi có dữ liệu của màn hình kế, để không chớp trống. */
  const shown = useRef<{ place: string; crumb: ReactNode; content: ReactNode } | null>(null);
  const scrolls = useRef(new Map<string, number>());
  const scrollBox = useRef<HTMLDivElement>(null);
  const flushReading = useRef<() => Promise<void>>(() => Promise.resolve());
  /** Đếm số lần sửa bằng Office đã kết thúc của từng Tài liệu. */
  const [officeClosed, setOfficeClosed] = useState<Record<number, number>>({});
  const { takings, forget } = useOfficeEdits({
    // Ghi Chỗ đang đọc của bản này trước, để bản mới mở ra đúng chỗ đó.
    beforeCommit: () => flushReading.current(),
    onTaken: (documentId, lost) => {
      refresh();
      // Đang đọc thử Bản cũ thì để yên ở đó.
      if (view.screen !== 'read' || view.revisionId === undefined) reopen(documentId, lostNotice('Đã lấy bản mới.', lost));
    },
    onClosed: (documentId, keptDir) => {
      setOfficeClosed((all) => ({ ...all, [documentId]: (all[documentId] ?? 0) + 1 }));
      if (!keptDir) return;
      const message = `File bạn lưu thành tên khác không về Sách. File đó nằm ở ${keptDir}.`;
      if (view.screen === 'read') reopen(documentId, message);
      files.notify(message);
    },
  });
  /** Sách đang xuất, và đã chép được bao nhiêu file. */
  const [exporting, setExporting] = useState<{ title: string; done: number; total: number } | null>(null);
  const backup = useBackup((message) => setToast({ message }));
  const leaveWriting = useRef<(closing: boolean) => Promise<boolean>>(() => Promise.resolve(true));
  const leaving = useRef(false);
  const close = useCloseGuard(view.screen, files.running || exporting !== null, flushReading, leaveWriting, files.askToClose);

  useEffect(() => {
    settingsGet()
      .then(setSettings, setError)
      .finally(() => setReady(true));
  }, []);

  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Đã rê chuột vào câu báo: nó ở lại, không đếm lùi nữa. */
  const [toastHeld, setToastHeld] = useState(false);
  useEffect(() => {
    setToastHeld(false);
    if (!toast || (toast.trashId === undefined && !toast.open)) return;
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(toastTimer.current);
  }, [toast]);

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

  const show = (next: View) => {
    setError(null);
    files.clearNotice();
    // Vừa xóa nhầm mà đã sang màn hình khác thì vẫn hoàn tác được, tới khi câu báo tự ẩn.
    setToast((t) => (t?.trashId === undefined ? null : t));
    // Về màn hình chính, hay từ một Tài liệu về lại Sách của nó, thì đứng đúng chỗ cũ. Còn lại mở từ đầu.
    const back = next.screen === 'home' || (next.screen === 'book' && 'bookId' in view && view.bookId === next.bookId);
    // Event cuộn chờ tới khung hình sau mới có: máy bận mà bấm nhanh thì nó chưa kịp ghi, nên lúc rời đi đọc thẳng.
    if (shown.current && scrollBox.current) scrolls.current.set(shown.current.place, scrollBox.current.scrollTop);
    if (!back) scrolls.current.delete(placeName(next));
    setView(next);
  };

  /**
   * Mở màn hình khác. Đang viết thì coi như bấm Xong trước; không ghi được thì ở lại, màn hình Viết báo lý do.
   * Trả về đã chuyển chưa.
   */
  const go = async (next: View): Promise<boolean> => {
    if (view.screen !== 'write') {
      show(next);
      return true;
    }
    if (leaving.current) return false;
    leaving.current = true;
    try {
      if (!(await leaveWriting.current(false))) return false;
      show(next);
      refresh();
      return true;
    } finally {
      leaving.current = false;
    }
  };

  /** Mở màn hình Viết. Lỗi thì ném ra cho màn hình đang mở báo. */
  const write = async (begin: Promise<EditSession>) => {
    const session = await begin;
    show({ screen: 'write', bookId: session.book_id, session, back: view });
    if (session.is_new) refresh();
  };

  /** Vừa khôi phục: đọc lại mọi nơi, báo chỗ của nó kèm nút Mở. */
  const restored = (r: Restored) => {
    refresh();
    const open: View =
      r.document_id !== null
        ? { screen: 'read', bookId: r.book_id, documentId: r.document_id }
        : { screen: 'book', bookId: r.book_id, section: r.section_id === null ? undefined : { id: r.section_id } };
    setToast({ message: restoredText(r), open });
  };
  const undoDelete = (trashId: number) => {
    setToast(null);
    trashRestore(trashId).then(restored, (e: ApiError) => setToast({ message: e.message }));
  };
  const deleteBook = async (b: BookDetail) => {
    setOpen(null);
    try {
      const trashId = await bookDelete(b.id);
      show({ screen: 'home' });
      refresh();
      setToast({ message: 'Đã chuyển vào Thùng rác.', trashId });
    } catch (e) {
      setError(e as ApiError);
    }
  };
  /** Chọn nơi lưu rồi chép cả Sách ra đó. Trong lúc chép vẫn dùng app như thường. */
  const exportBook = async (b: BookDetail) => {
    setToast(null);
    let stop = () => {};
    try {
      const folder = await folderPick(null);
      if (folder === null) return;
      setExporting({ title: b.title, done: 0, total: b.document_count });
      stop = onJobProgress(({ done, total }) => setExporting((x) => x && { ...x, done, total }));
      setToast({ message: exportedText(await bookExport(b.id, folder)) });
    } catch (e) {
      setToast({ message: (e as ApiError).message });
    } finally {
      stop();
      setExporting(null);
      files.keepOpen();
    }
  };
  /** Xóa Tài liệu đang đọc rồi về Sách. Lỗi thì ném ra cho màn hình Đọc báo. */
  const deleteDocument = async (bookId: number, documentId: number) => {
    const trashId = await documentsDelete([documentId]);
    show({ screen: 'book', bookId });
    refresh();
    setToast({ message: 'Đã chuyển vào Thùng rác.', trashId });
  };

  /** Khôi phục xong thì app chuyển sang Thư viện khác, nên ghi xong Chỗ đang đọc và bài đang viết trước. */
  const openRestore = async () => {
    setOpen(null);
    if (view.screen === 'read') await flushReading.current();
    if (await go({ screen: 'home' })) setOpen({ kind: 'restore' });
  };

  const find = useCallback(() => {
    if (!document.querySelector('[role="dialog"]')) setFinding(true);
  }, []);
  const sideHidden = settings.side_hidden;
  /** Ẩn, hiện cột trái và nhớ cho lần mở sau (US-14). Đổi ngay, không chờ ghi xong. */
  const toggleSide = useCallback(() => {
    // Cửa sổ hẹp thì cột trái luôn ẩn, bấm phím không thấy gì nên cũng không đổi.
    if (window.innerWidth < SIDE_MIN_WIDTH || document.querySelector('[role="dialog"]')) return;
    const side_hidden = !sideHidden;
    setSettings((s) => ({ ...s, side_hidden }));
    settingsUpdate({ side_hidden }).catch((e: ApiError) => setToast({ message: e.message }));
  }, [sideHidden]);
  /** Đổi cỡ chữ khi đọc và khi viết một nấc (US-22). Đổi ngay, không chờ ghi xong. */
  const resizeText = (by: Resize) => {
    const sizes: readonly number[] = FONT_SIZES;
    const font_size = by === 0 ? DEFAULT_SETTINGS.font_size : sizes[sizes.indexOf(settings.font_size) + by];
    if (font_size === undefined || font_size === settings.font_size) return;
    setSettings((s) => ({ ...s, font_size }));
    settingsUpdate({ font_size }).catch((e: ApiError) => setToast({ message: e.message }));
  };
  /** Mở một kết quả tìm kiếm, đúng chỗ khớp. */
  const openFound = (f: Found, q: string) => {
    setFinding(false);
    if (f.type === 'document' && f.document_id !== null) {
      // Đang đọc đúng Tài liệu đó thì cũng mở lại, ở chỗ vừa tìm ra.
      const opened = view.screen === 'read' ? (view.opened ?? 0) + 1 : 0;
      const found = f.snippet.length > 0 ? { q, page_no: f.page_no, row: f.row, char_offset: f.char_offset } : undefined;
      void go({ screen: 'read', bookId: f.book_id, documentId: f.document_id, opened, find: found });
    } else void go({ screen: 'book', bookId: f.book_id, section: f.section_id === null ? undefined : { id: f.section_id } });
  };

  const current = book && book.id === bookId ? book : null;
  /** Mở hộp xem trước khi thêm cả thư mục (US-47). Trả về `false` khi `path` không phải thư mục. */
  const openFolder = async (path: string, into: BookDetail | null): Promise<boolean> => {
    try {
      const plan = await folderScan(path);
      if (!plan) return false;
      if (files.running) files.notify('Đang thêm file. Hãy chờ xong rồi thêm tiếp.');
      else setOpen({ kind: 'folder', plan, book: into, requestId: crypto.randomUUID() });
    } catch (e) {
      files.notify((e as ApiError).message);
    }
    return true;
  };
  const pickFolder = async (into: BookDetail | null) => {
    try {
      const path = await folderPick(null);
      if (path !== null) await openFolder(path, into);
    } catch (e) {
      files.notify((e as ApiError).message);
    }
  };
  /** Bấm Thêm trong hộp đó. Mục chỉ được tạo khi tới file đầu tiên của nó, nên bấm Dừng thì không còn Mục trống. */
  const addFolder = async (title: string, sections: FolderSection[], into: BookDetail | null, requestId: string) => {
    setOpen(null);
    try {
      const b = into ?? (await bookCreate(requestId, { title, description: '', tags: [] }));
      if (!into) {
        refresh();
        show({ screen: 'book', bookId: b.id });
      }
      files.startFolder(
        sections.map((s, i): ImportGroup => {
          const first = !into && i === 0 ? b.sections[0] : null;
          const place = s.title ?? first?.title ?? title;
          return {
            place,
            paths: s.paths,
            open: async () => {
              // Sách mới có sẵn một Mục, dùng nó cho nhóm đầu tiên.
              if (first && s.title === null) return { section_id: first.id };
              if (first) await sectionRename(first.id, place);
              const id = first?.id ?? (await sectionCreate(b.id, place)).sections.at(-1)!.id;
              refresh();
              return { section_id: id };
            },
          };
        }),
      );
    } catch (e) {
      setError(e as ApiError);
    }
  };

  // Kéo từ File Explorer chỉ có tác dụng ở màn hình Sách và màn hình chính. Màn hình chính chỉ nhận thư mục.
  const dropBook = view.screen === 'book' ? current : null;
  const dropSectionId = useFileDrop(dropBook, view.screen === 'home' || dropBook !== null, async (paths, sectionId) => {
    if (document.querySelector('[role="dialog"]')) return;
    if (paths.length === 1 && (await openFolder(paths[0], dropBook))) return;
    if (!dropBook) files.notify('Hãy mở một Sách rồi thả file vào Mục. Thả một thư mục ở đây thì thành Sách mới.');
    else if (sectionId === null) files.notify('Hãy thả file vào một Mục.');
    else files.start(dropBook, sectionId, paths);
  });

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

  /** Ctrl + Z hoàn tác lần xóa. Khi đọc và khi viết thì phím đó là của bút và khung soạn. */
  const undoKey = toast?.trashId !== undefined && view.screen !== 'read' && view.screen !== 'write';
  /** Phím tắt chung (US-55). Phím riêng của màn hình Đọc và Viết thì Reader và `useWriting` tự nghe. */
  const appKey = useRef<(e: KeyboardEvent) => void>(() => {});
  appKey.current = (e) => {
    const key = shortcutOf(e);
    if (!key) return;
    const text = view.screen === 'write' && view.session.kind !== 'diagram';
    // Đang viết chữ thì thanh tìm có sẵn của WebView2 tìm được trong bài. Đang đọc thì Reader quyết định.
    if (key === 'find-here' && (text || view.screen === 'read')) return;
    const first = view.screen === 'book' ? current?.sections[0] : undefined;
    const nothing = () => {};
    // Đang gõ trong một ô thì Ctrl + Z là của ô đó.
    const typing = (e.target as Element | null)?.closest?.('input:not([type=checkbox]), textarea');
    const resize = () => text && resizeText(RESIZE[key]!);
    const runs: Partial<Record<Shortcut, () => unknown>> = {
      find,
      'find-here': find,
      side: toggleSide,
      settings: () => setOpen({ kind: 'settings' }),
      help: () => setOpen({ kind: 'shortcuts' }),
      new: () => {
        if (view.screen === 'home') void openDialog('create');
        else if (first) void write(noteCreate({ section_id: first.id })).catch(setError);
      },
      add: () => first && !files.running && void files.pick(current!, first.id),
      bigger: resize,
      smaller: resize,
      normal: resize,
      browser: nothing,
      undo: undoKey && !typing ? () => undoDelete(toast.trashId!) : undefined,
    };
    const run = runs[key];
    if (!run) return;
    e.preventDefault();
    // Giữ phím thì chỉ tính một lần, trừ đổi cỡ chữ.
    if ((e.repeat && !(key in RESIZE)) || document.querySelector('[role="dialog"]')) return;
    run();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => appKey.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  let crumb: ReactNode = <b>Tất cả Sách</b>;
  let content: ReactNode = (
    <Home
      version={version}
      memory={homeMemory}
      allBooks={books}
      onOpenBook={(id) => go({ screen: 'book', bookId: id })}
      onRead={(bookId, documentId) => go({ screen: 'read', bookId, documentId })}
      onResume={(documentId) => void write(editBegin(documentId)).catch(setError)}
      onChanged={refresh}
      onCreateBook={() => openDialog('create')}
      onAddFolder={() => void pickFolder(null)}
      importing={files.running}
      onManageTags={() => setOpen({ kind: 'tags' })}
      backup={backup}
    />
  );
  if (view.screen === 'trash') {
    crumb = (
      <>
        <button type="button" onClick={() => go({ screen: 'home' })}>
          Tất cả Sách
        </button>
        <Icon name="next" />
        <b>Thùng rác</b>
      </>
    );
    content = (
      <TrashPage
        version={version}
        onRestored={restored}
        onPurged={(message) => {
          refresh();
          setToast({ message });
        }}
      />
    );
  } else if (view.screen !== 'home') {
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
              : view.screen === 'highlights'
              ? 'Đoạn tô'
              : view.screen === 'write'
                ? view.session.is_new
                  ? view.session.kind === 'diagram' ? 'Sơ đồ mới' : 'Bài viết mới'
                  : 'Đang sửa'
                : (current?.sections.flatMap((s) => s.documents).find((d) => d.id === view.documentId)?.title ?? '')}
          </b>
        </>
      );
    content =
      current &&
      view.screen !== 'read' &&
      view.screen !== 'write' &&
      (view.screen === 'book' ? (
        <BookPage
          book={current}
          section={view.section}
          onOpen={(documentId) => go({ screen: 'read', bookId: view.bookId, documentId })}
          onEdit={() => openDialog('edit')}
          onArrange={() => go({ screen: 'arrange', bookId: view.bookId })}
          onHighlights={() => go({ screen: 'highlights', bookId: view.bookId })}
          onExport={() => void exportBook(current)}
          exporting={exporting !== null}
          // Sách trống thì xóa ngay như một Tài liệu, có Tài liệu thì hỏi trước.
          onDelete={() => (current.document_count ? setOpen({ kind: 'delete-book', book: current }) : void deleteBook(current))}
          onAddFiles={(sectionId) => files.pick(current, sectionId)}
          onAddFolder={() => void pickFolder(current)}
          onNote={(sectionId) => void write(noteCreate({ section_id: sectionId })).catch(setError)}
          onDiagram={(sectionId) => void write(diagramCreate({ section_id: sectionId })).catch(setError)}
          importing={files.running}
          dropSectionId={dropSectionId}
        />
      ) : view.screen === 'highlights' ? (
        <HighlightsPage
          bookId={view.bookId}
          title={current.title}
          onOpen={(documentId, highlight) => go({ screen: 'read', bookId: view.bookId, documentId, highlight })}
        />
      ) : (
        <Arrange
          book={current}
          onChanged={changed}
          onTrashed={(message, trashId) => setToast({ message, trashId })}
          onDone={() => go({ screen: 'book', bookId: view.bookId })}
        />
      ));
  }

  let place = placeName(view);
  if (place === '') shown.current = null;
  else if (content || error) shown.current = { place, crumb, content };
  else if (shown.current) ({ place, crumb, content } = shown.current);
  useLayoutEffect(() => {
    if (scrollBox.current) scrollBox.current.scrollTop = scrolls.current.get(place) ?? 0;
  }, [place, ready]);

  const openDocumentId =
    view.screen === 'read' ? view.documentId : view.screen === 'write' ? view.session.document_id : null;

  const tray = (
    <>
      {files.state && <ImportTray state={files.state} onStop={files.stop} onDecide={files.decide} onClose={files.close} />}
      {exporting && !toast && (
        <div className="toast" role="status">
          <span>
            Đang xuất {exporting.title}: {exporting.done}/{exporting.total} file
          </span>
        </div>
      )}
      {toast && (
        <div
          key={toast.trashId}
          className="toast"
          role="alert"
          onPointerEnter={() => {
            clearTimeout(toastTimer.current);
            setToastHeld(true);
          }}
        >
          <span>{toast.message}</span>
          {toast.trashId !== undefined && (
            <button type="button" title={undoKey ? 'Ctrl + Z' : undefined} onClick={() => undoDelete(toast.trashId!)}>
              <Icon name="undo" />
              Hoàn tác
            </button>
          )}
          {toast.open && (
            <button type="button" onClick={() => void go(toast.open!)}>
              Mở
            </button>
          )}
          <button type="button" className="ib" aria-label="Đóng câu báo" onClick={() => setToast(null)}>
            <Icon name="x" />
          </button>
          {toast.trashId !== undefined && !toastHeld && <i className="toast-time" style={{ animationDuration: `${TOAST_MS}ms` }} aria-hidden="true" />}
        </div>
      )}
    </>
  );

  if (!ready) return <div className="app" />;

  return (
    <div className="app">
      {/* Một nút cho cả hai trạng thái, CSS dời chỗ, nên bấm xong vẫn giữ focus. */}
      <button
        type="button"
        className="ib side-toggle"
        aria-label={sideHidden ? 'Hiện cột trái' : 'Ẩn cột trái'}
        title={sideHidden ? 'Hiện cột trái (Ctrl + \\)' : 'Ẩn cột trái (Ctrl + \\)'}
        onClick={toggleSide}
      >
        <Icon name="side" />
      </button>
      <nav className="side" aria-label="Thư viện" hidden={sideHidden}>
        <div className="brand">
          <img className="logo" src={logo} alt="" />
          BokStorage
        </div>
        <button type="button" className="find" onClick={find}>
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
              openDocumentId={openDocumentId}
              onRead={(documentId) => go({ screen: 'read', bookId: b.id, documentId })}
            />
          ))}
        </div>
        <div className="side-foot">
          <button type="button" className="row" title="Ở màn hình chính: Ctrl + N" onClick={() => openDialog('create')}>
            <Icon name="plus" />
            <span>Tạo Sách</span>
          </button>
          <button
            type="button"
            className="row"
            aria-current={view.screen === 'trash' ? 'page' : undefined}
            onClick={() => go({ screen: 'trash' })}
          >
            <Icon name="trash" />
            <span>Thùng rác</span>
          </button>
          <button type="button" className="row" title="Ctrl + ," onClick={() => setOpen({ kind: 'settings' })}>
            <Icon name="gear" />
            <span>Cài đặt</span>
          </button>
          {backup.status?.last_ok && <small className="side-backup">Backup: {backupAt(backup.status.last_ok)}</small>}
        </div>
      </nav>
      {view.screen === 'read' ? (
        <Reader
          key={`${view.documentId}-${view.revisionId ?? 0}-${view.opened ?? 0}`}
          documentId={view.documentId}
          revisionId={view.revisionId}
          startNotice={view.notice}
          find={view.find}
          highlight={view.highlight}
          onHighlights={() => go({ screen: 'highlights', bookId: view.bookId })}
          onFind={find}
          onResizeText={resizeText}
          onAppKey={(e) => appKey.current(e)}
          settings={settings}
          crumb={crumb}
          onOpen={(documentId) => go({ screen: 'read', bookId: view.bookId, documentId })}
          onBook={() => go({ screen: 'book', bookId: view.bookId })}
          onEdit={() => write(editBegin(view.documentId))}
          onNote={() => write(noteCreate({ after_document_id: view.documentId }))}
          onReplace={(title) => files.replace(view.documentId, title)}
          onDelete={() => deleteDocument(view.bookId, view.documentId)}
          importing={files.running}
          taking={takings[view.documentId]}
          onOfficeDropped={() => forget(view.documentId)}
          officeClosed={officeClosed[view.documentId] ?? 0}
          onVersion={(revisionId, notice) =>
            show({ ...view, find: undefined, highlight: undefined, revisionId: revisionId ?? undefined, notice, opened: (view.opened ?? 0) + 1 })
          }
          onSettings={() => setOpen({ kind: 'settings' })}
          onSettingsChanged={setSettings}
          onChanged={refreshSoon}
          flush={flushReading}
        >
          {tray}
        </Reader>
      ) : view.screen === 'write' ? (
        <Suspense fallback={<main className="center lib" />}>
          <WritingScreen
            key={view.session.session_id}
            session={view.session}
            fontSize={settings.font_size}
            onResizeText={resizeText}
            crumb={crumb}
            onFinished={({ document: d, lost_bookmarks }) => {
              const notice = lostNotice('Đã lưu.', lost_bookmarks);
              show(d ? { screen: 'read', bookId: view.bookId, documentId: d.id, notice } : view.back);
              refresh();
            }}
            onDiscarded={() => {
              show(view.back);
              refresh();
            }}
            leave={leaveWriting}
          >
            {tray}
          </WritingScreen>
        </Suspense>
      ) : (
        <main className={place === 'home' ? 'center lib at-home' : 'center lib'}>
          <div className="top">
            <nav className="crumb" aria-label="Đang ở">
              {crumb}
            </nav>
          </div>
          <div className="scroll" ref={scrollBox} onScroll={(e) => scrolls.current.set(place, e.currentTarget.scrollTop)}>
            <div className="wrap" key={place}>
              {error && <Alert message={error.message} />}
              {files.notice && <Alert message={files.notice} />}
              {content}
            </div>
          </div>
          {tray}
        </main>
      )}
      {finding && (
        <Search
          start={lastQuery.current}
          books={books}
          onQuery={(q) => (lastQuery.current = q)}
          onOpen={openFound}
          onClose={() => setFinding(false)}
        />
      )}
      {files.askClose && (
        <Dialog
          title={files.running ? 'Đang thêm file. Vẫn đóng?' : 'Đang xuất Sách. Vẫn đóng?'}
          onClose={files.keepOpen}
          noX
          footer={
            <>
              <span className="gap" />
              <button type="button" onClick={files.keepOpen}>
                Chờ xong
              </button>
              <button type="button" className="primary danger" onClick={close}>
                Đóng
              </button>
            </>
          }
        >
          <p className="lead">
            {files.running
              ? 'File đã thêm xong vẫn giữ. File đang thêm dở sẽ không có trong Sách.'
              : 'Folder đang xuất sẽ thiếu file. Thư viện không bị ảnh hưởng.'}
          </p>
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
        <SettingsDialog
          settings={settings}
          onChanged={setSettings}
          backup={backup}
          onRestore={files.running || exporting ? null : () => void openRestore()}
          onShortcuts={() => setOpen({ kind: 'shortcuts' })}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === 'shortcuts' && <ShortcutsDialog onClose={() => setOpen(null)} />}
      {open?.kind === 'folder' && (
        <FolderDialog
          plan={open.plan}
          bookTitle={open.book?.title ?? null}
          onAdd={(title, sections) => void addFolder(title, sections, open.book, open.requestId)}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === 'restore' && (
        <RestoreDialog folder={backup.status?.folder ?? null} onRestored={onRestored} onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'delete-book' && (
        <ConfirmDialog
          title={`Xóa Sách ${open.book.title} và ${open.book.document_count} Tài liệu?`}
          message="Tất cả vào Thùng rác, khôi phục được trong 30 ngày."
          action="Xóa"
          onClose={() => setOpen(null)}
          onConfirm={() => void deleteBook(open.book)}
        />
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
function useImport(onAdded: (documentId: number, changed: boolean) => void) {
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

  function begin(groups: ImportGroup[], replacing = false) {
    setNotice(null);
    const r = new ImportRun(groups, replacing, {
      onChange: setState,
      onAdded: (documentId) => added.current(documentId, replacing),
      // Có thể vừa dùng lại một Bản cũ của Tài liệu đang đọc.
      onRestored: (documentId) => added.current(documentId, true),
    });
    run.current = r;
    setState(r.state);
    void r.run();
  }

  const isBusy = () => run.current !== null && !run.current.state.done;

  /** Thêm cả thư mục, mỗi nhóm vào một Mục (US-47). */
  function startFolder(groups: ImportGroup[]) {
    if (isBusy()) setNotice('Đang thêm file. Hãy chờ xong rồi thêm tiếp.');
    else begin(groups);
  }

  function start(book: BookDetail, sectionId: number, paths: string[]) {
    if (paths.length === 0) return;
    if (isBusy()) {
      setNotice('Đang thêm file. Hãy chờ xong rồi thêm tiếp.');
      return;
    }
    if (paths.length > MAX_FILES_PER_IMPORT) {
      setNotice(`Mỗi lần thêm tối đa ${MAX_FILES_PER_IMPORT} file. Bạn đang chọn ${paths.length} file.`);
      return;
    }
    const section = book.sections.find((s) => s.id === sectionId);
    if (section) begin([{ place: section.title, paths, open: async () => ({ section_id: sectionId }) }]);
  }

  /** Chọn một file rồi Thay file của Tài liệu (US-27). Kết quả hiện ở khung tiến độ; không mở được hộp chọn file thì ném lỗi. */
  async function replace(documentId: number, title: string) {
    const paths = await importPick(false);
    if (paths.length > 0 && !isBusy()) begin([{ place: title, paths, open: async () => ({ document_id: documentId }) }], true);
  }

  async function pick(book: BookDetail, sectionId: number) {
    try {
      start(book, sectionId, await importPick(true));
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
    startFolder,
    pick,
    replace,
    notify: setNotice,
    clearNotice: () => setNotice(null),
    stop: () => run.current?.stop(),
    decide: (choice: DupChoice, forAll: boolean) => run.current?.decide(choice, forAll),
    close: () => setState(null),
    askToClose: () => setAskClose(true),
    keepOpen: () => setAskClose(false),
  };
}

/** Bấm đóng mà ghi mãi không xong thì chờ tối đa bấy lâu. */
const CLOSE_READING_MS = 1000;
const CLOSE_WRITING_MS = 10_000;

/**
 * Bấm đóng cửa sổ: đang thêm file thì hỏi lại (US-13), đang đọc thì ghi Chỗ đang đọc trước (US-19),
 * đang viết thì coi như bấm Xong (US-39), không ghi được cả bản nháp thì không đóng.
 * Không làm gì trong ba việc đó thì không nghe, cửa sổ đóng như thường. Trả về hàm đóng, không hỏi việc thêm file.
 */
function useCloseGuard(
  screen: View['screen'],
  importing: boolean,
  flush: { readonly current: () => Promise<void> },
  leave: { readonly current: (closing: boolean) => Promise<boolean> },
  ask: () => void,
): () => void {
  const active = screen === 'read' || screen === 'write' || importing;
  const finish = async () => {
    const after = (ms: number) => new Promise<true>((r) => setTimeout(() => r(true), ms));
    if (screen === 'write') {
      if (!(await Promise.race([leave.current(true), after(CLOSE_WRITING_MS)]))) return;
    } else await Promise.race([flush.current(), after(CLOSE_READING_MS)]);
    await closeWindow();
  };
  const latest = useRef({ importing, ask, finish });
  latest.current = { importing, ask, finish };

  useEffect(() => {
    if (!active) return;
    return onCloseRequested(() => {
      const { importing, ask, finish } = latest.current;
      if (importing) ask();
      else void finish();
    });
  }, [active]);

  return () => void finish();
}

/**
 * Kéo file từ File Explorer vào cửa sổ. `onDrop` nhận Mục được thả vào: Mục ở đúng chỗ đó, hoặc Mục duy nhất của Sách.
 * Trả về Mục đang được kéo qua, để tô đậm.
 */
function useFileDrop(
  book: BookDetail | null,
  enabled: boolean,
  onDrop: (paths: string[], sectionId: number | null) => Promise<void>,
): number | null {
  const [over, setOver] = useState<number | null>(null);
  const latest = useRef({ book, onDrop });
  latest.current = { book, onDrop };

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
      void latest.current.onDrop(e.paths, id);
    });
    return () => {
      stop();
      setOver(null);
    };
  }, [enabled]);

  return over;
}
