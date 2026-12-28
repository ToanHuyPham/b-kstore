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
import { QUOTES, starts, TEXT_UNITS, TextInk, type Near, type Sheet } from './read/textInk';

/** Bề ngang tờ giấy ở màn hình Đọc, bằng `.paper` trong `styles.css`, và lề trên của chữ trong đó. */
const READ_WIDTH = 860;
const READ_TOP = 40;
/** Vẽ được cao hơn dòng chữ đầu tiên bấy nhiêu px. */
const ABOVE = 12;

/**
 * Vị trí đang bám trong khung soạn. `image` là bám vào ảnh. `lost` là chữ hay ảnh vừa bị xóa ở chỗ bám: Lùi lại, hay dán nó ra
 * chỗ khác, thì nét đi theo.
 */
type Spot = { pos: number; image: boolean; lost?: { image: boolean; quote: string } };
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
  private readonly svg: SVGSVGElement;
  private readonly paper: HTMLElement;
  /** Kể cả của nét vừa tẩy, để Hoàn tác thì nét về đúng chỗ. */
  private readonly spots = new Map<Anchor, Spot>();
  private words: { doc: DocNode; index: TextIndex } | null = null;
  private texts: { doc: DocNode; text: DocText } | null = null;

  constructor(pad: RichPad, svg: SVGSVGElement, paper: HTMLElement) {
    this.pad = pad;
    this.svg = svg;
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
      const to = tr.mapping.mapResult(s.pos, 1);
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

  size(): [number, number] {
    const top = this.view.dom.getBoundingClientRect().top - this.paper.getBoundingClientRect().top - ABOVE;
    this.svg.style.top = `${top}px`;
    return [this.paper.clientWidth, Math.max(0, this.paper.clientHeight - top)];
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
    const o = this.svg.getBoundingClientRect();
    if (spot === PAGE) {
      const r = this.view.dom.getBoundingClientRect();
      return { x: r.left + r.width / 2 - Math.min(READ_WIDTH, this.paper.clientWidth) / 2 - o.left, y: r.top - READ_TOP - o.top, width: 0 };
    }
    const image = spot.image ? this.imageBox(spot.pos) : undefined;
    if (image) return image.width > 0 ? { x: image.left - o.left, y: image.top - o.top, width: image.width } : null;
    try {
      const c = this.view.coordsAtPos(spot.pos, 1);
      return { x: c.left - o.left, y: c.top - o.top, width: 0 };
    } catch {
      return null;
    }
  }

  nearest(x: number, y: number): Near<Spot> {
    const o = this.svg.getBoundingClientRect();
    const [cx, cy] = [x + o.left, y + o.top];
    /** Chỗ bám thật được tính lúc ghi, xem `saved`. */
    const made = (spot: Spot, quote = '', imageWidth: number | null = null): Near<Spot> => {
      const anchor: Anchor = { char_offset: 0, quote, image_width: null };
      this.spots.set(anchor, spot);
      return { spot, anchor, imageWidth };
    };
    for (const { pos, src } of this.images()) {
      const r = this.imageBox(pos);
      if (r?.width && cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return made({ pos, image: true }, src, r.width);
    }
    const { doc } = this.pad.editor.state;
    // Nhãn ẩn của ô việc cần làm không phải chữ của bài.
    if (this.words?.doc !== doc) this.words = { doc, index: new TextIndex(this.view.dom, 'style, script, label') };
    const at = this.words.index.wordNear(cx, cy);
    if (at === null) return made(PAGE);
    const [node, offset] = this.words.index.place(at);
    return made({ pos: this.view.posAtDOM(node, offset), image: false });
  }

  /** Nét để ghi: chỗ bám đổi ra đoạn chữ. `unit` là một đơn vị của nét dài mấy px, `length` là số ký tự của bài. */
  saved({ anchor, color, points }: Stroke, unit: number, length: number): DraftStroke {
    const spot = this.spots.get(anchor!);
    // Chữ ở chỗ bám đã mất từ trước: giữ nguyên, dùng lại Bản cũ thì thấy lại.
    if (!spot) return { anchor: anchor!, color, points };
    const { text } = this;
    const total = text.text.length;
    const offset = (i: number) => (total ? Math.round((i / total) * length) : 0);
    if (spot === PAGE) return { anchor: { char_offset: 0, quote: '', image_width: null }, color, points };
    const node = spot.image ? this.pad.editor.state.doc.nodeAt(spot.pos) : null;
    if (node?.type.name === 'image') {
      const quote = plain(String(node.attrs.src ?? ''));
      const same = this.images().filter((i) => plain(i.src) === quote).length > 1;
      const char_offset = same ? this.pad.blockStart(this.pad.editor.state.doc.resolve(spot.pos).index(0)) : offset(text.indexAt(spot.pos));
      return { anchor: { char_offset, quote, image_width: anchor!.image_width }, color, points };
    }
    const from = this.box(spot);
    if (!total) {
      const page = this.box(PAGE)!;
      return { anchor: { char_offset: 0, quote: '', image_width: null }, color, points: shift(points, from, page, unit) };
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
    return { anchor: { char_offset, quote, image_width: null }, color, points: shift(points, from, to, unit) };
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
    this.sheet = new PadSheet(pad, svg, paper);
    this.strokes = new Strokes(start, () => {
      this.ink.paint();
      onChange();
    });
    const { dom } = pad.editor.view;
    // Nét nằm dưới dòng chữ cuối: bài dài ra cho đủ chỗ.
    this.ink = new TextInk<Spot>(svg, this.strokes, (bottom) => {
      const need = bottom - (dom.getBoundingClientRect().top - svg.getBoundingClientRect().top);
      dom.style.minHeight = bottom > 0 && need > 240 ? `${Math.ceil(need)}px` : '';
    });
    // Chỗ bám phải tìm ngay lúc mở, trước khi người dùng sửa chữ.
    for (const s of start) this.sheet.find(s.anchor!);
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
