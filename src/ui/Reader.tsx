import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { layoutUrl, originalUrl, viewBase, viewHtml } from './bookdoc';
import { kindLabel } from './BookPage';
import {
  documentOpen,
  editDiscard,
  linkOpen,
  officeEditBegin,
  officeStatus,
  readingSetView,
  settingsUpdate,
  trashRestore,
  type OfficeApp,
  type OpenedDocument,
  type Position,
  type ReadStatus,
  type Settings,
  type ViewMode,
} from './commands';
import { Icon, STATUS_LABEL, StatusIcon } from './icons';
import { ImageView } from './ImageView';
import { MediaView } from './MediaView';
import { OFFICE_NAME, type Taking } from './officeEdits';
import { dateTime, daysLeft, OldVersions } from './OldVersions';
import { PdfView } from './PdfView';
import { ReadingFrame } from './ReadingFrame';
import { SheetView } from './SheetView';
import { ReadingSession } from './read/session';
import { TextPositions } from './read/textPositions';
import { fileSize } from './text';

type Props = {
  documentId: number;
  /** Đọc thử Bản cũ này thay vì bản đang dùng (US-41). */
  revisionId?: number;
  /** Câu báo hiện ngay lúc mở, ví dụ sau khi dùng lại Bản cũ. */
  startNotice?: string;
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

type Heading = { text: string; level: number; go: () => void };
type Content = { kind: 'text'; html: string } | { kind: 'pdf'; url: string } | { kind: 'sheet' } | { kind: 'image' } | { kind: 'media'; as: 'audio' | 'video' } | { kind: 'none'; message: string };

/** Màn hình Đọc: cột giữa và cột phải (US-14, US-16, US-17, US-18, US-19, US-20, US-23, US-42, US-43, US-44, US-45). Mỗi Tài liệu dựng lại từ đầu. */
export function Reader(props: Props) {
  const { documentId, revisionId, startNotice, settings, crumb, onOpen, onBook, onEdit, onNote, onReplace, importing, taking, onOfficeDropped, officeClosed, onVersion, onSettings, onSettingsChanged, onChanged, flush, children } = props;
  const [doc, setDoc] = useState<OpenedDocument | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [status, setStatus] = useState<ReadStatus>('unread');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(startNotice ?? null);
  const [listing, setListing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  /** Máy có app Office nào. `null` là chưa biết. */
  const [offices, setOffices] = useState<Record<OfficeApp, boolean> | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [headings, setHeadings] = useState<Heading[]>([]);
  const session = useRef<ReadingSession | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const wide = useWide();
  const changed = useRef(onChanged);
  changed.current = onChanged;

  useEffect(() => {
    let alive = true;
    const fail = (e: ApiError) => alive && setError(e.message);
    documentOpen(documentId, revisionId ?? null).then(async (d) => {
      if (!alive) return;
      setDoc(d);
      setStatus(d.status);
      changed.current();
      if (d.damaged) {
        setContent({ kind: 'none', message: 'File gốc của Tài liệu này không còn hoặc đã hỏng. Hãy lấy lại từ backup.' });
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
  async function setMode(view_mode: ViewMode) {
    if (!doc || view_mode === doc.view_mode) return;
    // Word nhớ riêng chỗ của từng chế độ; với bảng tính thì `position` lúc mở chỉ đúng cho chế độ lúc mở.
    const position = places.current[view_mode] ?? (doc.kind === 'word' ? doc.position : {});
    const next = { ...doc, view_mode, position };
    try {
      await session.current?.flush();
      if (!doc.old_version) await readingSetView(doc.id, view_mode);
      const shown = await loadContent(next);
      session.current?.atEnd(false);
      lastPart.current = true;
      setHeadings([]);
      setHovered(null);
      setDoc(next);
      setContent(shown);
      if (places.current[view_mode]) session.current?.moved(position);
    } catch (e) {
      setNotice((e as ApiError).message);
    }
  }

  const go = useRef<(e: KeyboardEvent) => void>(() => {});
  go.current = (e) => {
    if (!e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    // Đang gõ chữ hay đang mở hộp thoại thì phím này là của chỗ đó.
    if (document.querySelector('[role="dialog"]') || (e.target as Element | null)?.closest?.('input, textarea')) return;
    e.preventDefault();
    if (!doc || doc.old_version) return;
    if (e.key === 'ArrowLeft') doc.previous && onOpen(doc.previous.id);
    else if (doc.next) onOpen(doc.next.id);
    else onBook();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => go.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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

  /** Dùng lại Bản cũ đang đọc thử. */
  async function restore() {
    if (!doc?.old_version) return;
    setRestoring(true);
    try {
      const { lost_bookmarks } = await trashRestore(doc.old_version.trash_id);
      const lost = lost_bookmarks ? ` ${lost_bookmarks} Bookmark không còn đúng vị trí.` : '';
      onVersion(null, `Đã dùng lại bản này. Bản vừa rồi nằm trong Bản cũ.${lost}`);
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
  const replace = () => {
    setListing(false);
    if (doc) void onReplace(doc.title).catch((e: ApiError) => setNotice(e.message));
  };

  const cannotReplace = editingIn
    ? `Tài liệu đang được sửa bằng ${editingIn}. Hãy đóng file trong ${editingIn} trước.`
    : importing
      ? 'Đang thêm file. Hãy chờ xong rồi Thay file.'
      : null;

  const writeButtons = doc && !old && (
    <div className="write-acts">
      {!doc.damaged && (doc.kind === 'md' || doc.kind === 'txt') && (
        <button type="button" title="Sửa Tài liệu này" onClick={() => void write(onEdit)}>
          <Icon name="pen" />
          <span>Sửa</span>
        </button>
      )}
      {!doc.damaged && office && (
        <button
          type="button"
          disabled={missing}
          title={missing ? noOffice(office) : `Mở bằng ${office}. Lưu trong ${office} thì bản mới tự về đây.`}
          onClick={() => void editInOffice()}
        >
          <Icon name="pen" />
          <span>Sửa bằng {office}</span>
        </button>
      )}
      <button type="button" className="note-new" title="Viết một bài mới, đặt ngay sau Tài liệu này" onClick={() => void write(onNote)}>
        <Icon name="plus" />
        <span>Viết mới</span>
      </button>
      <button type="button" title="Xem và lấy lại Bản cũ của Tài liệu này" onClick={() => setListing(true)}>
        <Icon name="undo" />
        <span>Bản cũ</span>
      </button>
      {wide && (
        <button
          type="button"
          disabled={cannotReplace !== null}
          title={cannotReplace ?? 'Chọn một file để thay cho file đang dùng'}
          onClick={replace}
        >
          <Icon name="swap" />
          <span>Thay file…</span>
        </button>
      )}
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
              doc={doc}
              html={content.html}
              settings={settings}
              scroller={scroller}
              onMoved={(offset) => moved({ char_offset: offset })}
              onSettled={checkEnd}
              onHeadings={setHeadings}
              onHover={setHovered}
              onLink={openLink}
              onKeyDown={(e) => go.current(e)}
            />
          )}
          {doc && content?.kind === 'pdf' && (
            <PdfView
              key={content.url}
              doc={doc}
              url={content.url}
              zoom={settings.pdf_zoom}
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
              onError={(message) => setContent({ kind: 'none', message })}
            />
          )}
          {doc && content?.kind === 'sheet' && (
            <SheetView
              doc={doc}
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
        {notice && (
          <div className="toast" role="alert">
            <span>{notice}</span>
            <button type="button" className="ib" aria-label="Đóng câu báo" onClick={() => setNotice(null)}>
              <Icon name="x" />
            </button>
          </div>
        )}
        {children}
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
          {headings.length > 1 && (
            <section>
              <h3>Trong bài</h3>
              <ul className="toc">
                {headings.map((h, i) => (
                  <li key={i} style={{ paddingLeft: (h.level - 1) * 12 }}>
                    <button type="button" onClick={h.go}>
                      {h.text}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {statusPicker && (
            <section>
              <h3>Trạng thái đọc</h3>
              {statusPicker}
            </section>
          )}
          {doc && (
            <section>
              <h3>Thông tin</h3>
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
            </section>
          )}
        </aside>
      )}
    </>
  );
}

const noOffice = (app: string) => `Máy này không có ${app} nên chưa sửa được loại file này.`;

const MODE_LABEL: Record<ViewMode, string> = { flow: 'Dễ đọc', layout: 'Đúng bố cục' };

async function loadContent(d: OpenedDocument): Promise<Content> {
  if (d.view_mode === 'layout') return { kind: 'pdf', url: layoutUrl(d.revision_id) };
  if (['md', 'txt', 'html', 'word', 'epub'].includes(d.kind)) return { kind: 'text', html: await viewHtml(d.revision_id) };
  if (d.kind === 'pdf') return { kind: 'pdf', url: originalUrl(d.revision_id) };
  if (d.kind === 'sheet') return { kind: 'sheet' };
  if (d.kind === 'image') return { kind: 'image' };
  if (d.kind === 'audio' || d.kind === 'video') return { kind: 'media', as: d.kind };
  return { kind: 'none', message: `Bản này chưa đọc được ${kindLabel({ kind: d.kind, page_count: null })}.` };
}

type TextProps = {
  doc: OpenedDocument;
  html: string;
  settings: Settings;
  scroller: { readonly current: HTMLDivElement | null };
  /** Người dùng cuộn tới ký tự này. */
  onMoved: (offset: number) => void;
  /** Đã đặt đúng chỗ sau khi nạp hay sau khi đổi cỡ. */
  onSettled: () => void;
  onHeadings: (h: Heading[]) => void;
  onHover: (href: string | null) => void;
  onLink: (href: string) => void;
  onKeyDown: (e: KeyboardEvent) => void;
};

/** Tài liệu chữ (.md, .txt, .html, .docx, .epub): Khung đọc, và giữ đúng đoạn đang đọc khi chữ đổi cỡ hay cửa sổ đổi bề rộng. */
function TextContent(p: TextProps) {
  const { scroller, onMoved, onSettled, onHeadings } = p;
  const frame = useRef<HTMLIFrameElement | null>(null);
  const positions = useRef<{ doc: Document; map: TextPositions } | null>(null);
  /** Ký tự đang ở đầu màn hình. */
  const offset = useRef(p.doc.position.char_offset ?? 0);
  /** `scrollTop` app vừa tự đặt: event cuộn đi kèm không phải của người dùng. */
  const placed = useRef<number | null>(null);

  /** Đầu Khung đọc cách mép trên vùng cuộn bao nhiêu, âm khi đã cuộn qua. */
  const frameTop = () =>
    frame.current!.getBoundingClientRect().top - scroller.current!.getBoundingClientRect().top;

  const place = () => {
    const box = scroller.current;
    const map = positions.current?.map;
    if (!box || !map || !frame.current) return;
    box.scrollTop = offset.current > 0 ? box.scrollTop + frameTop() + map.topOf(offset.current) : 0;
    placed.current = box.scrollTop;
  };

  const layout = (el: HTMLIFrameElement) => {
    const inner = el.contentDocument!;
    frame.current = el;
    if (positions.current?.doc !== inner) {
      positions.current = { doc: inner, map: new TextPositions(inner) };
      const chapters = JSON.parse(inner.body.dataset.toc ?? '[]') as { text: string; level: number; href: string }[];
      onHeadings(
        chapters.length > 0
          ? chapters.map(({ text, level, href }) => ({ text, level, go: () => link(href) }))
          : [...inner.querySelectorAll<HTMLElement>('h1, h2, h3')].map((h) => ({
              text: h.textContent?.trim() ?? '',
              level: Number(h.tagName[1]),
              go: () => scroller.current && scrollToElement(scroller.current, h),
            })),
      );
    }
    place();
    el.style.visibility = 'visible';
    onSettled();
  };

  useEffect(() => {
    const box = scroller.current!;
    const onScroll = () => {
      if (!positions.current || !frame.current) return;
      if (placed.current !== null && Math.abs(box.scrollTop - placed.current) < 2) return;
      placed.current = null;
      offset.current = positions.current.map.offsetAt(-frameTop());
      onMoved(offset.current);
    };
    box.addEventListener('scroll', onScroll);
    return () => box.removeEventListener('scroll', onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const link = (href: string) => {
    if (!href.startsWith('#')) return p.onLink(href);
    const inner = frame.current?.contentDocument;
    const target = inner && anchor(inner, href.slice(1));
    if (target && scroller.current) scrollToElement(scroller.current, target);
  };

  return (
    <div className={p.doc.kind === 'html' ? 'paper own' : 'paper'}>
      <ReadingFrame
        html={p.html}
        base={viewBase(p.doc.revision_id)}
        own={p.doc.kind === 'html'}
        title={p.doc.title}
        theme={p.settings.theme}
        fontSize={p.settings.font_size}
        onLayout={layout}
        onLink={link}
        onHover={p.onHover}
        onKeyDown={p.onKeyDown}
      />
    </div>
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
