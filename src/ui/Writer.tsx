import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { DraftSession } from '../edit/draft';
import { PlainPad, RichPad, type Command, type Pad, type PadState } from '../edit/pad';
import { fromSvg } from '../edit/sketch';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { draftImageUrl } from './bookdoc';
import { editAddImage, editAddImageFile, type EditSession, type Finished, type Stroke } from './commands';
import { ConfirmDialog, Dialog } from './Dialog';
import { Icon, type IconName } from './icons';
import { Sketch } from './Sketch';
import { MAX_TITLE } from './text';
import { onFileDrop } from './windowEvents';

type Props = {
  session: EditSession;
  /** Cỡ chữ của phần đọc (US-22). */
  fontSize: number;
  /** Tên Sách, để biết đang viết ở đâu. */
  crumb: ReactNode;
  /** Đã Xong. `document` là `null` khi chưa gõ gì nên không có Bài viết. */
  onFinished: (done: Finished) => void;
  onDiscarded: () => void;
  /**
   * Gọi trước khi rời màn hình này: coi như bấm Xong. Trả về `false` là chưa rời được, vì không ghi được.
   * `closing` là đang đóng app: chỉ cần bản nháp đã ghi là đóng được, lần mở sau viết tiếp.
   */
  leave: MutableRefObject<(closing: boolean) => Promise<boolean>>;
  children?: ReactNode;
};

const NO_STATE: PadState = { active: {}, inTable: false, link: null, canUndo: false, canRedo: false };

/** Màn hình Viết: một tờ giấy ở giữa, thanh công cụ dính trên đầu (US-37, US-38, US-39). */
export default function Writer({ session, fontSize, crumb, onFinished, onDiscarded, leave, children }: Props) {
  const [status, setStatus] = useState(session.saved_at ? savedAt(session.saved_at) : '');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [state, setState] = useState(NO_STATE);
  const [rich, setRich] = useState(session.kind === 'md');
  const [asking, setAsking] = useState<null | 'discard' | 'link'>(null);
  const [busy, setBusy] = useState(false);
  /** Hình đang vẽ tay. `pos` là chỗ của hình cũ trong bài, `null` là hình mới. */
  const [sketch, setSketch] = useState<{ strokes: Stroke[]; pos: number | null } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pad = useRef<Pad | null>(null);
  const draft = useRef<DraftSession | null>(null);
  /** Có khi hộp Vẽ tay đang mở. */
  const drawing = useRef<(() => string | null) | null>(null);

  /** Chèn lần lượt từng ảnh. Ảnh nào lỗi thì báo và bỏ qua. */
  async function addImages(items: (File | string)[], at?: { x: number; y: number }) {
    setNotice(null);
    for (const item of items) {
      try {
        const src = typeof item === 'string' ? await editAddImageFile(session.session_id, item) : await editAddImage(session.session_id, item);
        if (pad.current instanceof RichPad) pad.current.insertImage(src, at);
      } catch (e) {
        const name = typeof item === 'string' ? item.split(/[\\/]/).pop() : item.name;
        setNotice(`Không chèn được ${name}. ${(e as ApiError).message}`);
      }
    }
  }
  /** Bấm đúp vào hình vẽ tay thì vẽ tiếp. Ảnh khác thì thôi. */
  async function openSketch(src: string, pos: number) {
    if (!/\.svg$/i.test(src)) return;
    const text = await fetch(draftImageUrl(session.session_id, src)).then((r) => (r.ok ? r.text() : ''), () => '');
    const strokes = fromSvg(text);
    if (strokes) setSketch({ strokes, pos });
  }
  async function putSketch(svg: string) {
    if (!sketch) return;
    const src = await editAddImage(session.session_id, new File([svg], 've-tay.svg', { type: 'image/svg+xml' }));
    setSketch(null);
    if (!(pad.current instanceof RichPad)) return;
    if (sketch.pos === null) pad.current.insertImage(src, undefined, 'Hình vẽ tay');
    else pad.current.replaceImage(sketch.pos, src);
  }
  const put = useRef(putSketch);
  put.current = putSketch;
  const add = useRef(addImages);
  add.current = addImages;

  useEffect(() => {
    const hooks = {
      onChange: () => draft.current?.changed(),
      onState: setState,
      imageUrl: (src: string) => draftImageUrl(session.session_id, src),
      onImages: (files: File[]) => void add.current(files),
      onOpenImage: (src: string, pos: number) => void openSketch(src, pos),
    };
    // Bài mới thì con trỏ ở ô tên; sửa thì mở đúng chỗ đang đọc.
    const offset = session.is_new && !session.changed ? null : (session.char_offset ?? 0);
    const args = [box.current!, scroller.current!, session.body, session.changed, offset, hooks] as const;
    const made = session.kind === 'md' ? RichPad.open(...args) : null;
    setRich(made !== null);
    pad.current = made ?? new PlainPad(...args);
    if (offset === null) title.current?.focus();

    const d = new DraftSession(
      session.session_id,
      session.draft_save_seconds,
      () => ({ title: title.current?.value ?? '', ...pad.current!.content() }),
      {
        onSaving: () => setStatus('Đang lưu…'),
        onSaved: (at) => {
          setStatus(savedAt(at));
          setError(null);
        },
        onError: (reason) => {
          setStatus('');
          setError(`Chưa lưu được. ${reason}`);
        },
      },
    );
    draft.current = d;
    leave.current = async (closing) => {
      // Đang vẽ dở thì đưa hình vào bài trước. Không được thì ở lại, trừ khi đang đóng app.
      const svg = drawing.current?.();
      if (svg) {
        try {
          await put.current(svg);
        } catch (e) {
          setNotice(`Không chèn được hình. ${(e as ApiError).message}`);
          if (!closing) return false;
        }
      }
      // Sắp đóng app: cất bản nháp trước, để có tắt ngang lúc đang Xong cũng không mất chữ.
      const kept = closing && (await d.save());
      try {
        await d.finish();
        return true;
      } catch {
        return kept;
      }
    };
    return () => {
      leave.current = () => Promise.resolve(true);
      d.close();
      pad.current?.destroy();
      pad.current = null;
    };
    // Mỗi lần sửa dựng lại từ đầu, xem `key` ở Library.
  }, []);

  useEffect(() => {
    if (!rich) return;
    return onFileDrop((e) => {
      if (e.type === 'drop' && !drawing.current) void add.current(e.paths, { x: e.x, y: e.y });
    });
  }, [rich]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void draft.current?.save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function finish() {
    setBusy(true);
    try {
      onFinished(await draft.current!.finish());
    } catch {
      setBusy(false); // DraftSession đã báo lý do.
    }
  }

  async function discard() {
    setBusy(true);
    try {
      await draft.current!.discard();
      onDiscarded();
    } catch (e) {
      setAsking(null);
      setBusy(false);
      setError((e as ApiError).message);
    }
  }

  function askDiscard() {
    const changed = pad.current!.content().body !== null || title.current!.value !== session.title || session.changed;
    if (changed) setAsking('discard');
    else void discard();
  }

  const run = (command: Command) => pad.current instanceof RichPad && pad.current.run(command);

  return (
    <main className="center lib write">
      <div className="top">
        <nav className="crumb" aria-label="Đang ở">
          {crumb}
        </nav>
        <span className="gap" />
        <span className="saved" role="status">
          {status}
        </span>
        <button type="button" disabled={busy} onClick={askDiscard}>
          Bỏ thay đổi
        </button>
        <button type="button" className="primary" disabled={busy} onClick={() => void finish()}>
          Xong
        </button>
      </div>
      <div className="scroll" ref={scroller}>
        {error && (
          <div className="not-saved">
            <Alert message={error} />
          </div>
        )}
        <div className="sheet-paper">
          {rich ? (
            <Toolbar state={state} onRun={run} onLink={() => setAsking('link')} onImage={() => picker.current?.click()} onSketch={() => setSketch({ strokes: [], pos: null })} />
          ) : (
            <p className="w-tools plain">
              {session.kind === 'txt'
                ? 'File .txt chỉ có chữ thường, không có định dạng.'
                : 'Bài này có chỗ khung soạn chưa hiểu, nên mở dạng chữ Markdown để không mất gì.'}
            </p>
          )}
          <div className="w-in" style={{ fontSize }}>
            <textarea
              ref={title}
              className="w-title"
              aria-label="Tên bài"
              placeholder="Tên bài"
              rows={1}
              maxLength={MAX_TITLE}
              defaultValue={session.title}
              onChange={() => draft.current?.changed()}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                pad.current?.focus();
              }}
            />
            <div ref={box} />
          </div>
        </div>
        <input
          ref={picker}
          type="file"
          accept=".png,.jpg,.jpeg,.webp,.gif,.svg"
          multiple
          hidden
          aria-label="Chọn ảnh"
          onChange={(e) => {
            void addImages([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>
      {notice && (
        <div className="toast" role="alert">
          <span>{notice}</span>
          <button type="button" className="ib" aria-label="Đóng câu báo" onClick={() => setNotice(null)}>
            <Icon name="x" />
          </button>
        </div>
      )}
      {asking === 'discard' && (
        <ConfirmDialog
          title="Bỏ mọi thay đổi trong lần sửa này?"
          message={session.is_new ? 'Bài viết này sẽ mất hẳn, không vào Thùng rác.' : 'Tài liệu trở lại như trước khi sửa.'}
          action="Bỏ thay đổi"
          busy={busy}
          onConfirm={() => void discard()}
          onClose={() => setAsking(null)}
        />
      )}
      {sketch && <Sketch start={sketch.strokes} isNew={sketch.pos === null} onDone={putSketch} onClose={() => setSketch(null)} current={drawing} />}
      {asking === 'link' && (
        <LinkDialog
          href={state.link}
          onSet={(href) => {
            setAsking(null);
            if (pad.current instanceof RichPad) pad.current.setLink(href);
          }}
          onClose={() => setAsking(null)}
        />
      )}
      {children}
    </main>
  );
}

const savedAt = (at: string) => `Đã lưu lúc ${new Date(at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })}`;

type Tool = [command: Command, label: string, hint: string, icon?: IconName];

const GROUPS: Tool[][] = [
  [
    ['text', 'Văn bản', 'Đoạn văn thường'],
    ['h2', 'Tiêu đề', 'Tiêu đề'],
    ['h3', 'Tiêu đề nhỏ', 'Tiêu đề nhỏ'],
  ],
  [
    ['bold', 'Đậm', 'Đậm, Ctrl B', 'bold'],
    ['italic', 'Nghiêng', 'Nghiêng, Ctrl I', 'italic'],
    ['strike', 'Gạch ngang', 'Gạch ngang', 'strike'],
    ['code', 'Code trong dòng', 'Code trong dòng', 'icode'],
  ],
  [
    ['bullets', 'Danh sách', 'Danh sách', 'ul'],
    ['numbers', 'Danh sách số', 'Danh sách số', 'ol'],
    ['tasks', 'Việc cần làm', 'Việc cần làm', 'chk'],
    ['quote', 'Trích dẫn', 'Trích dẫn', 'quote'],
  ],
  [
    ['table', 'Bảng', 'Bảng', 'tbl'],
    ['codeBlock', 'Khối code', 'Khối code', 'codeb'],
    ['rule', 'Đường kẻ ngang', 'Đường kẻ ngang', 'minus'],
  ],
];

const TABLE_TOOLS: Tool[] = [
  ['rowAfter', 'Thêm dòng', 'Thêm một dòng bên dưới'],
  ['columnAfter', 'Thêm cột', 'Thêm một cột bên phải'],
  ['deleteRow', 'Xóa dòng', 'Xóa dòng này'],
  ['deleteColumn', 'Xóa cột', 'Xóa cột này'],
  ['deleteTable', 'Xóa bảng', 'Xóa cả bảng'],
];

type ToolbarProps = { state: PadState; onRun: (c: Command) => void; onLink: () => void; onImage: () => void; onSketch: () => void };

function Toolbar({ state, onRun, onLink, onImage, onSketch }: ToolbarProps) {
  const button = ([command, label, hint, icon]: Tool, disabled = false, toggles = true) => (
    <button
      key={command}
      type="button"
      className={icon ? 'ib' : 'wt'}
      aria-label={label}
      title={hint}
      aria-pressed={toggles ? (state.active[command] ?? false) : undefined}
      disabled={disabled}
      onClick={() => onRun(command)}
    >
      {icon ? <Icon name={icon} /> : label}
    </button>
  );
  return (
    // Bấm nút mà không làm mất chỗ con trỏ trong bài.
    <div className="w-tools" role="toolbar" aria-label="Định dạng" onMouseDown={(e) => e.preventDefault()}>
      {GROUPS.map((group, i) => (
        <span key={i} className="w-group">
          {group.map((t) => button(t, t[0] === 'table' && state.inTable, t[0] !== 'table' && t[0] !== 'rule'))}
        </span>
      ))}
      <span className="w-group">
        <button type="button" className="ib" aria-label="Link" title="Link" aria-pressed={state.link !== null} onClick={onLink}>
          <Icon name="link" />
        </button>
        <button type="button" className="ib" aria-label="Ảnh" title="Chèn ảnh từ máy. Kéo thả hoặc dán ảnh cũng được" onClick={onImage}>
          <Icon name="img" />
        </button>
        <button type="button" className="ib" aria-label="Vẽ tay" title="Vẽ tay một hình. Bấm đúp vào hình trong bài để vẽ tiếp" onClick={onSketch}>
          <Icon name="ink" />
        </button>
      </span>
      <span className="w-group">
        {button(['undo', 'Lùi lại', 'Lùi lại, Ctrl Z', 'undo'], !state.canUndo, false)}
        {button(['redo', 'Làm lại', 'Làm lại, Ctrl Y', 'redo'], !state.canRedo, false)}
      </span>
      {state.inTable && <span className="w-group table-tools">{TABLE_TOOLS.map((t) => button(t, false, false))}</span>}
    </div>
  );
}

type LinkProps = { href: string | null; onSet: (href: string | null) => void; onClose: () => void };

/** Đặt địa chỉ cho link. Gõ thiếu `https://` thì app thêm vào. */
function LinkDialog({ href, onSet, onClose }: LinkProps) {
  const [value, setValue] = useState(href ?? '');
  const address = linkAddress(value);
  const submit = () => address && onSet(address);
  return (
    <Dialog
      title="Link"
      onClose={onClose}
      footer={
        <>
          {href !== null && (
            <button type="button" onClick={() => onSet(null)}>
              Bỏ link
            </button>
          )}
          <span className="gap" />
          <button type="button" onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="primary" disabled={!address} onClick={submit}>
            Đặt link
          </button>
        </>
      }
    >
      <label className="field">
        Địa chỉ
        <input
          value={value}
          placeholder="https://…"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            submit();
          }}
        />
      </label>
      {value.trim() !== '' && !address && <p className="lead">Link phải là địa chỉ web hoặc email.</p>}
    </Dialog>
  );
}

/** Địa chỉ mở được từ app: http, https, mailto (US-23). `null` khi không phải. */
export function linkAddress(raw: string): string | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  if (/^(https?:\/\/|mailto:)./i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^(?:localhost|[^:/]+\.[^:/]+):\d/i.test(s)) return null;
  if (/^[^@/]+@[^@/]+\.[^@/]+$/.test(s)) return `mailto:${s}`;
  if (/^localhost\b/i.test(s)) return `http://${s}`;
  return /^[^/]+\.[^/]/.test(s) ? `https://${s}` : null;
}
