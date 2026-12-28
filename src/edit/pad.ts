/** Chỗ gõ chữ của màn hình Viết: khung soạn có định dạng cho Markdown, hoặc khung chữ thường. */
import { Editor, type ChainedCommands } from '@tiptap/core';
import { Image } from '@tiptap/extension-image';
import type { Node as DocNode } from '@tiptap/pm/model';
import { MarkdownText, splitFrontMatter } from './markdown';
import { cleanPaste } from './paste';
import { extensions } from './schema';

export type PadContent = {
  /** Chữ của bài. `null` khi đang giống hệt lúc mở, tức là chưa sửa gì. */
  body: string | null;
  /** Ký tự ở đầu vùng đang thấy, đếm theo code point trong chữ `body`. Không hỏi thì là 0. */
  offset: number;
};

export type PadHooks = {
  onChange: () => void;
  /** Định dạng ở chỗ con trỏ vừa đổi. */
  onState?: (state: PadState) => void;
  /** Địa chỉ để hiện ảnh `src` viết trong bài. */
  imageUrl: (src: string) => string;
  /** Bấm đúp vào ảnh `src` nằm ở vị trí `pos` của bài. */
  onOpenImage?: (src: string, pos: number) => void;
  /** Người dùng vừa dán ảnh. */
  onImages: (files: File[]) => void;
};

export interface Pad {
  /** `withOffset` là có tính chỗ đang xem không: bài dài thì tốn thời gian. */
  content(withOffset: boolean): PadContent;
  focus(): void;
  destroy(): void;
}

/** Lệnh của thanh công cụ. */
export type Command =
  | 'text' | 'h2' | 'h3' | 'bold' | 'italic' | 'strike' | 'code'
  | 'bullets' | 'numbers' | 'tasks' | 'quote' | 'table' | 'codeBlock' | 'rule' | 'undo' | 'redo'
  | 'rowAfter' | 'columnAfter' | 'deleteRow' | 'deleteColumn' | 'deleteTable';

export type PadState = {
  /** Các định dạng đang bật ở chỗ con trỏ. */
  active: Partial<Record<Command, boolean>>;
  inTable: boolean;
  /** Địa chỉ của link ở chỗ con trỏ. */
  link: string | null;
  canUndo: boolean;
  canRedo: boolean;
};

const RUN: Record<Command, (c: ChainedCommands) => ChainedCommands> = {
  text: (c) => c.setParagraph(),
  h2: (c) => c.toggleHeading({ level: 2 }),
  h3: (c) => c.toggleHeading({ level: 3 }),
  bold: (c) => c.toggleBold(),
  italic: (c) => c.toggleItalic(),
  strike: (c) => c.toggleStrike(),
  code: (c) => c.toggleCode(),
  bullets: (c) => c.toggleBulletList(),
  numbers: (c) => c.toggleOrderedList(),
  tasks: (c) => c.toggleTaskList(),
  quote: (c) => c.toggleBlockquote(),
  table: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
  codeBlock: (c) => c.toggleCodeBlock(),
  rule: (c) => c.setHorizontalRule(),
  undo: (c) => c.undo(),
  redo: (c) => c.redo(),
  rowAfter: (c) => c.addRowAfter(),
  columnAfter: (c) => c.addColumnAfter(),
  deleteRow: (c) => c.deleteRow(),
  deleteColumn: (c) => c.deleteColumn(),
  deleteTable: (c) => c.deleteTable(),
};

/** Khung soạn Markdown. */
export class RichPad implements Pad {
  readonly editor: Editor;
  private readonly text: MarkdownText;
  private readonly front: string;
  /** Chữ lúc mở, không gồm front matter. */
  private readonly source: string;
  private readonly initial: DocNode;
  /** Chữ lần ghi gần nhất và nội dung của nó, để không viết ra Markdown hai lần. */
  private written: { doc: DocNode; body: string } | null = null;
  private readonly scroller: HTMLElement;
  private readonly restored: boolean;
  private state = '';

  /**
   * `null` khi khung soạn không giữ được đủ nội dung của `body`; lúc đó dùng `PlainPad` để sửa thẳng chữ Markdown.
   * `restored` là đang mở lại bản nháp: coi như đã sửa. `offset` là chỗ đang đọc.
   */
  static open(
    box: HTMLElement,
    scroller: HTMLElement,
    body: string,
    restored: boolean,
    offset: number | null,
    hooks: PadHooks,
  ): RichPad | null {
    const text = new MarkdownText();
    const [front, rest] = splitFrontMatter(body);
    const doc = text.parse(rest);
    if (!doc) return null;
    const editor = new Editor({
      element: box,
      extensions: extensions(imageNode(hooks)),
      content: doc,
      // CSS của ProseMirror nằm trong styles.css, vì CSP không cho thêm thẻ <style>.
      injectCSS: false,
      editorProps: {
        // Con trỏ không chui xuống dưới thanh công cụ dính trên đầu. Thanh này cao thấp tùy bề rộng cửa sổ, nên đo mỗi lần cuộn.
        scrollMargin: sides(() => heightOf(scroller, '.w-tools') + heightOf(scroller, '.table-tools') + 50, 24),
        scrollThreshold: sides(() => heightOf(scroller, '.w-tools') + heightOf(scroller, '.table-tools') + 40, 16),
        attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Nội dung', class: 'pad', ...NO_HINTS },
        transformPastedHTML: cleanPaste,
        handlePaste: (_view, event) => {
          const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
          // Chép chữ từ Word cũng kèm một ảnh chụp đoạn chữ đó: có chữ thì lấy chữ.
          if (!files.length || event.clipboardData?.getData('text/plain').trim()) return false;
          hooks.onImages(files);
          return true;
        },
      },
    });
    const pad = new RichPad(editor, scroller, text, front, rest, restored);
    editor.on('update', hooks.onChange);
    editor.on('transaction', () => pad.report(hooks));
    if (offset !== null) pad.show(text.blockAt(rest, Math.max(0, offset - [...front].length)));
    pad.report(hooks);
    return pad;
  }

  private constructor(editor: Editor, scroller: HTMLElement, text: MarkdownText, front: string, source: string, restored: boolean) {
    this.editor = editor;
    this.scroller = scroller;
    this.text = text;
    this.front = front;
    this.source = source;
    this.restored = restored;
    this.initial = withoutTail(editor.state.doc);
  }

  content(withOffset: boolean): PadContent {
    const changed = this.changed;
    const body = changed ? this.front + this.write() : null;
    if (!withOffset) return { body, offset: 0 };
    const json = this.editor.getJSON();
    const index = this.topBlock();
    // Không sửa gì thì vị trí tính theo chữ của file, vì chữ khung soạn viết ra có thể khác chút ít.
    const start = changed ? this.text.offsetOf(json, index) : this.text.startOf(this.source, index);
    return {
      body,
      offset: index > 0 ? [...this.front].length + start : 0,
    };
  }

  /** Khối ngoài cùng chứa ký tự `offset` của file lúc mở. */
  blockAt(offset: number): number {
    return this.text.blockAt(this.source, Math.max(0, offset - [...this.front].length));
  }

  /** Ký tự đầu của khối ngoài cùng thứ `index`, trong chữ sẽ ghi. */
  blockStart(index: number): number {
    const start = this.changed ? this.text.offsetOf(this.editor.getJSON(), index) : this.text.startOf(this.source, index);
    return [...this.front].length + start;
  }

  /** Số ký tự của bài sẽ ghi. */
  get length(): number {
    return this.changed ? this.front.length + this.write().length : this.front.length + this.source.length;
  }

  private get changed(): boolean {
    return this.restored || !withoutTail(this.editor.state.doc).eq(this.initial);
  }

  private write(): string {
    const { doc } = this.editor.state;
    if (this.written?.doc !== doc) this.written = { doc, body: this.text.write(this.editor.getJSON()) };
    return this.written.body;
  }

  /** Thanh công cụ vừa có thêm hàng nút cho bảng: đừng để nó che con trỏ. */
  uncover() {
    this.editor.view.dispatch(this.editor.state.tr.scrollIntoView());
  }

  run(command: Command) {
    RUN[command](this.editor.chain().focus()).run();
  }

  /** Đặt link cho chữ đang chọn, hoặc cho link ở chỗ con trỏ. Không chọn chữ nào thì chèn luôn địa chỉ. `null` là bỏ link. */
  setLink(href: string | null) {
    const chain = this.editor.chain().focus();
    if (href === null) chain.extendMarkRange('link').unsetLink().run();
    else if (this.editor.state.selection.empty && !this.editor.isActive('link')) {
      chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
    } else chain.extendMarkRange('link').setLink({ href }).run();
  }

  /** Chèn ảnh ở chỗ con trỏ, hoặc ở điểm `at` trên màn hình khi kéo thả. */
  insertImage(src: string, at?: { x: number; y: number }, alt?: string) {
    const { view, state } = this.editor;
    const pos = at && view.posAtCoords({ left: at.x, top: at.y })?.pos;
    this.editor.chain().insertContentAt(pos ?? state.selection.to, { type: 'image', attrs: { src, alt } }).focus().run();
  }

  /** Đổi ảnh ở vị trí `pos` sang `src`, giữ lời mô tả. */
  replaceImage(pos: number, src: string) {
    const { view, state } = this.editor;
    if (state.doc.nodeAt(pos)?.type.name === 'image') view.dispatch(state.tr.setNodeAttribute(pos, 'src', src));
  }

  focus() {
    this.editor.commands.focus();
  }

  destroy() {
    this.editor.destroy();
  }

  /** Đặt con trỏ ở khối ngoài cùng thứ `index` và cuộn tới đó. */
  private show(index: number) {
    const { doc } = this.editor.state;
    const i = Math.min(index, doc.childCount - 1);
    let pos = 0;
    for (let n = 0; n < i; n++) pos += doc.child(n).nodeSize;
    this.editor.commands.focus(pos + 1, { scrollIntoView: false });
    const el = this.editor.view.dom.children[i];
    if (i > 0 && el) this.scroller.scrollTop += el.getBoundingClientRect().top - topOfText(this.scroller) - 8;
  }

  /** Khối ngoài cùng đầu tiên còn thấy được. */
  private topBlock(): number {
    const top = topOfText(this.scroller);
    return Math.max(0, [...this.editor.view.dom.children].findIndex((el) => el.getBoundingClientRect().bottom > top));
  }

  private report(hooks: PadHooks) {
    const e = this.editor;
    const state: PadState = {
      active: {
        text: e.isActive('paragraph') && !e.isActive('listItem') && !e.isActive('taskItem') && !e.isActive('blockquote'),
        h2: e.isActive('heading', { level: 2 }),
        h3: e.isActive('heading', { level: 3 }),
        bold: e.isActive('bold'),
        italic: e.isActive('italic'),
        strike: e.isActive('strike'),
        code: e.isActive('code'),
        bullets: e.isActive('bulletList'),
        numbers: e.isActive('orderedList'),
        tasks: e.isActive('taskList'),
        quote: e.isActive('blockquote'),
        table: e.isActive('table'),
        codeBlock: e.isActive('codeBlock'),
      },
      inTable: e.isActive('table'),
      link: e.isActive('link') ? String(e.getAttributes('link').href ?? '') : null,
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    };
    const next = JSON.stringify(state);
    if (next === this.state) return;
    this.state = next;
    hooks.onState?.(state);
  }
}

/**
 * Tắt soát chính tả và gợi ý chữ của Edge: máy không có từ điển tiếng Việt thì chữ nào cũng bị gạch đỏ, và mỗi phím gõ phải
 * chờ thêm.
 */
const NO_HINTS = { spellcheck: 'false', autocorrect: 'off', writingsuggestions: 'false' };

/** Chỗ bắt đầu thấy chữ: mép dưới thanh công cụ khi nó dính trên đầu. Cửa sổ hẹp thì thanh này có hai hàng. */
function topOfText(scroller: HTMLElement): number {
  return scroller.getBoundingClientRect().top + heightOf(scroller, '.w-tools');
}

const heightOf = (box: HTMLElement, selector: string) => box.querySelector(selector)?.getBoundingClientRect().height ?? 0;

const sides = (top: () => number, bottom: number) => ({
  get top() {
    return top();
  },
  bottom,
  left: 0,
  right: 0,
});

/** Khung chữ thường: .txt, và Markdown mà khung soạn không giữ được đủ. */
export class PlainPad implements Pad {
  private readonly el: HTMLTextAreaElement;
  private readonly initial: string;
  private readonly restored: boolean;
  private readonly scroller: HTMLElement;

  constructor(box: HTMLElement, scroller: HTMLElement, body: string, restored: boolean, offset: number | null, hooks: PadHooks) {
    const el = document.createElement('textarea');
    el.className = 'pad plain-pad';
    el.setAttribute('aria-label', 'Nội dung');
    el.placeholder = 'Viết ở đây.';
    for (const [name, value] of Object.entries(NO_HINTS)) el.setAttribute(name, value);
    el.value = body;
    box.append(el);
    el.addEventListener('input', hooks.onChange);
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      tabIn(el, e.shiftKey);
    });
    this.el = el;
    this.scroller = scroller;
    this.initial = el.value;
    this.restored = restored;
    if (offset !== null) {
      const at = [...body].slice(0, offset).join('').length;
      el.focus({ preventScroll: true });
      el.setSelectionRange(at, at);
      if (at > 0) {
        scroller.scrollTop += el.getBoundingClientRect().top - topOfText(scroller) + this.heightOf(body.slice(0, at)) - 8;
      }
    }
  }

  content(withOffset: boolean): PadContent {
    const { value } = this.el;
    const body = this.restored || value !== this.initial ? value : null;
    if (!withOffset) return { body, offset: 0 };
    const above = topOfText(this.scroller) - this.el.getBoundingClientRect().top;
    return { body, offset: [...value.slice(0, this.charAt(above))].length };
  }

  focus() {
    this.el.focus();
  }

  destroy() {
    this.el.remove();
  }

  /** Đầu dòng nằm ở độ cao `y` của khung, tính bằng cách chia đôi, vì `<textarea>` không cho biết chỗ của từng chữ. */
  private charAt(y: number): number {
    if (y <= 0) return 0;
    const starts = [0, ...[...this.el.value.matchAll(/\n/g)].map((m) => m.index + 1)];
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.heightOf(this.el.value.slice(0, starts[mid])) <= y) lo = mid;
      else hi = mid - 1;
    }
    return starts[lo];
  }

  /** Chiều cao của `text` khi viết trong khung này, không tính dòng cuối. */
  private heightOf(text: string): number {
    const mirror = document.createElement('div');
    mirror.className = 'pad plain-pad mirror';
    mirror.textContent = `${text}.`;
    this.el.before(mirror);
    const line = parseFloat(getComputedStyle(mirror).lineHeight) || 0;
    const height = mirror.getBoundingClientRect().height - line;
    mirror.remove();
    return height;
  }
}

/** Tab trong khung chữ thường. `execCommand` là cách duy nhất để Ctrl + Z vẫn lùi được. */
function tabIn(el: HTMLTextAreaElement, back: boolean) {
  if (!back) return void document.execCommand('insertText', false, '\t');
  const at = el.selectionStart;
  const line = el.value.lastIndexOf('\n', at - 1) + 1;
  const lead = /^(?:\t| {1,4})/.exec(el.value.slice(line))?.[0].length;
  if (!lead) return;
  el.setSelectionRange(line, line + lead);
  document.execCommand('delete');
  const next = Math.max(line, at - lead);
  el.setSelectionRange(next, next);
}

/** Đoạn trống cuối bài do khung soạn tự thêm để có chỗ đặt con trỏ, không tính là sửa. */
function withoutTail(doc: DocNode): DocNode {
  let end = doc.childCount;
  while (end > 0 && doc.child(end - 1).type.name === 'paragraph' && doc.child(end - 1).childCount === 0) end--;
  let size = 0;
  for (let i = 0; i < end; i++) size += doc.child(i).nodeSize;
  return doc.cut(0, size);
}

/** Ảnh trong khung soạn. Ảnh trên mạng và ảnh thiếu thành khung trống kèm địa chỉ, như lúc đọc (US-12, US-23). */
function imageNode({ imageUrl, onOpenImage }: PadHooks): typeof Image {
  return Image.extend({
    addNodeView() {
      return ({ node, getPos }) => {
        const src = String(node.attrs.src ?? '');
        const alt = String(node.attrs.alt ?? '');
        const dom = document.createElement('span');
        dom.className = 'pad-img';
        const instead = (reason: string) => {
          const box = document.createElement('span');
          box.className = 'no-image';
          if (alt) box.appendChild(document.createElement('b')).textContent = alt;
          box.append(src ? `${reason}: ${src}` : 'Ảnh không có địa chỉ');
          dom.replaceChildren(box);
        };
        if (!src || (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src) && !/^data:image\//i.test(src))) instead('Ảnh không nạp');
        else {
          const img = document.createElement('img');
          img.alt = alt;
          img.addEventListener('error', () => instead('Thiếu ảnh'));
          img.addEventListener('dblclick', () => {
            const pos = getPos();
            if (pos !== undefined) onOpenImage?.(src, pos);
          });
          img.src = /^data:/i.test(src) ? src : imageUrl(src);
          dom.append(img);
        }
        return { dom, ignoreMutation: () => true };
      };
    },
  });
}
