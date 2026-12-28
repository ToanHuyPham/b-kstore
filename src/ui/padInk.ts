/**
 * Vẽ thẳng lên bài đang viết (US-53). Trong lúc viết, mỗi nét bám vào một vị trí của khung soạn, gõ thêm hay xóa chữ thì vị trí
 * đó tự dời theo. Lúc ghi mới đổi ra đoạn chữ để bám, giống nét vẽ khi đọc, nên màn hình Đọc hiện đúng chỗ.
 */
import type { Node as DocNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { RichPad } from '../edit/pad';
import type { Anchor, DraftStroke, Stroke } from './commands';
import { Strokes, type Tool } from './read/ink';
import { nearest, squeeze, TextIndex } from './read/passages';
import { beside, columnOf, FAR, gapTo, QUOTES, starts, TEXT_UNITS, TextInk, type Ground, type Near, type Sheet } from './read/textInk';

/** Bề ngang tờ giấy ở màn hình Đọc, bằng `.paper` trong `styles.css`, và lề trên của chữ trong đó. */
const READ_WIDTH = 860;
const READ_TOP = 40;
/** Vẽ được cao hơn dòng chữ đầu tiên bấy nhiêu px. */
const ABOVE = 12;

/**
 * Vị trí đang bám trong khung soạn. `image` là bám vào ảnh. `lost` là chữ hay ảnh vừa bị xóa ở chỗ bám: Lùi lại, hay dán nó ra
 * chỗ khác, thì nét đi theo. `edge` là nét ở lề, bám vào đầu đoạn: gõ thêm ở đầu đoạn thì nét đứng yên.
 */
type Spot = { pos: number; image: boolean; edge?: boolean; lost?: { image: boolean; quote: string } };
/** Bài chưa có chữ nào: tính từ góc tờ giấy. */
const PAGE: Spot = { pos: -1, image: false };

/** Chữ của bài nối liền, bỏ khoảng trắng như `TextIndex`, kèm đường về vị trí trong khung soạn. */
export class DocText {
  readonly text: string;
  private readonly runs: { at: number; pos: number; raw: string; atom: boolean }[] = [];

  constructor(doc: DocNode) {
    const parts: string[] = [];
    let at = 0;
    doc.descendants((node, pos) => {
      const atom = !node.isText;
      // Mẩu giữ nguyên, ví dụ `<kbd>Ctrl</kbd>`: lúc đọc chỉ thấy chữ bên trong.
      const raw = atom ? String(node.attrs.raw ?? '').replace(/<[^>]*>/g, '') : node.text!;
      const s = squeeze(raw);
      if (!s) return;
      this.runs.push({ at, pos, raw, atom });
      parts.push(s);
      at += s.length;
    });
    this.text = parts.join('');
  }

  /** Vị trí trong khung soạn của chữ thứ `i`. */
  posOf(i: number): number {
    let run = this.runs[0];
    for (const r of this.runs) {
      if (r.at > i) break;
      run = r;
    }
    if (run.atom) return run.pos;
    let left = i - run.at;
    for (let k = 0; k < run.raw.length; k++) if (!/\s/.test(run.raw[k]) && left-- === 0) return run.pos + k;
    return run.pos;
  }

  /** Chữ đầu tiên nằm từ vị trí `pos` trở đi. Không còn chữ nào thì bằng độ dài của `text`. */
  indexAt(pos: number): number {
    for (const r of this.runs) {
      const end = r.pos + (r.atom ? 1 : r.raw.length);
      if (end > pos) return r.at + (r.atom || pos <= r.pos ? 0 : squeeze(r.raw.slice(0, pos - r.pos)).length);
    }
    return this.text.length;
  }

  /** Mọi chỗ có đoạn `quote`. */
  find(quote: string): number[] {
    const all: number[] = [];
    if (quote) for (let i = this.text.indexOf(quote); i >= 0; i = this.text.indexOf(quote, i + 1)) all.push(i);
    return all;
  }
}

/** Các ảnh trong bài, theo thứ tự. */
function imagesIn(doc: DocNode): { pos: number; src: string }[] {
  const all: { pos: number; src: string }[] = [];
  doc.descendants((n, pos) => {
    if (n.type.name === 'image') all.push({ pos, src: String(n.attrs.src ?? '') });
  });
  return all;
}

/** Khoảng vừa được đưa vào bài, tính theo bài sau khi sửa. */
function insertedBy({ mapping }: Transaction): [from: number, to: number] {
  let [from, to] = [Infinity, -1];
  mapping.maps.forEach((map, i) => {
    const rest = mapping.slice(i + 1);
    map.forEach((_a, _b, start, end) => {
      from = Math.min(from, rest.map(start, -1));
      to = Math.max(to, rest.map(end, 1));
    });
  });
  return [from, to];
}

/** Địa chỉ ảnh như lúc đọc: bỏ mã `%20`. */
function plain(src: string): string {
  try {
    return decodeURIComponent(src);
  } catch {
    return src;
  }
}

class PadSheet implements Sheet<Spot> {
  readonly key = {};
  private readonly pad: RichPad;
  private readonly paper: HTMLElement;
  /** Kể cả của nét vừa tẩy, để Hoàn tác thì nét về đúng chỗ. */
  private readonly spots = new Map<Anchor, Spot>();
  private words: { doc: DocNode; index: TextIndex } | null = null;
  private texts: { doc: DocNode; text: DocText } | null = null;

  constructor(pad: RichPad, paper: HTMLElement) {
    this.pad = pad;
    this.paper = paper;
  }

  private get view() {
    return this.pad.editor.view;
  }

  get text(): DocText {
    const { doc } = this.pad.editor.state;
    if (this.texts?.doc !== doc) this.texts = { doc, text: new DocText(doc) };
    return this.texts.text;
  }

  /** Người dùng vừa sửa chữ. */
  moved(tr: Transaction) {
    const spots = new Set([...this.spots.values()].filter((s) => s !== PAGE));
    let before: DocText | null = null;
    for (const s of spots) {
      const to = tr.mapping.mapResult(s.pos, s.edge ? -1 : 1);
      if (to.deletedAfter) {
        if (!s.lost && s.image) s.lost = { image: true, quote: String(tr.before.nodeAt(s.pos)?.attrs.src ?? '') };
        else if (!s.lost) {
          before ??= new DocText(tr.before);
          const i = before.indexAt(s.pos);
          s.lost = { image: false, quote: before.text.slice(i, i + QUOTES[0]) };
        }
        s.image = false;
      }
      s.pos = to.pos;
    }
    if (!tr.getMeta('history$') && !tr.getMeta('paste') && tr.getMeta('uiEvent') !== 'drop') return;
    const lost = [...spots].filter((s) => s.lost);
    if (!lost.length) return;
    const [from, to] = insertedBy(tr);
    const text = new DocText(tr.doc);
    const images = imagesIn(tr.doc);
    for (const s of lost) {
      const { image, quote } = s.lost!;
      const all = image ? images.filter((i) => i.src === quote).map((i) => i.pos) : text.find(quote).map((i) => text.posOf(i));
      const back = all.filter((pos) => pos >= from && pos <= to);
      if (!back.length) continue;
      s.pos = nearest(back, (pos) => Math.abs(pos - s.pos));
      s.image = image;
      delete s.lost;
    }
  }

  ground(): Ground {
    const top = this.view.dom.getBoundingClientRect().top - this.corner().y;
    return { top, above: ABOVE, width: this.paper.clientWidth, height: Math.max(0, this.paper.clientHeight - top) };
  }

  /** Góc trên bên trái tờ giấy, theo cửa sổ. */
  private corner(): { x: number; y: number } {
    const r = this.paper.getBoundingClientRect();
    return { x: r.left + this.paper.clientLeft, y: r.top + this.paper.clientTop };
  }

  /** Gốc tọa độ, theo cửa sổ: mép trái tờ giấy, đầu khung soạn. */
  private origin(): { x: number; y: number } {
    return { x: this.corner().x, y: this.view.dom.getBoundingClientRect().top };
  }

  /** Nét của Tài liệu nằm ở lề, và Ảnh dán, thì bám như khi vừa đặt. `middle` là chỗ giữa nét, tính từ chỗ bám. */
  settle(a: Anchor, middle: number, picture: boolean) {
    const spot = this.find(a);
    const starts = spot && spot !== PAGE && !spot.image && this.pad.editor.state.doc.resolve(spot.pos).parentOffset === 0;
    const at = starts && this.box(spot);
    if (at) spot.edge = picture || beside(this.view.dom, at.x + middle + this.origin().x);
  }

  find(a: Anchor): Spot | null {
    const known = this.spots.get(a);
    if (known) return known;
    const spot = this.locate(a);
    if (spot) this.spots.set(a, spot);
    return spot;
  }

  private locate(a: Anchor): Spot | null {
    const { doc } = this.pad.editor.state;
    if (a.image_width !== null) {
      const same = this.images().filter((i) => plain(i.src) === plain(a.quote));
      if (!same.length) return null;
      const near = this.blockPos(this.pad.blockAt(a.char_offset));
      return { pos: nearest(same, (i) => Math.abs(i.pos - near)).pos, image: true };
    }
    if (!a.quote) return PAGE;
    for (const quote of starts(a.quote)) {
      const all = this.text.find(quote);
      if (!all.length) continue;
      let near = 0;
      if (all.length > 1) {
        // Trong một khối thì chia theo số chữ.
        const block = this.pad.blockAt(a.char_offset);
        const [from, to] = [block, block + 1].map((b) => this.text.indexAt(this.blockPos(b)));
        const [start, end] = [block, block + 1].map((b) => this.pad.blockStart(b));
        near = from + (end > start ? Math.min(1, Math.max(0, (a.char_offset - start) / (end - start))) : 0) * (to - from);
      }
      const pos = this.text.posOf(nearest(all, (i) => Math.abs(i - near)));
      if (pos <= doc.content.size) return { pos, image: false };
    }
    return null;
  }

  /** Vị trí bắt đầu của khối ngoài cùng thứ `index`. */
  private blockPos(index: number): number {
    const { doc } = this.pad.editor.state;
    let pos = 0;
    for (let i = 0; i < Math.min(index, doc.childCount); i++) pos += doc.child(i).nodeSize;
    return pos;
  }

  private images() {
    return imagesIn(this.pad.editor.state.doc);
  }

  private imageBox(pos: number): DOMRect | undefined {
    return (this.view.nodeDOM(pos) as Element | null)?.querySelector?.('img')?.getBoundingClientRect();
  }

  box(spot: Spot): { x: number; y: number; width: number } | null {
    const o = this.origin();
    if (spot === PAGE) {
      const r = this.view.dom.getBoundingClientRect();
      return { x: r.left + r.width / 2 - Math.min(READ_WIDTH, this.paper.clientWidth) / 2 - o.x, y: r.top - READ_TOP - o.y, width: 0 };
    }
    const image = spot.image ? this.imageBox(spot.pos) : undefined;
    if (image) return image.width > 0 ? { x: image.left - o.x, y: image.top - o.y, width: image.width } : null;
    try {
      const c = this.view.coordsAtPos(spot.pos, 1);
      return { x: c.left - o.x, y: c.top - o.y, width: 0 };
    } catch {
      return null;
    }
  }

  nearest(x: number, y: number, block = false): Near<Spot> {
    const o = this.origin();
    const [cx, cy] = [x + o.x, y + o.y];
    /** Chỗ bám thật được tính lúc ghi, xem `saved`. */
    const made = (spot: Spot, gap: number, quote = '', imageWidth: number | null = null): Near<Spot> => {
      const anchor: Anchor = { char_offset: 0, quote, image_width: null };
      this.spots.set(anchor, spot);
      return { spot, anchor, imageWidth, gap };
    };
    for (const { pos, src } of this.images()) {
      const r = this.imageBox(pos);
      if (r?.width && cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return made({ pos, image: true }, 0, src, r.width);
    }
    const { doc } = this.pad.editor.state;
    // Nhãn ẩn của ô việc cần làm không phải chữ của bài.
    if (this.words?.doc !== doc) this.words = { doc, index: new TextIndex(this.view.dom, 'style, script, label') };
    const at = this.words.index.wordNear(cx, cy);
    if (at === null) return made(PAGE, Infinity);
    const [node, offset] = this.words.index.place(at);
    const pos = this.view.posAtDOM(node, offset);
    const gap = gapTo(this.words.index.wordBox(at), cx, cy);
    if (gap > 0 && (block || beside(this.view.dom, cx))) {
      const side = block ? (this.words.index.wordNear(columnOf(this.view.dom).left, cy) ?? at) : at;
      const start = doc.resolve(this.view.posAtDOM(...this.words.index.place(side))).start();
      if (Math.abs(this.view.coordsAtPos(start, 1).top - cy) < FAR) return made({ pos: start, image: false, edge: true }, gap);
    }
    return made({ pos, image: false }, gap);
  }

  /** Chỗ này trống dù ngang với chữ: ở lề, hay ở khoảng còn lại của dòng. (x, y) theo cửa sổ. */
  isBlank(x: number, y: number, fontSize: number): boolean {
    if (beside(this.view.dom, x)) return true;
    const words = new TextIndex(this.view.dom, 'style, script, label');
    const at = words.wordNear(x, y);
    const first = words.wordNear(columnOf(this.view.dom).left, y);
    if (at === null || first === null) return false;
    const [near, row] = [words.wordBox(at), words.wordBox(first)];
    // Giữa hai đoạn văn, hay dưới dòng cuối, thì không có dòng nào ngang với chỗ này.
    if (y < row.top || y > row.bottom) return false;
    return Math.hypot(Math.max(near.left - x, 0, x - near.right), 4 * Math.max(near.top - y, 0, y - near.bottom)) > fontSize;
  }

  /** Nét để ghi: chỗ bám đổi ra đoạn chữ. `unit` là một đơn vị của nét dài mấy px, `length` là số ký tự của bài. */
  saved({ anchor, points, color, picture }: Stroke, unit: number, length: number): DraftStroke {
    const look = picture ? { color, picture } : { color };
    const spot = this.spots.get(anchor!);
    // Chữ ở chỗ bám đã mất từ trước: giữ nguyên, dùng lại Bản cũ thì thấy lại.
    if (!spot) return { anchor: anchor!, ...look, points };
    const { text } = this;
    const total = text.text.length;
    const offset = (i: number) => (total ? Math.round((i / total) * length) : 0);
    if (spot === PAGE) return { anchor: { char_offset: 0, quote: '', image_width: null }, ...look, points };
    const node = spot.image ? this.pad.editor.state.doc.nodeAt(spot.pos) : null;
    if (node?.type.name === 'image') {
      const quote = plain(String(node.attrs.src ?? ''));
      const same = this.images().filter((i) => plain(i.src) === quote).length > 1;
      const char_offset = same ? this.pad.blockStart(this.pad.editor.state.doc.resolve(spot.pos).index(0)) : offset(text.indexAt(spot.pos));
      return { anchor: { char_offset, quote, image_width: anchor!.image_width }, ...look, points };
    }
    const from = this.box(spot);
    if (!total) {
      const page = this.box(PAGE)!;
      return { anchor: { char_offset: 0, quote: '', image_width: null }, ...look, points: shift(points, from, page, unit) };
    }
    const i = Math.min(text.indexAt(spot.pos), total - 1);
    const pos = text.posOf(i);
    let quote = '';
    let alone = false;
    for (const size of QUOTES) {
      quote = text.text.slice(i, i + size);
      alone = text.find(quote).length === 1;
      if (alone) break;
    }
    const block = alone ? 0 : this.pad.editor.state.doc.resolve(pos).index(0);
    let char_offset = offset(i);
    if (!alone) {
      const [a, b] = [block, block + 1].map((n) => text.indexAt(this.blockPos(n)));
      const [start, end] = [block, block + 1].map((n) => this.pad.blockStart(n));
      char_offset = Math.round(start + (b > a ? (i - a) / (b - a) : 0) * (end - start));
    }
    // Vị trí đang bám là khoảng trắng, hay chữ cũ vừa bị xóa: chuyển sang chữ gần nhất mà nét vẫn đứng yên.
    const to = pos === spot.pos ? from : this.box({ pos, image: false });
    return { anchor: { char_offset, quote, image_width: null }, ...look, points: shift(points, from, to, unit) };
  }
}

type Point = { x: number; y: number } | null;

/** Các điểm tính từ `to` thay vì từ `from`. */
function shift(points: number[], from: Point, to: Point, unit: number): number[] {
  if (!from || !to || (from.x === to.x && from.y === to.y)) return points;
  const by = [(from.x - to.x) / unit, (from.y - to.y) / unit];
  return points.map((v, i) => Math.round(v + by[i % 2]));
}

export class PadInk {
  readonly strokes: Strokes;
  private readonly start: Set<Stroke>;
  private readonly drawn: boolean;
  private readonly sheet: PadSheet;
  private readonly ink: TextInk<Spot>;
  private readonly observer: ResizeObserver;
  private readonly stop: () => void;
  private fontSize: number;
  private frame = 0;

  /** `drawn` là bản nháp đã khác Tài liệu. `onChange` khi vừa vẽ, tẩy hay hoàn tác. */
  constructor(pad: RichPad, svg: SVGSVGElement, paper: HTMLElement, start: Stroke[], drawn: boolean, fontSize: number, onChange: () => void) {
    this.start = new Set(start);
    this.drawn = drawn;
    this.fontSize = fontSize;
    this.sheet = new PadSheet(pad, paper);
    this.strokes = new Strokes(start, () => {
      this.ink.paint();
      onChange();
    });
    const { dom } = pad.editor.view;
    // Nét nằm dưới dòng chữ cuối: bài dài ra cho đủ chỗ.
    this.ink = new TextInk<Spot>(svg, this.strokes, (bottom) => {
      dom.style.minHeight = bottom > 240 ? `${Math.ceil(bottom)}px` : '';
    });
    // Chỗ bám phải tìm ngay lúc mở, trước khi người dùng sửa chữ.
    for (const { anchor, points, picture } of start) {
      const xs = points.filter((_, i) => i % 2 === 0);
      const middle = (xs.reduce((a, b) => Math.min(a, b)) + xs.reduce((a, b) => Math.max(a, b))) / 2;
      this.sheet.settle(anchor!, (middle * fontSize) / TEXT_UNITS, !!picture);
    }
    const moved = ({ transaction, appendedTransactions }: { transaction: Transaction; appendedTransactions: Transaction[] }) => {
      const all = [transaction, ...appendedTransactions].filter((t) => t.docChanged);
      if (!all.length) return;
      all.forEach((t) => this.sheet.moved(t));
      this.later();
    };
    pad.editor.on('transaction', moved);
    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(dom);
    this.observer.observe(paper);
    // Bài ngắn hơn khung soạn thì ảnh hay font nạp xong đẩy chữ đi mà khung không đổi cỡ.
    const loaded = () => this.later();
    dom.addEventListener('load', loaded, true);
    dom.addEventListener('error', loaded, true);
    document.fonts?.addEventListener('loadingdone', loaded);
    this.stop = () => {
      pad.editor.off('transaction', moved);
      dom.removeEventListener('load', loaded, true);
      dom.removeEventListener('error', loaded, true);
      document.fonts?.removeEventListener('loadingdone', loaded);
    };
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.stop();
    this.ink.destroy();
  }

  setTool(tool: Tool | null) {
    this.ink.setTool(tool);
  }

  addPicture(...args: Parameters<TextInk['addPicture']>) {
    this.layout();
    this.ink.addPicture(...args);
  }

  /** Thả ảnh ở đây thì dán tự do, thay vì chèn vào giữa chữ. */
  isBlank(x: number, y: number): boolean {
    return this.sheet.isBlank(x, y, this.fontSize);
  }

  setFontSize(size: number) {
    this.fontSize = size;
    this.later();
  }

  /** Các nét để ghi vào bản nháp. `null` khi vẫn như của Tài liệu. `textChanged` là chữ đã sửa, nên chỗ bám có thể đã dời. */
  saved(textChanged: boolean, length: number): DraftStroke[] | null {
    const now = this.strokes.onText();
    const same = !this.drawn && now.length === this.start.size && now.every((s) => this.start.has(s));
    if (same && (!textChanged || !now.length)) return null;
    return now.map((s) => this.sheet.saved(s, this.fontSize / TEXT_UNITS, length));
  }

  private layout() {
    this.ink.layout(this.sheet, this.fontSize);
  }

  /** Gõ nhanh thì mỗi khung hình chỉ đặt lại một lần. Không có nét thì không phải làm gì. */
  private later() {
    if (this.frame || !this.strokes.onText().length) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.layout();
    });
  }
}
