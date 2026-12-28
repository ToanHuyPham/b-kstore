import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EMPTY, fromSvg as diagramOf, type Diagram } from '../edit/diagram';
import { PlainPad, RichPad, type Command, type Pad, type PadState } from '../edit/pad';
import { fromSvg } from '../edit/sketch';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { draftImageUrl } from './bookdoc';
import { editAddImage, editAddImageFile, FONT_SIZES, type Stroke } from './commands';
import { DiagramDialog } from './DiagramDialog';
import { Dialog } from './Dialog';
import { Icon, type IconName } from './icons';
import type { Resize } from './keys';
import { PadInk } from './padInk';
import { usePen } from './Pen';
import { usePictures } from './Pictures';
import type { Strokes } from './read/ink';
import { Sketch } from './Sketch';
import { MAX_TITLE } from './text';
import { onFileDrop } from './windowEvents';
import { useWriting, WritingTop, type WritingProps } from './writing';

type Props = WritingProps & {
  /** Cỡ chữ của phần đọc (US-22). */
  fontSize: number;
  /** Đổi cỡ chữ một nấc, cho cả lúc đọc. */
  onResizeText: (by: Resize) => void;
};

const NO_STATE: PadState = { active: {}, inTable: false, link: null, canUndo: false, canRedo: false };

/** Màn hình Viết: một tờ giấy ở giữa, thanh công cụ dính trên đầu (US-37, US-38, US-39). */
export default function Writer(props: Props) {
  const { session, fontSize, onResizeText, crumb, children } = props;
  const [notice, setNotice] = useState<string | null>(null);
  const [state, setState] = useState(NO_STATE);
  const [rich, setRich] = useState(session.kind === 'md');
  const [linking, setLinking] = useState(false);
  /** Hình đang mở trong hộp vẽ. `pos` là chỗ của hình cũ trong bài, `null` là Sơ đồ mới. */
  const [figure, setFigure] = useState<(({ strokes: Stroke[] } | { diagram: Diagram }) & { pos: number | null }) | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pad = useRef<Pad | null>(null);
  const paper = useRef<HTMLDivElement>(null);
  const layer = useRef<SVGSVGElement>(null);
  /** Nét vẽ thẳng lên bài (US-53). Khung chữ thường thì không có. */
  const ink = useRef<PadInk | null>(null);
  const strokes = useRef<Strokes | null>(null);
  /** Ảnh dán (US-54): nằm tự do ở chỗ trống, khác với ảnh chèn vào giữa chữ. */
  const pictures = usePictures({ target: ink, scroller, enabled: rich, drops: false, onStart: () => pen.setTool(null), onNotice: setNotice });
  const pen = usePen({ ink: strokes, title: 'Bút: vẽ thẳng lên bài', extra: pictures.button });
  /** Có khi hộp vẽ đang mở. */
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
  /** Bấm đúp vào Hình vẽ tay hay Sơ đồ thì vẽ tiếp. Ảnh khác thì thôi. */
  async function openFigure(src: string, pos: number) {
    if (!/\.svg$/i.test(src)) return;
    const text = await fetch(draftImageUrl(session.session_id, src)).then((r) => (r.ok ? r.text() : ''), () => '');
    const strokes = fromSvg(text);
    const diagram = strokes ? null : diagramOf(text);
    if (strokes) setFigure({ strokes, pos });
    else if (diagram) setFigure({ diagram, pos });
  }
  async function putFigure(svg: string) {
    if (!figure) return;
    const src = await editAddImage(session.session_id, new File([svg], 've.svg', { type: 'image/svg+xml' }));
    setFigure(null);
    if (!(pad.current instanceof RichPad)) return;
    if (figure.pos === null) pad.current.insertImage(src, undefined, 'Sơ đồ');
    else pad.current.replaceImage(figure.pos, src);
  }
  const writing = useWriting(props, {
    read: (finishing) => {
      const content = pad.current!.content(finishing);
      return { title: title.current?.value ?? '', ...content, strokes: inkChange(content.body !== null) };
    },
    async beforeLeave() {
      // Đang vẽ dở thì đưa hình vào bài trước.
      const svg = drawing.current?.();
      if (!svg) return true;
      try {
        await putFigure(svg);
        return true;
      } catch (e) {
        setNotice(`Không chèn được hình. ${(e as ApiError).message}`);
        return false;
      }
    },
  });
  /** Các nét để ghi, `null` khi vẫn như của Tài liệu. */
  function inkChange(textChanged: boolean) {
    return pad.current instanceof RichPad ? (ink.current?.saved(textChanged, pad.current.length) ?? null) : null;
  }
  const add = useRef(addImages);
  add.current = addImages;
  const drop = useRef<(paths: string[], at: { x: number; y: number }) => void>(() => {});
  drop.current = (paths, at) => {
    if (pen.tool !== null || ink.current?.isBlank(at.x, at.y)) void pictures.add(paths, at);
    else void addImages(paths, at);
  };

  useEffect(() => {
    const hooks = {
      onChange: writing.changed,
      onState: setState,
      imageUrl: (src: string) => draftImageUrl(session.session_id, src),
      onImages: (files: File[]) => void add.current(files),
      onOpenImage: (src: string, pos: number) => void openFigure(src, pos),
    };
    // Bài mới thì con trỏ ở ô tên; sửa thì mở đúng chỗ đang đọc.
    const offset = session.is_new && !session.changed ? null : (session.char_offset ?? 0);
    const args = [box.current!, scroller.current!, session.body, session.changed, offset, hooks] as const;
    const made = session.kind === 'md' ? RichPad.open(...args) : null;
    setRich(made !== null);
    pad.current = made ?? new PlainPad(...args);
    if (made) {
      ink.current = new PadInk(made, layer.current!, paper.current!, session.strokes, session.drawn, fontSize, () => {
        pen.setCanUndo(ink.current!.strokes.canUndo);
        writing.changed();
      });
      strokes.current = ink.current.strokes;
    }
    if (offset === null) title.current?.focus();

    return () => {
      ink.current?.destroy();
      ink.current = strokes.current = null;
      pad.current?.destroy();
      pad.current = null;
    };
    // Mỗi lần sửa dựng lại từ đầu, xem `key` ở Library.
  }, []);

  useEffect(() => {
    if (!rich) return;
    return onFileDrop((e) => {
      if (e.type === 'drop' && !drawing.current) drop.current(e.paths, { x: e.x, y: e.y });
    });
  }, [rich]);

  useEffect(() => ink.current?.setFontSize(fontSize), [fontSize]);
  const { tool, setTool } = pen;
  const holding = tool !== null;
  useEffect(() => ink.current?.setTool(tool), [tool]);
  useEffect(() => {
    if (!holding) return;
    // Cầm bút thì bàn phím dành cho Esc và Ctrl Z của bút; cất bút thì gõ tiếp được ngay ở chỗ cũ.
    (document.activeElement as HTMLElement | null)?.blur();
    return () => {
      const at = document.activeElement;
      if (pad.current instanceof RichPad && (!at || at === document.body || at.closest('.w-tools'))) pad.current.editor.view.focus();
    };
  }, [holding]);
  useEffect(() => {
    if (state.inTable && pad.current instanceof RichPad) pad.current.uncover();
  }, [state.inTable]);

  const run = (command: Command) => pad.current instanceof RichPad && pad.current.run(command);

  const size = <TextSize fontSize={fontSize} onResize={onResizeText} />;

  return (
    <main className="center lib write">
      <WritingTop
        crumb={crumb}
        writing={writing}
        isChanged={() => pad.current!.content(false).body !== null || title.current!.value !== session.title || session.changed || inkChange(false) !== null}
        loss={session.is_new ? 'Bài viết này sẽ mất hẳn, không vào Thùng rác.' : 'Tài liệu trở lại như trước khi sửa.'}
      />
      {/* Có hộp thoại thì khung soạn không được giành lại bàn phím, ví dụ khi chuyển sang app khác rồi quay về. */}
      <div className="scroll" ref={scroller} inert={figure !== null || linking}>
        {writing.error && (
          <div className="not-saved">
            <Alert message={writing.error} />
          </div>
        )}
        <div className="sheet-paper" ref={paper}>
          {rich ? (
            <Toolbar state={state} onRun={run} onLink={() => setLinking(true)} onImage={() => picker.current?.click()} pen={pen.button} picture={pictures.button} penTools={pen.tools} size={size} onDiagram={() => setFigure({ diagram: EMPTY, pos: null })} />
          ) : (
            <div className="w-tools plain" onMouseDown={(e) => e.preventDefault()}>
              <p>
                {session.kind === 'txt'
                  ? 'File .txt chỉ có chữ thường, không có định dạng.'
                  : 'Bài này có chỗ khung soạn chưa hiểu, nên mở dạng chữ Markdown để không mất gì.'}
              </p>
              {size}
            </div>
          )}
          <div className="w-in" style={{ fontSize }} onFocus={() => setTool(null)}>
            <textarea
              ref={title}
              className="w-title"
              aria-label="Tên bài"
              placeholder="Tên bài"
              rows={1}
              maxLength={MAX_TITLE}
              spellCheck={false}
              defaultValue={session.title}
              onChange={writing.changed}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                pad.current?.focus();
              }}
            />
            <div ref={box} />
          </div>
          <svg ref={layer} className="text-ink ink" aria-hidden="true" />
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
      {figure && 'strokes' in figure && (
        <Sketch start={figure.strokes} onDone={putFigure} onClose={() => setFigure(null)} current={drawing} />
      )}
      {figure && 'diagram' in figure && (
        <DiagramDialog start={figure.diagram} isNew={figure.pos === null} onDone={putFigure} onClose={() => setFigure(null)} current={drawing} />
      )}
      {linking && (
        <LinkDialog
          href={state.link}
          onSet={(href) => {
            setLinking(false);
            if (pad.current instanceof RichPad) pad.current.setLink(href);
          }}
          onClose={() => setLinking(false)}
        />
      )}
      {children}
    </main>
  );
}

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

type ToolbarProps = { state: PadState; onRun: (c: Command) => void; onLink: () => void; onImage: () => void; pen: ReactNode; picture: ReactNode; /** Có khi đang cầm bút. */ penTools: ReactNode; size: ReactNode; onDiagram: () => void };

function Toolbar({ state, onRun, onLink, onImage, pen, picture, penTools, size, onDiagram }: ToolbarProps) {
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
    <div className={penTools ? 'w-tools pen' : 'w-tools'} role="toolbar" aria-label={penTools ? 'Bút' : 'Định dạng'} onMouseDown={(e) => e.preventDefault()}>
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
        {pen}
        {picture}
        <button type="button" className="ib" aria-label="Sơ đồ" title="Vẽ một Sơ đồ. Bấm đúp vào Sơ đồ trong bài để sửa" onClick={onDiagram}>
          <Icon name="diagram" />
        </button>
      </span>
      <span className="w-group">
        {button(['undo', 'Lùi lại', 'Lùi lại, Ctrl Z', 'undo'], !state.canUndo, false)}
        {button(['redo', 'Làm lại', 'Làm lại, Ctrl Y', 'redo'], !state.canRedo, false)}
      </span>
      {size}
      {state.inTable && <span className="w-group table-tools">{TABLE_TOOLS.map((t) => button(t, false, false))}</span>}
      {/* Đè lên các nút định dạng, nên bật tắt bút thì bài đứng yên. */}
      {penTools && <span className="w-pen themed">{penTools}</span>}
    </div>
  );
}

/** Cỡ chữ của cả bài (US-22). Chỉ đổi cách hiện, không ghi vào bài. */
function TextSize({ fontSize, onResize }: { fontSize: number; onResize: (by: Resize) => void }) {
  return (
    <span className="w-group w-size" role="group" aria-label="Cỡ chữ">
      <button type="button" className="ib" aria-label="Chữ nhỏ hơn" title={`Chữ nhỏ hơn (Ctrl + -). Đang là ${fontSize}`} disabled={fontSize <= FONT_SIZES[0]} onClick={() => onResize(-1)}>
        A−
      </button>
      <button type="button" className="ib" aria-label="Chữ to hơn" title={`Chữ to hơn (Ctrl + =). Đang là ${fontSize}`} disabled={fontSize >= FONT_SIZES[FONT_SIZES.length - 1]} onClick={() => onResize(1)}>
        A+
      </button>
    </span>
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
