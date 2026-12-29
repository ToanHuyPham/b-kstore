import { useCallback, useEffect, useImperativeHandle, useRef, useState, type MutableRefObject, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { layoutUrl, originalUrl, viewBase, viewHtml } from './bookdoc';
import { kindLabel } from './BookPage';
import { BookmarkList } from './Bookmarks';
import {
  bookmarkAdd,
  bookmarkDelete,
  bookmarkRestore,
  bookmarkUpdate,
  documentOpen,
  documentSaveOriginal,
  documentSavePick,
  editDiscard,
  highlightAdd,
  highlightDelete,
  highlightRestore,
  highlightUpdate,
  linkOpen,
  officeEditBegin,
  officeStatus,
  readingSetView,
  settingsUpdate,
  trashRestore,
  type Bookmark,
  type Highlight,
  type HighlightColor,
  type OfficeApp,
  type OpenedDocument,
  type Position,
  type ReadStatus,
  type Settings,
  type ViewMode,
} from './commands';
import { Dialog } from './Dialog';
import { HighlightList, HighlightPopup } from './Highlights';
import { Icon, STATUS_LABEL, StatusIcon } from './icons';
import { startOcr, stopOcr, useOcrJob } from './ocrJob';
import { ImageView } from './ImageView';
import { MediaView } from './MediaView';
import { OFFICE_NAME, type Taking } from './officeEdits';
import { RESIZE, shortcutOf, type Resize } from './keys';
import { MoreMenu } from './MoreMenu';
import { dateTime, daysLeft, OldVersions } from './OldVersions';
import { PdfView } from './PdfView';
import { usePen } from './Pen';
import { usePictures } from './Pictures';
import { ReadingFrame } from './ReadingFrame';
import { SheetView } from './SheetView';
import { ReadingPart, Toc, type Heading } from './Toc';
import { findRanges, FindMarks, parseQuery, type Finding } from './read/findWords';
import { Ink } from './read/ink';
import { areaOf, HighlightPaint, locateIn, passageIn, TextIndex, type Area, type Passage } from './read/passages';
import { ReadingSession } from './read/session';
import { FrameSheet, TextInk } from './read/textInk';
import { BLOCKS, lastIndex, TextPositions } from './read/textPositions';
import { fileSize, lostBookmarksText } from './text';

type Props = {
  documentId: number;
  /** Đọc thử Bản cũ này thay vì bản đang dùng (US-41). */
  revisionId?: number;
  /** Câu báo hiện ngay lúc mở, ví dụ sau khi dùng lại Bản cũ. */
  startNotice?: string;
  /** Mở từ kết quả tìm kiếm: tới chỗ này và tô từ khóa (US-24). */
  find?: FoundAt;
  /** Mở từ danh sách Đoạn tô của Sách: tới Đoạn tô này (US-48). */
  highlight?: number;
  /** Mở danh sách Đoạn tô của cả Sách. */
  onHighlights: () => void;
  /** Mở hộp Tìm. */
  onFind: () => void;
  /** Đổi cỡ chữ một nấc. */
  onResizeText: (by: Resize) => void;
  /** Phím tắt chung của app, để chuyển phím bấm trong Khung đọc ra. */
  onAppKey: (e: KeyboardEvent) => void;
  settings: Settings;
  crumb: ReactNode;
  /** Mở Tài liệu khác trong cùng Sách. */
  onOpen: (documentId: number) => void;
  /** Về Mục lục của Sách. */
  onBook: () => void;
  /** Sửa Tài liệu đang đọc. Lỗi thì ném ra để hiện ở đây. */
  onEdit: () => Promise<void>;
  /** Viết một Bài viết mới ngay sau Tài liệu đang đọc. */
  onNote: () => Promise<void>;
  /** Chọn file để Thay file của Tài liệu đang đọc. */
  onReplace: (title: string) => Promise<void>;
  /** Chuyển Tài liệu đang đọc vào Thùng rác. */
  onDelete: () => Promise<void>;
  /** Đang thêm hay thay file khác nên chưa Thay file được. */
  importing: boolean;
  /** Đang lấy bản vừa lưu trong Office của Tài liệu này về, hoặc lần lấy gần nhất bị lỗi (US-40). */
  taking?: Taking;
  /** Vừa bỏ bản không lấy được. */
  onOfficeDropped: () => void;
  /** Tăng mỗi khi một lần sửa Tài liệu này bằng Office kết thúc. */
  officeClosed: number;
  /** Đọc thử một Bản cũ, hoặc `null` để về bản đang dùng. */
  onVersion: (revisionId: number | null, notice?: string) => void;
  onSettings: () => void;
  onSettingsChanged: (settings: Settings) => void;
  /** Trạng thái đọc hay Chỗ đang đọc vừa đổi: đọc lại Mục lục và danh sách Sách. */
  onChanged: () => void;
  /** Ghi ngay Chỗ đang đọc, để gọi trước khi đóng cửa sổ. */
  flush: MutableRefObject<() => Promise<void>>;
  /** Khung tiến độ Thêm file, nếu đang thêm. */
  children?: ReactNode;
};

/** Từ khóa, và chỗ khớp trong Tài liệu: Trang, slide hay sheet, dòng của sheet, hoặc ký tự. */
export type FoundAt = { q: string; page_no: number | null; row: number | null; char_offset: number | null };

/** Chỗ đang xem trong nội dung, và nhảy tới một chỗ khác. */
export type Place = {
  /** `null` khi nội dung chưa hiện xong. */
  here: () => Position | null;
  /** `false` khi nội dung không dài tới đó. */
  go: (to: Position) => boolean;
  /** Chữ đang bôi đen. Âm thanh và video thì không có. */
  selected?: () => Passage[];
  /** Phóng Trang một nấc. Chỉ PDF và slide có. */
  zoom?: (by: Resize) => void;
};

/** Chữ vừa bôi đen, hoặc Đoạn tô vừa bấm vào. `null` là bấm ra chỗ khác. */
export type Touched = { area: Area; passages: Passage[] } | { area: Area; id: number } | null;

/** Màu tô dùng gần nhất, nhớ tới khi tắt app. */
let lastColor: HighlightColor = 'yellow';

const TOP: Position = { page_no: 1, ratio: 0, char_offset: 0, time_ms: 0 };

type Content = { kind: 'text'; html: string } | { kind: 'pdf'; url: string } | { kind: 'sheet' } | { kind: 'image' } | { kind: 'media'; as: 'audio' | 'video' } | { kind: 'none'; message: string };

/** Màn hình Đọc: cột giữa và cột phải (US-14, US-16, US-17, US-18, US-19, US-20, US-23, US-42, US-43, US-44, US-45). Mỗi Tài liệu dựng lại từ đầu. */
export function Reader(props: Props) {
  const { documentId, revisionId, startNotice, find, highlight, onHighlights, onFind, onResizeText, onAppKey, settings, crumb, onOpen, onBook, onEdit, onNote, onReplace, onDelete, importing, taking, onOfficeDropped, officeClosed, onVersion, onSettings, onSettingsChanged, onChanged, flush, children } = props;
  const [doc, setDoc] = useState<OpenedDocument | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [status, setStatus] = useState<ReadStatus>('unread');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(startNotice ?? null);
  const [listing, setListing] = useState(false);
  const [marking, setMarking] = useState(false);
  /** Bookmark đang sửa ghi chú, và Bookmark vừa xóa còn Hoàn tác được. */
  const [noting, setNoting] = useState<number | null>(null);
  const [dropped, setDropped] = useState<{ id: number; what: 'mark' | 'highlight' } | null>(null);
  /** Hộp tô đang mở, `noting` là mở để gõ ghi chú. */
  const [touched, setTouched] = useState<(NonNullable<Touched> & { noting?: boolean }) | null>(null);
  const place = useRef<Place>(null);
  const [finding, setFinding] = useState<Finding | null>(() =>
    find ? { query: parseQuery(find.q), seek: true, row: find.row ?? undefined, sheet: find.page_no ?? undefined } : null,
  );
  const found = useRef(find);
  const wanted = useRef(highlight);
  const [restoring, setRestoring] = useState(false);
  /** Máy có app Office nào. `null` là chưa biết. */
  const [offices, setOffices] = useState<Record<OfficeApp, boolean> | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [headings, setHeadings] = useState<Heading[]>([]);
  /** Phần đang đọc trong `headings`. */
  const [part] = useState(() => new ReadingPart());
  const session = useRef<ReadingSession | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const wide = useWide();
  const changed = useRef(onChanged);
  changed.current = onChanged;

  useEffect(() => {
    let alive = true;
    const fail = (e: ApiError) => alive && setError(e.message);
    documentOpen(documentId, revisionId ?? null).then(async (opened) => {
      if (!alive) return;
      // Mở để xem chỗ vừa tìm thì chưa đổi Chỗ đang đọc, tới khi người dùng cuộn.
      const goal = opened.highlights.find((h) => h.id === wanted.current);
      const d = found.current ? atFound(opened, found.current) : goal && !goal.is_lost ? atHighlight(opened, goal) : opened;
      if (goal?.is_lost) setNotice(LOST_HIGHLIGHT);
      setDoc(d);
      setStatus(d.status);
      changed.current();
      if (d.damaged) {
        setContent({ kind: 'none', message: 'File gốc bị hỏng. Hãy khôi phục từ backup.' });
        return;
      }
      // Đọc thử Bản cũ thì không ghi Chỗ đang đọc, không tự đổi Trạng thái đọc.
      if (!d.old_version) {
        const s = new ReadingSession(documentId, d.revision_id, d.status, {
          onStatus: (next) => {
            if (alive) setStatus(next);
            changed.current();
          },
          onError: fail,
        });
        session.current = s;
        flush.current = () => s.flush();
      }
      try {
        if (d.view_mode && d.view_mode !== opened.view_mode) await readingSetView(d.id, d.view_mode);
        const next = await loadContent(d);
        if (alive) setContent(next);
      } catch (e) {
        fail(e as ApiError);
      }
    }, fail);
    return () => {
      alive = false;
      flush.current = () => Promise.resolve();
      // Ghi xong mới đọc lại Mục lục và nút Đọc tiếp.
      void session.current?.close().then(() => changed.current());
      session.current = null;
    };
  }, [documentId, revisionId, flush]);

  // Đóng file trong Office là hết lần sửa. Tài liệu có thể còn đang mở lúc đó, nên so với lần đếm lúc bắt đầu.
  const closedBefore = useRef(officeClosed);
  const latestClosed = useRef(officeClosed);
  latestClosed.current = officeClosed;
  useEffect(() => {
    if (officeClosed === closedBefore.current || !doc?.office_session) return;
    closedBefore.current = officeClosed;
    setDoc({ ...doc, office_session: null });
  }, [officeClosed, doc]);

  const officeApp = doc?.office_app ?? null;
  useEffect(() => {
    if (officeApp) officeStatus().then(setOffices, () => {});
  }, [officeApp]);

  // Cho phím mũi tên, Page Down cuộn được ngay, không phải bấm vào nội dung trước.
  useEffect(() => scroller.current?.focus({ preventScroll: true }), []);

  /** Bảng tính: cuối sheet chưa phải là cuối Tài liệu, trừ sheet cuối. */
  const lastPart = useRef(true);
  const checkEnd = useCallback(() => {
    const box = scroller.current;
    if (box) session.current?.atEnd(lastPart.current && box.scrollTop + box.clientHeight >= box.scrollHeight - 4);
  }, []);

  /** Chỗ đang đọc của từng chế độ xem trong lần mở này, để đổi qua đổi lại vẫn về chỗ cũ. */
  const places = useRef<Partial<Record<ViewMode, Position>>>({});
  const moved = (position: Position) => {
    if (doc?.view_mode) places.current[doc.view_mode] = position;
    session.current?.moved(position);
  };
  /** `at` là chỗ cần tới trong chế độ mới, thay cho chỗ đang đọc dở ở đó. */
  async function setMode(view_mode: ViewMode, at?: Position) {
    if (!doc || view_mode === doc.view_mode) return;
    // Word nhớ riêng chỗ của từng chế độ; với bảng tính thì `position` lúc mở chỉ đúng cho chế độ lúc mở.
    const position = at ?? places.current[view_mode] ?? (doc.kind === 'word' ? doc.position : {});
    const next = { ...doc, view_mode, position };
    try {
      await session.current?.flush();
      if (!doc.old_version) await readingSetView(doc.id, view_mode);
      const shown = await loadContent(next);
      session.current?.atEnd(false);
      lastPart.current = true;
      setHeadings([]);
      part.set(-1);
      setHovered(null);
      setTouched(null);
      setFinding((f) => f && { ...f, seek: false });
      setDoc(next);
      setContent(shown);
      if (at) places.current[view_mode] = at;
      if (places.current[view_mode]) session.current?.moved(position);
    } catch (e) {
      setNotice((e as ApiError).message);
    }
  }

  const go = useRef<(e: KeyboardEvent) => void>(() => {});
  go.current = (e) => {
    const key = shortcutOf(e);
    if (!key) return;
    if (key === 'find-here') {
      // Bài chữ nằm đủ trên màn hình nên thanh tìm có sẵn của WebView2 tìm được. PDF, bảng tính chỉ dựng phần đang xem.
      if (content?.kind === 'text') return;
      e.preventDefault();
      return onFind();
    }
    const by = RESIZE[key];
    if (by === undefined && !['next', 'previous', 'mark', 'paint', 'edit', 'new'].includes(key)) return;
    // Đang gõ chữ hay đang mở hộp thoại thì phím này là của chỗ đó.
    if (document.querySelector('[role="dialog"]') || (e.target as Element | null)?.closest?.('input, textarea')) return;
    e.preventDefault();
    if (by !== undefined) return content?.kind === 'text' ? onResizeText(by) : place.current?.zoom?.(by);
    if (!doc || doc.old_version) return;
    if (key === 'mark') return void (canMark && mark());
    if (key === 'paint') return void (canPaint && paint(place.current?.selected?.() ?? [], lastColor));
    if (key === 'edit') return void (!e.repeat && edit?.());
    if (key === 'new') return void (!e.repeat && write(onNote));
    if (key === 'previous') doc.previous && onOpen(doc.previous.id);
    else if (doc.next) onOpen(doc.next.id);
    else onBook();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => go.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Bookmark (US-21). Ảnh và bảng tính không có, kể cả bảng tính ở Đúng bố cục.
  const canMark =
    !!doc && !doc.old_version && doc.kind !== 'sheet' && ['text', 'pdf', 'media'].includes(content?.kind ?? '');
  const setBookmarks = (bookmarks: Bookmark[]) => setDoc((d) => d && { ...d, bookmarks });
  const adding = useRef(false);
  /** Đánh dấu chỗ đang xem, rồi mở ô ghi chú. */
  async function mark() {
    const at = place.current?.here();
    if (!doc || !at || adding.current) return;
    adding.current = true;
    try {
      const { id, bookmarks } = await bookmarkAdd(doc.id, doc.revision_id, at);
      setBookmarks(bookmarks);
      setNoting(id);
      if (!wide) setMarking(true);
    } catch (e) {
      setNotice((e as ApiError).message);
    } finally {
      adding.current = false;
    }
  }
  const change = async <T,>(action: Promise<T>, done: (list: T) => void) => {
    try {
      done(await action);
      return true;
    } catch (e) {
      setNotice((e as ApiError).message);
      return false;
    }
  };
  async function dropMark(id: number) {
    if (!(await change(bookmarkDelete(id), setBookmarks))) return;
    setNotice(null);
    setDropped({ id, what: 'mark' });
  }
  const undoDrop = () => {
    if (dropped === null) return;
    setDropped(null);
    if (dropped.what === 'mark') void change(bookmarkRestore(dropped.id), setBookmarks);
    else void change(highlightRestore(dropped.id), setHighlights);
  };
  function openMark(b: Bookmark) {
    openPlace(b, 'Bookmark này không còn đúng vị trí, nên mở ở đầu Tài liệu.');
  }
  function openPlace(b: Pick<Bookmark, 'position' | 'is_lost'>, lost: string) {
    setMarking(false);
    // Để phím mũi tên, Page Down cuộn được ngay.
    scroller.current?.focus({ preventScroll: true });
    const mode = b.position.page_no != null ? 'layout' : 'flow';
    if (!b.is_lost && doc && doc.modes.length > 1 && doc.view_mode !== mode) return void setMode(mode, b.position);
    if (!b.is_lost && place.current?.go(b.position)) return;
    place.current?.go(TOP);
    setNotice(lost);
  }

  // Đoạn tô (US-48). Loại nào đọc theo chữ hay theo Trang thì tô được; PDF scan không có chữ nên không bôi đen được.
  const canPaint = canMark && content?.kind !== 'media';
  const setHighlights = (highlights: Highlight[]) => setDoc((d) => d && { ...d, highlights });
  /** Đoạn tô vừa bỏ, để ô ghi chú đang đóng lại không ghi vào nó nữa. */
  const removed = useRef<number | null>(null);
  /** Tô các đoạn này, mỗi Trang một Đoạn tô. Trả về mã của đoạn đầu. */
  async function paint(passages: Passage[], color: HighlightColor): Promise<number | null> {
    if (!doc || passages.length === 0 || adding.current) return null;
    adding.current = true;
    let first: number | null = null;
    try {
      for (const { position, quote } of passages) {
        const { id, highlights } = await highlightAdd(doc.id, doc.revision_id, position, quote, color);
        first ??= id;
        setHighlights(highlights);
      }
      setTouched(null);
      unselect(scroller.current);
    } catch (e) {
      setNotice((e as ApiError).message);
    } finally {
      adding.current = false;
    }
    return first;
  }
  async function pickColor(color: HighlightColor) {
    lastColor = color;
    if (!touched) return;
    if ('id' in touched) void change(highlightUpdate(touched.id, color, null), setHighlights);
    else await paint(touched.passages, color);
  }
  async function startNote() {
    if (!touched || 'id' in touched) return;
    const { area, passages } = touched;
    const id = await paint(passages, lastColor);
    if (id !== null) setTouched({ area, id, noting: true });
  }
  async function dropHighlight(id: number) {
    removed.current = id;
    setTouched(null);
    if (!(await change(highlightDelete(id), setHighlights))) return;
    setNotice(null);
    setDropped({ id, what: 'highlight' });
  }
  const saveNote = (id: number, note: string) => {
    if (removed.current !== id) void change(highlightUpdate(id, null, note), setHighlights);
  };
  function openHighlight(h: Highlight) {
    openPlace(h, LOST_HIGHLIGHT);
  }
  const chosen = touched && 'id' in touched ? (doc?.highlights.find((h) => h.id === touched.id) ?? null) : null;
  // Cuộn thì chữ đi chỗ khác, nên đóng hộp. Đang gõ ghi chú cũng vậy, đóng là đã lưu.
  useEffect(() => {
    const box = scroller.current;
    if (!touched || !box) return;
    const top = box.scrollTop;
    const close = () => Math.abs(box.scrollTop - top) > 24 && setTouched(null);
    box.addEventListener('scroll', close);
    return () => box.removeEventListener('scroll', close);
  }, [touched]);

  const openLink = (url: string) => void linkOpen(url).catch((e: ApiError) => setNotice(e.message));

  /** Ghi Chỗ đang đọc xong mới mở màn hình Viết, để mở đúng chỗ đó. */
  const write = async (open: () => Promise<void>) => {
    try {
      await session.current?.flush();
      await open();
    } catch (e) {
      setNotice((e as ApiError).message);
    }
  };

  /** Lưu File gốc của bản đang dùng ra ngoài (US-31). */
  async function saveOriginal() {
    try {
      const path = await documentSavePick(documentId);
      if (path === null) return;
      await documentSaveOriginal(documentId, path);
      setNotice(`Đã lưu vào ${path}.`);
    } catch (e) {
      setNotice((e as ApiError).message);
    }
  }

  /** Dùng lại Bản cũ đang đọc thử. */
  async function restore() {
    if (!doc?.old_version) return;
    setRestoring(true);
    try {
      const { lost_bookmarks } = await trashRestore(doc.old_version.trash_id);
      onVersion(null, `Đã dùng lại bản này. Bản vừa rồi nằm trong Bản cũ.${lostBookmarksText(lost_bookmarks)}`);
    } catch (e) {
      setNotice((e as ApiError).message);
      setRestoring(false);
    }
  }
  const old = doc?.old_version;
  const office = officeApp && OFFICE_NAME[officeApp];
  const missing = officeApp !== null && offices?.[officeApp] === false;
  const editingIn = !old && doc?.office_session ? office : null;

  /** Mở bản làm việc bằng Office. Đang sửa dở thì mở lại đúng bản đó. */
  const editInOffice = () =>
    write(async () => {
      const { session_id } = await officeEditBegin(documentId);
      closedBefore.current = latestClosed.current;
      setDoc((d) => d && { ...d, office_session: session_id });
    });
  /** Bỏ bản không lấy về được, giữ bản đang dùng. */
  const dropOfficeEdit = () =>
    write(async () => {
      if (doc?.office_session) await editDiscard(doc.office_session);
      onOfficeDropped();
      setDoc((d) => d && { ...d, office_session: null });
    });
  /** Việc của nút Sửa. `null` khi Tài liệu này không sửa được trong app hay bằng Office. */
  const edit =
    !doc || old || doc.damaged
      ? null
      : ['md', 'txt', 'diagram'].includes(doc.kind)
        ? () => void write(onEdit)
        : office && !missing
          ? () => void editInOffice()
          : null;
  const replace = () => {
    setListing(false);
    if (doc) void onReplace(doc.title).catch((e: ApiError) => setNotice(e.message));
  };

  const cannotReplace = editingIn
    ? `Tài liệu đang được sửa bằng ${editingIn}. Hãy đóng file trong ${editingIn} trước.`
    : importing
      ? 'Đang thêm file. Hãy chờ xong rồi Thay file.'
      : null;

  /** Việc ít dùng, nằm trong nút ⋯. */
  const rareActions = (
    <>
      <button type="button" role="menuitem" title="Xem và lấy lại Bản cũ của Tài liệu này" onClick={() => setListing(true)}>
        <Icon name="undo" />
        <span>Bản cũ</span>
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={cannotReplace !== null}
        title={cannotReplace ?? 'Chọn một file để thay cho file đang dùng'}
        onClick={replace}
      >
        <Icon name="swap" />
        <span>Thay file…</span>
      </button>
      <button type="button" role="menuitem" title="Chép file đã thêm vào ra ngoài, giống từng byte" onClick={() => void saveOriginal()}>
        <Icon name="save" />
        <span>Lưu file gốc…</span>
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={editingIn !== null}
        title={editingIn ? cannotReplace! : 'Chuyển Tài liệu này vào Thùng rác'}
        onClick={() => void write(onDelete)}
      >
        <Icon name="trash" />
        <span>Xóa</span>
      </button>
    </>
  );

  const writeButtons = doc && !old && (
    <div className="write-acts">
      {!doc.damaged && ['md', 'txt', 'diagram'].includes(doc.kind) && (
        <button type="button" title="Sửa Tài liệu này (Ctrl + E)" onClick={() => void write(onEdit)}>
          <Icon name="pen" />
          <span>Sửa</span>
        </button>
      )}
      {!doc.damaged && office && (
        <button
          type="button"
          disabled={missing}
          title={missing ? noOffice(office) : `Mở bằng ${office} (Ctrl + E). Lưu trong ${office} thì bản mới tự về đây.`}
          onClick={() => void editInOffice()}
        >
          <Icon name="pen" />
          <span>Sửa bằng {office}</span>
        </button>
      )}
      <button type="button" className="note-new" title="Viết một bài mới, đặt ngay sau Tài liệu này (Ctrl + N)" onClick={() => void write(onNote)}>
        <Icon name="plus" />
        <span>Viết mới</span>
      </button>
      <MoreMenu label="Bản cũ, Thay file, Lưu file gốc, Xóa">{rareActions}</MoreMenu>
    </div>
  );

  const marks = canMark && (
    <BookmarkList
      list={doc.bookmarks}
      unit={doc.kind === 'slide' ? 'Slide' : doc.modes.length > 1 ? 'Đúng bố cục, Trang' : 'Trang'}
      editing={noting}
      onEdit={setNoting}
      onTyped={marking ? undefined : () => scroller.current?.focus({ preventScroll: true })}
      onNote={(id, note) => void change(bookmarkUpdate(id, note), setBookmarks)}
      onOpen={openMark}
      onDelete={(id) => void dropMark(id)}
    />
  );
  const paints = canPaint && (
    <>
      {doc.highlights.length > 0 ? (
        <>
          <HighlightList
            list={doc.highlights}
            unit={doc.kind === 'slide' ? 'Slide' : doc.modes.length > 1 ? 'Đúng bố cục, Trang' : 'Trang'}
            onOpen={openHighlight}
            onDelete={(id) => void dropHighlight(id)}
          />
          <button type="button" className="mark-add" onClick={onHighlights}>
            <Icon name="marker" />
            Đoạn tô của cả Sách
          </button>
        </>
      ) : (
        <p className="hint">Bôi đen một đoạn chữ rồi chọn màu để tô, hoặc bấm Ctrl + H.</p>
      )}
    </>
  );
  const markButton = (
    <button type="button" className="mark-add" title="Ctrl + B" onClick={() => void mark()}>
      <Icon name="mark" />
      Đánh dấu chỗ này
    </button>
  );

  /** Câu báo ở dưới cùng. Đang mở hộp Bookmark thì nằm trong hộp, để còn bấm được. */
  const toast = (notice || dropped !== null) && (
    <div className="toast" role="alert">
      <span>{notice ?? (dropped?.what === 'mark' ? 'Đã xóa Bookmark.' : 'Đã bỏ tô.')}</span>
      {!notice && (
        <button type="button" onClick={undoDrop}>
          Hoàn tác
        </button>
      )}
      <button type="button" className="ib" aria-label="Đóng câu báo" onClick={() => (notice ? setNotice(null) : setDropped(null))}>
        <Icon name="x" />
      </button>
    </div>
  );

  const statusPicker = doc && !doc.damaged && !old && (
    <div className="status-pick" role="radiogroup" aria-label="Trạng thái đọc">
      {(['unread', 'reading', 'done'] as const).map((s) => (
        <button
          key={s}
          type="button"
          role="radio"
          aria-checked={status === s}
          title={STATUS_LABEL[s]}
          onClick={() => void session.current?.setStatus(s)}
        >
          <StatusIcon status={s} />
          <span>{STATUS_LABEL[s]}</span>
        </button>
      ))}
    </div>
  );

  return (
    <>
      <main className="center lib">
        <div className="top">
          <nav className="crumb" aria-label="Đang ở">
            {crumb}
          </nav>
          <span className="gap" />
          {doc && doc.modes.length > 1 && (
            <div className="modes" role="radiogroup" aria-label="Chế độ xem">
              {doc.modes.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={doc.view_mode === m}
                  aria-label={MODE_LABEL[m]}
                  title={MODE_LABEL[m]}
                  onClick={() => void setMode(m)}
                >
                  <Icon name={m === 'flow' ? 'flow' : 'page'} />
                  <span>{MODE_LABEL[m]}</span>
                </button>
              ))}
            </div>
          )}
          <div className="tools" ref={setBar} />
          {!wide && canMark && (
            <button type="button" className="ib" aria-label="Bookmark" title="Bookmark (Ctrl + B để đánh dấu chỗ đang xem)" onClick={() => setMarking(true)}>
              <Icon name="mark" />
            </button>
          )}
          {!wide && writeButtons}
          {!wide && statusPicker}
          <button type="button" className="ib" aria-label="Cỡ chữ, sáng tối" title="Cỡ chữ, sáng tối" onClick={onSettings}>
            <Icon name="text" />
          </button>
        </div>
        {old && (
          <div className="old-bar" role="note">
            <p>
              <b>Bạn đang xem Bản cũ</b>
              <span>
                Bị thay lúc {dateTime(old.replaced_at)}. {daysLeft(old.expires_at)}.
              </span>
            </p>
            <button type="button" onClick={() => onVersion(null)}>
              Về bản đang dùng
            </button>
            <button type="button" className="primary" disabled={restoring} onClick={() => void restore()}>
              Dùng lại bản này
            </button>
          </div>
        )}
        {editingIn && (
          <div className={taking?.error ? 'old-bar' : 'old-bar calm'} role="status">
            {taking?.error ? (
              <>
                <p>
                  <b>Không lấy được bản mới.</b>
                  <span>{taking.error} Sách vẫn giữ bản đang dùng.</span>
                </p>
                <button type="button" onClick={() => void dropOfficeEdit()}>
                  Bỏ bản chưa lấy được
                </button>
                <button type="button" className="primary" onClick={() => void editInOffice()}>
                  Mở lại bằng {editingIn}
                </button>
              </>
            ) : (
              <p>
                <b>Đang sửa bằng {editingIn}.</b>
                <span>{taking?.busy ? 'Đang lấy bản vừa lưu về…' : `Lưu trong ${editingIn} thì bản mới tự về đây.`}</span>
              </p>
            )}
          </div>
        )}
        <div className="scroll read" ref={scroller} tabIndex={-1} onScroll={content && content.kind !== 'none' && content.kind !== 'media' ? checkEnd : undefined}>
          {error && <Alert message={error} />}
          {doc?.had_script && content?.kind === 'text' && (
            <p className="script-off" role="note">
              Tài liệu này có script đã bị tắt. Biểu đồ động và nút bấm có thể không hoạt động.
            </p>
          )}
          {doc && content?.kind === 'text' && (
            <TextContent
              place={place}
              doc={doc}
              html={content.html}
              finding={finding}
              highlights={canPaint ? doc.highlights : NO_HIGHLIGHTS}
              target={highlight}
              onTouched={(t) => setTouched(canPaint ? t : null)}
              settings={settings}
              scroller={scroller}
              bar={bar}
              onNotice={setNotice}
              onMoved={(offset) => moved({ char_offset: offset })}
              onSettled={checkEnd}
              onHeadings={setHeadings}
              part={part}
              onHover={setHovered}
              onLink={openLink}
              onKeyDown={(e) => {
                // Phím bấm trong Khung đọc không tới được cửa sổ của app.
                go.current(e);
                onAppKey(e);
              }}
            />
          )}
          {doc && content?.kind === 'pdf' && (
            <PdfView
              key={content.url}
              place={place}
              doc={doc}
              url={content.url}
              zoom={settings.pdf_zoom}
              finding={finding}
              highlights={canPaint ? doc.highlights : NO_HIGHLIGHTS}
              onTouched={(t) => setTouched(canPaint ? t : null)}
              onZoom={(pdf_zoom) =>
                settingsUpdate({ pdf_zoom }).then(onSettingsChanged, (e: ApiError) => setNotice(e.message))
              }
              scroller={scroller}
              bar={bar}
              onMoved={(page_no, ratio) => moved({ page_no, ratio })}
              onSettled={checkEnd}
              onOutline={setHeadings}
              onHover={setHovered}
              onLink={openLink}
              onNotice={setNotice}
              onError={(message) => setContent({ kind: 'none', message })}
            />
          )}
          {doc && content?.kind === 'sheet' && (
            <SheetView
              doc={doc}
              finding={finding}
              scroller={scroller}
              onMoved={(page_no, ratio) => moved({ page_no, ratio })}
              onSettled={(last) => {
                lastPart.current = last;
                checkEnd();
              }}
              onError={(message) => setContent({ kind: 'none', message })}
            />
          )}
          {doc && content?.kind === 'image' && (
            <ImageView
              src={originalUrl(doc.revision_id)}
              size={doc.size_bytes}
              title={doc.title}
              onReady={checkEnd}
              onError={(message) => setContent({ kind: 'none', message })}
            />
          )}
          {doc && content?.kind === 'media' && (
            <MediaView
              place={place}
              kind={content.as}
              src={originalUrl(doc.revision_id)}
              title={doc.title}
              start={doc.position.time_ms ?? 0}
              rate={settings.play_rate}
              onRate={(play_rate) =>
                settingsUpdate({ play_rate }).then(onSettingsChanged, (e: ApiError) => setNotice(e.message))
              }
              onMoved={(time_ms) => session.current?.moved({ time_ms })}
              onEnd={(ended) => session.current?.atEnd(ended)}
              onError={(message) => setContent({ kind: 'none', message })}
            />
          )}
          {content?.kind === 'none' && <Alert message={content.message} />}
          {doc && !old && (content || error) && (
            <nav className="doc-ends" aria-label="Tài liệu trước và sau">
              <button
                type="button"
                disabled={!doc.previous}
                title="Ctrl + ←"
                onClick={() => doc.previous && onOpen(doc.previous.id)}
              >
                <small>Trước</small>
                <span>{doc.previous?.title ?? 'Đầu Sách'}</span>
              </button>
              {doc.next ? (
                <button type="button" title="Ctrl + →" onClick={() => onOpen(doc.next!.id)}>
                  <small>Tiếp</small>
                  <span>{doc.next.title}</span>
                </button>
              ) : (
                <button type="button" title="Ctrl + →" onClick={onBook}>
                  <small>Hết Sách</small>
                  <span>Về Mục lục</span>
                </button>
              )}
            </nav>
          )}
        </div>
        {hovered && <div className="link-at">{hovered}</div>}
        {touched && !marking && ('passages' in touched || chosen) && (
          <HighlightPopup
            area={touched.area}
            highlight={chosen}
            noting={touched.noting ?? false}
            onColor={(c) => void pickColor(c)}
            onNoting={() => void startNote()}
            onNote={saveNote}
            onDelete={(id) => void dropHighlight(id)}
            onClose={() => {
              setTouched(null);
              scroller.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {!marking && toast}
        {children}
        {marking && (
          <Dialog
            title="Bookmark"
            onClose={() => {
              setMarking(false);
              setNoting(null);
            }}
            footer={
              <>
                {markButton}
                <span className="gap" />
                <button type="button" onClick={() => setMarking(false)}>
                  Đóng
                </button>
              </>
            }
          >
            {marks}
            {paints && (
              <>
                <h3 className="dlg-part">Đoạn tô</h3>
                {paints}
              </>
            )}
            {toast}
          </Dialog>
        )}
        {listing && (
          <OldVersions
            documentId={documentId}
            blocked={cannotReplace}
            onOpen={onVersion}
            onReplace={replace}
            onClose={() => setListing(false)}
          />
        )}
      </main>
      {wide && (
        <aside className="info" aria-label="Thông tin Tài liệu">
          {writeButtons}
          {!old && office && missing && <p className="hint">{noOffice(office)}</p>}
          {statusPicker}
          {headings.length > 1 && (
            <section>
              <h3>Trong bài</h3>
              <Toc list={headings} part={part} />
            </section>
          )}
          {canMark && (
            <section>
              <h3>Bookmark</h3>
              {marks}
              {markButton}
            </section>
          )}
          {paints && (
            <section>
              <h3>Đoạn tô</h3>
              {paints}
            </section>
          )}
          {doc && <ImagePages doc={doc} />}
          {doc && (
            <details>
              <summary>Thông tin</summary>
              <dl>
                <dt>Loại</dt>
                <dd>{kindLabel(doc)}</dd>
                <dt>Mục</dt>
                <dd>{doc.section_title}</dd>
                <dt>File</dt>
                <dd>{doc.file_name}</dd>
                <dt>Cỡ</dt>
                <dd>{fileSize(doc.size_bytes)}</dd>
                <dt>Thêm ngày</dt>
                <dd>{new Date(doc.added_at).toLocaleDateString('vi-VN')}</dd>
              </dl>
            </details>
          )}
        </aside>
      )}
    </>
  );
}

/** PDF có Trang chỉ là ảnh: nút đọc chữ để tìm được bên trong, và tiến độ (US-50). */
function ImagePages({ doc }: { doc: OpenedDocument }) {
  const job = useOcrJob();
  const mine = job?.revisionId === doc.revision_id ? job : null;
  // Mở lại Tài liệu thì `image_pages` đã trừ các Trang vừa đọc xong, nên khi có `mine` thì tính theo nó.
  const left = mine && mine.total > 0 ? mine.total - mine.done : doc.image_pages;
  if (left === 0 && !mine) return null;
  return (
    <section aria-label="Chữ trong ảnh">
      <h3>Chữ trong ảnh</h3>
      {mine?.running ? (
        <>
          <p className="hint" role="status">
            {mine.total ? `Đang đọc chữ: ${mine.done}/${mine.total} Trang. Bạn cứ đọc tiếp.` : 'Đang mở PDF…'}
          </p>
          <progress max={mine.total || 1} value={mine.done} aria-label="Tiến độ đọc chữ" />
          <button type="button" className="mark-add" onClick={stopOcr}>
            Dừng
          </button>
        </>
      ) : left === 0 ? (
        <p className="hint">Đã đọc xong chữ trong ảnh. Tìm bằng Ctrl + K, gõ có dấu hay không dấu đều được.</p>
      ) : (
        <>
          <p className="hint">
            {mine?.note ?? `${left} Trang chỉ có ảnh nên chưa tìm được bên trong. App đọc chữ ngay trên máy; chữ đọc được không có dấu và có thể sót vài từ.`}
          </p>
          <button type="button" className="mark-add" disabled={job?.running} title={job?.running ? `Đang đọc chữ của ${job.title}` : undefined} onClick={() => void startOcr(doc)}>
            <Icon name="search" />
            {mine ? `Đọc tiếp ${left} Trang` : 'Đọc chữ trong ảnh'}
          </button>
        </>
      )}
    </section>
  );
}

const noOffice = (app: string) => `Máy này không có ${app} nên chưa sửa được loại file này.`;

const MODE_LABEL: Record<ViewMode, string> = { flow: 'Dễ đọc', layout: 'Đúng bố cục' };

/** Tài liệu mở ra ở chỗ vừa tìm: đúng chế độ xem, đúng vị trí. */
function atFound(d: OpenedDocument, at: FoundAt): OpenedDocument {
  const mode: ViewMode = d.kind !== 'sheet' && at.page_no !== null ? 'layout' : 'flow';
  const rows = d.sheets[(at.page_no ?? 1) - 1]?.rows ?? 0;
  // Dòng đầu của sheet luôn nằm trên cùng, và để thêm vài dòng phía trước cho dễ hiểu.
  const ratio = at.row !== null && rows ? Math.max(0, at.row - 4) / rows : 0;
  const position = at.page_no !== null ? { ...d.position, page_no: at.page_no, ratio } : { ...d.position, char_offset: at.char_offset };
  return { ...d, position, view_mode: d.modes.includes(mode) ? mode : d.view_mode };
}

/** Tài liệu mở ra ở Đoạn tô `h`: đúng chế độ xem, đúng vị trí. */
function atHighlight(d: OpenedDocument, h: Highlight): OpenedDocument {
  const mode: ViewMode = h.position.page_no != null ? 'layout' : 'flow';
  // Để thêm vài dòng phía trên cho dễ hiểu.
  const position = h.position.page_no != null ? { ...h.position, ratio: Math.max(0, (h.position.ratio ?? 0) - 0.1) } : h.position;
  return { ...d, position, view_mode: d.modes.includes(mode) ? mode : d.view_mode };
}

const LOST_HIGHLIGHT = 'Đoạn tô này không còn đúng vị trí, nên mở ở đầu Tài liệu.';
const NO_HIGHLIGHTS: Highlight[] = [];

/** Bỏ bôi đen, cả trong Khung đọc. */
function unselect(box: HTMLElement | null) {
  getSelection()?.removeAllRanges();
  box?.querySelector('iframe')?.contentDocument?.getSelection()?.removeAllRanges();
}

async function loadContent(d: OpenedDocument): Promise<Content> {
  if (d.view_mode === 'layout') return { kind: 'pdf', url: layoutUrl(d.revision_id) };
  if (['md', 'txt', 'html', 'word', 'epub'].includes(d.kind)) return { kind: 'text', html: await viewHtml(d.revision_id) };
  if (d.kind === 'pdf') return { kind: 'pdf', url: originalUrl(d.revision_id) };
  if (d.kind === 'sheet') return { kind: 'sheet' };
  if (d.kind === 'image' || d.kind === 'diagram') return { kind: 'image' };
  if (d.kind === 'audio' || d.kind === 'video') return { kind: 'media', as: d.kind };
  return { kind: 'none', message: `Bản này chưa đọc được ${kindLabel({ kind: d.kind, page_count: null })}.` };
}

type TextProps = {
  place: Ref<Place>;
  highlights: Highlight[];
  /** Mở ra ở Đoạn tô này. */
  target?: number;
  onTouched: (t: Touched) => void;
  finding: Finding | null;
  doc: OpenedDocument;
  html: string;
  settings: Settings;
  scroller: { readonly current: HTMLDivElement | null };
  /** Chỗ trên thanh trên cùng để đặt nút Bút. */
  bar: HTMLElement | null;
  onNotice: (message: string) => void;
  /** Người dùng cuộn tới ký tự này. */
  onMoved: (offset: number) => void;
  /** Đã đặt đúng chỗ sau khi nạp hay sau khi đổi cỡ. */
  onSettled: () => void;
  onHeadings: (h: Heading[]) => void;
  /** Nơi ghi đang đọc tới phần thứ mấy trong `onHeadings`. */
  part: ReadingPart;
  onHover: (href: string | null) => void;
  onLink: (href: string) => void;
  onKeyDown: (e: KeyboardEvent) => void;
};

/** Chừng một dòng chữ, tính bằng px. */
const LINE = 20;
/** Từ khóa vừa tìm nằm cách mép trên bấy nhiêu px, để còn thấy vài dòng phía trước. */
const FOUND_TOP = 120;
/** Đầu đề cách mép trên không quá bấy nhiêu px thì tính là đang đọc phần đó. */
const HERE_TOP = 96;

/** Tài liệu chữ (.md, .txt, .html, .docx, .epub): Khung đọc, và giữ đúng đoạn đang đọc khi chữ đổi cỡ hay cửa sổ đổi bề rộng. */
function TextContent(p: TextProps) {
  const { scroller, onMoved, onSettled, onHeadings, part } = p;
  const frame = useRef<HTMLIFrameElement | null>(null);
  const positions = useRef<{ doc: Document; map: TextPositions } | null>(null);
  /** Ký tự đang ở đầu màn hình. */
  const offset = useRef(p.doc.position.char_offset ?? 0);
  /** `scrollTop` app vừa tự đặt: event cuộn đi kèm không phải của người dùng. */
  const placed = useRef<number | null>(null);
  /** Từ khóa vừa tìm, giữ ở gần đầu màn hình tới khi cuộn đi. */
  const sought = useRef<Range | null>(null);
  /** Vừa nhảy tới Bookmark này và chưa cuộn đi. */
  const jumped = useRef<number | null>(null);
  /** Đầu đề nào ở đâu trong bài, theo thứ tự trên màn hình. `i` là chỗ của nó trong mục lục. */
  const heads = useRef<{ el: Element; i: number }[]>([]);

  const latest = useRef(p);
  latest.current = p;
  /** Chữ và Đoạn tô của Tài liệu đang hiện. `index` chỉ dựng khi cần tới. */
  const painting = useRef<{ paint: HighlightPaint; index: TextIndex | null } | null>(null);
  const indexOf = () => (painting.current!.index ??= new TextIndex(positions.current!.doc.body));
  const repaint = () => {
    const [now, map] = [painting.current, positions.current?.map];
    if (!now || !map) return;
    now.paint.clear();
    for (const h of latest.current.highlights) {
      const range = h.is_lost || h.position.char_offset == null ? null : locateIn(indexOf(), map, h);
      if (range) now.paint.add(h.id, range, h.color, h.note !== '');
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(repaint, [p.highlights]);

  // Bút trên chữ (US-53). Đọc thử Bản cũ thì không vẽ được, và không hiện nét.
  const canInk = !p.doc.old_version;
  const paper = useRef<SVGSVGElement>(null);
  const ink = useRef<Ink | null>(null);
  const textInk = useRef<TextInk | null>(null);
  const own = p.doc.kind === 'html';
  const pictures = usePictures({ target: textInk, scroller, enabled: canInk, drops: true, onStart: () => setTool(null), onNotice: p.onNotice });
  const { tool, setTool, setCanUndo, button, bar: penBar, onKey } = usePen({ ink, title: 'Bút và Dán ảnh: vẽ thẳng lên chữ. File gốc không đổi', themed: !own, extra: pictures.button });
  useEffect(() => {
    if (!paper.current) return;
    let alive = true;
    const changed = () => {
      if (!alive || !ink.current) return;
      textInk.current?.paint();
      setCanUndo(ink.current.canUndo);
    };
    ink.current = new Ink(p.doc.id, p.doc.revision_id, changed, (message) => alive && latest.current.onNotice(message));
    // Nét nằm dưới dòng chữ cuối: tờ giấy dài ra cho đủ chỗ.
    const sheet = paper.current.parentElement!;
    textInk.current = new TextInk(paper.current, ink.current, (bottom) => (sheet.style.minHeight = bottom ? `max(60%, ${Math.ceil(bottom)}px)` : ''));
    return () => {
      alive = false;
      textInk.current?.destroy();
      ink.current = textInk.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.doc.id, p.doc.revision_id]);
  useEffect(() => {
    textInk.current?.setTool(tool);
    if (!tool) return;
    positions.current?.doc.getSelection()?.removeAllRanges();
    latest.current.onTouched(null);
    latest.current.onHover(null);
  }, [tool]);
  const holding = tool !== null;
  useEffect(() => {
    const lost = holding ? (textInk.current?.lost ?? 0) : 0;
    if (lost) latest.current.onNotice(`Có ${lost} nét không hiện vì chữ ở chỗ đó đã đổi. Dùng lại Bản cũ thì thấy lại.`);
  }, [holding]);
  const selection = (): Range | null => {
    const s = positions.current?.doc.getSelection();
    return s && !s.isCollapsed && s.rangeCount ? s.getRangeAt(0) : null;
  };
  const selected = (): Passage[] => {
    const range = selection();
    const passage = range && passageIn(positions.current!.doc.body, indexOf(), range);
    return passage ? [passage] : [];
  };
  /** Nghe bôi đen và bấm trong Khung đọc. */
  const listen = (inner: Document) => {
    let from = { x: 0, y: 0 };
    inner.addEventListener('pointerdown', (e) => (from = { x: e.clientX, y: e.clientY }));
    inner.addEventListener('pointerup', (e) => {
      if (e.button !== 0 || (e.target as Element | null)?.closest?.('a[href]')) return;
      const moved = Math.hypot(e.clientX - from.x, e.clientY - from.y) > 4;
      // Trình duyệt đặt lại chỗ bôi đen sau event này.
      setTimeout(() => {
        const passages = selected();
        if (passages.length) return latest.current.onTouched({ passages, area: areaOf(selection()!) });
        const paint = painting.current?.paint;
        const id = moved ? null : (paint?.at(e.clientX, e.clientY) ?? null);
        latest.current.onTouched(id === null ? null : { id, area: areaOf(paint!.get(id)!) });
      });
    });
  };

  /** Đầu Khung đọc cách mép trên vùng cuộn bao nhiêu, âm khi đã cuộn qua. */
  const frameTop = () =>
    frame.current!.getBoundingClientRect().top - scroller.current!.getBoundingClientRect().top;

  const spy = () => {
    const y = HERE_TOP - frameTop();
    part.set(heads.current[lastIndex(heads.current, (h) => h.el.getBoundingClientRect().top <= y)]?.i ?? -1);
  };

  const settle = () => {
    const box = scroller.current;
    const map = positions.current?.map;
    if (!box || !map || !frame.current) return;
    if (sought.current) box.scrollTop += frameTop() + sought.current.getBoundingClientRect().top - FOUND_TOP;
    else box.scrollTop = offset.current > 0 ? box.scrollTop + frameTop() + map.topOf(offset.current) : 0;
    placed.current = box.scrollTop;
  };

  const layout = (el: HTMLIFrameElement) => {
    const inner = el.contentDocument!;
    frame.current = el;
    if (positions.current?.doc !== inner) {
      const map = new TextPositions(inner);
      positions.current = { doc: inner, map };
      if (p.finding) {
        const target = p.finding.seek ? map.blockAt(offset.current) : null;
        const { ranges, focus } = findRanges(inner.body, p.finding.query, BLOCKS, target);
        new FindMarks(inner.defaultView!).add(ranges);
        sought.current = focus;
      }
      painting.current = { paint: new HighlightPaint(inner.defaultView!), index: null };
      repaint();
      listen(inner);
      if (canInk) pictures.listen(inner);
      if (p.target !== undefined) sought.current = painting.current.paint.get(p.target) ?? sought.current;
      const chapters = JSON.parse(inner.body.dataset.toc ?? '[]') as { text: string; level: number; href: string }[];
      const titles = [...inner.querySelectorAll<HTMLElement>('h1, h2, h3')];
      heads.current = (chapters.length > 0 ? chapters.map(({ href }) => anchor(inner, href.replace(/^#/, ''))) : titles).flatMap((el, i) => (el ? [{ el, i }] : []));
      onHeadings(
        chapters.length > 0
          ? chapters.map(({ text, level, href }) => ({ text, level, go: () => link(href) }))
          : titles.map((h) => ({
              text: h.textContent?.trim() ?? '',
              level: Number(h.tagName[1]),
              go: () => scroller.current && scrollToElement(scroller.current, h),
            })),
      );
    }
    textInk.current?.layout(new FrameSheet({ doc: inner, map: positions.current!.map, index: indexOf, base: viewBase(p.doc.revision_id) }), p.settings.font_size);
    settle();
    spy();
    el.style.visibility = 'visible';
    el.style.opacity = '1';
    onSettled();
  };

  useEffect(() => {
    const box = scroller.current!;
    const onScroll = () => {
      if (!positions.current || !frame.current) return;
      spy();
      if (placed.current !== null && Math.abs(box.scrollTop - placed.current) < 2) return;
      placed.current = null;
      jumped.current = null;
      sought.current = null;
      offset.current = positions.current.map.offsetAt(-frameTop());
      onMoved(offset.current);
    };
    box.addEventListener('scroll', onScroll);
    return () => box.removeEventListener('scroll', onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(p.place, () => ({
    selected: () => (positions.current ? selected() : []),
    here: () => {
      const map = positions.current?.map;
      if (!map || !frame.current) return null;
      if (jumped.current !== null) return { char_offset: jumped.current };
      // Dòng trên cùng thường chỉ hiện một phần, và bấm mục lục thì đầu đề nằm dưới mép trên một chút.
      return { char_offset: scroller.current!.scrollTop > 0 ? map.offsetAt(-frameTop() + LINE) : 0 };
    },
    go: ({ char_offset }) => {
      sought.current = null;
      jumped.current = offset.current = char_offset ?? 0;
      settle();
      onMoved(offset.current);
      return true;
    },
  }));

  const link = (href: string) => {
    if (!href.startsWith('#')) return p.onLink(href);
    const inner = frame.current?.contentDocument;
    const target = inner && anchor(inner, href.slice(1));
    if (target && scroller.current) scrollToElement(scroller.current, target);
  };

  return (
    <>
      {canInk &&
        p.bar &&
        createPortal(button, p.bar)}
      {penBar}
      <div className={own ? 'paper own' : 'paper'}>
        <ReadingFrame
          html={p.html}
          base={viewBase(p.doc.revision_id)}
          own={own}
          title={p.doc.title}
          theme={p.settings.theme}
          fontSize={p.settings.font_size}
          onLayout={layout}
          onLink={link}
          onHover={p.onHover}
          onKeyDown={(e) => {
            onKey(e);
            if (!e.defaultPrevented) p.onKeyDown(e);
          }}
        />
        {canInk && <svg ref={paper} className="text-ink ink" aria-hidden="true" />}
      </div>
    </>
  );
}

/** Chỗ mà link `#ten` trỏ tới. `#` trống là đầu Tài liệu. */
function anchor(doc: Document, raw: string): Element | null {
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch {
    // Dấu % lẻ: dùng nguyên văn.
  }
  if (!id) return doc.body;
  return doc.getElementById(id) ?? [...doc.querySelectorAll('a[name]')].find((a) => a.getAttribute('name') === id) ?? null;
}

/** Cuộn để `el` (nằm trong Khung đọc) lên đầu màn hình. */
function scrollToElement(box: HTMLElement, el: Element) {
  const frame = el.ownerDocument.defaultView?.frameElement;
  if (!frame) return;
  const top = frame.getBoundingClientRect().top + el.getBoundingClientRect().top - box.getBoundingClientRect().top;
  box.scrollTop += top - 12;
}

/** Đủ rộng để hiện cột phải, theo docs/giao-dien.md. */
function useWide(): boolean {
  const [query] = useState(() => window.matchMedia('(min-width: 1180px)'));
  const [wide, setWide] = useState(query.matches);
  useEffect(() => {
    const on = () => setWide(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, [query]);
  return wide;
}
