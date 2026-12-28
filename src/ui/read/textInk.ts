/**
 * Nét bút trên Tài liệu đọc theo chữ (US-53). Mỗi nét bám vào đoạn chữ, hoặc ảnh, nằm ngay dưới nó: điểm của nét tính từ
 * góc trên bên trái chỗ bám, theo cỡ chữ. Đổi cỡ chữ hay bề rộng cửa sổ thì tìm lại chỗ bám rồi đặt nét vào đó.
 * Vẽ trên một lớp SVG nằm đè lên Khung đọc, nên không đụng tới nội dung của Tài liệu. Màn hình Viết dùng chung lớp này,
 * chỉ khác cách tìm chỗ bám (`Sheet`), xem `padInk.ts`.
 */
import type { Anchor, Pen, Stroke } from '../commands';
import { ERASER_PX, follow, Gesture, pathOf, PEN_COLOR, PEN_WIDTH, type Canvas, type Strokes, type Tool } from './ink';
import { locateIn, nearest, passageIn, sourceOf, squeeze, type TextIndex } from './passages';
import type { TextPositions } from './textPositions';

const SVG = 'http://www.w3.org/2000/svg';
/** Một cỡ chữ là bấy nhiêu đơn vị, để bút dày bằng bút trên Trang. */
export const TEXT_UNITS = 220;
/** Nét đi xa chỗ bám nhất. Bằng `MAX_AWAY` trong `services/strokes.rs`. */
const MAX_AWAY = 100_000;
/** Số chữ để nhận ra chỗ bám. Chưa đủ để phân biệt với đoạn giống nó thì lấy dài hơn. */
export const QUOTES = [40, 160, 640];
/** Đoạn ngắn nhất còn dùng để tìm lại. Bằng `SHORTEST` trong `services/strokes.rs`. */
const SHORTEST = 8;
/** Chừa thêm bấy nhiêu px dưới nét thấp nhất. */
const BELOW = 24;

/** Chỗ bám cho một nét vừa vẽ. `imageWidth` là bề ngang ảnh theo px, `null` khi bám vào chữ. */
export type Near<Spot> = { spot: Spot; anchor: Anchor; imageWidth: number | null };

/** Tờ giấy đang vẽ lên. `Spot` là chỗ bám đã tìm thấy. Mọi tọa độ tính bằng px từ góc của lớp SVG. */
export interface Sheet<Spot> {
  /** Đổi thì tìm lại mọi chỗ bám. */
  readonly key: object;
  size(): [width: number, height: number];
  find(a: Anchor): Spot | null;
  /** Góc trên bên trái chỗ bám. `null` khi nó đang bị ẩn. */
  box(spot: Spot): { x: number; y: number; width: number } | null;
  nearest(x: number, y: number): Near<Spot>;
}

/** Nội dung đang hiện trong Khung đọc. */
export type Shown = {
  doc: Document;
  map: TextPositions;
  /** Dựng tốn thời gian nên chỉ gọi khi có nét. */
  index: () => TextIndex;
  /** Đầu địa chỉ ảnh đi kèm Tài liệu, đổi theo từng bản file. */
  base: string;
};

/** Góc trên bên trái chỗ bám, và một đơn vị của nét dài mấy px. */
type Fit = { x: number; y: number; scale: number };
type Drawn<Spot> = { path: SVGPathElement; spot: Spot | null; fit: Fit | null; /** Điểm thấp nhất, theo đơn vị của nét. */ low: number };

/** Địa chỉ ảnh không phụ thuộc bản file. Ảnh nằm sẵn trong file thì địa chỉ rất dài, chỉ giữ đoạn cuối. */
function imageKey(img: Element, base: string): string {
  const src = img.getAttribute('src') ?? '';
  if (src.startsWith(base)) return src.slice(base.length, base.length + 1000);
  return src.length > 200 ? `${src.length}:${src.slice(-100)}` : src;
}

/** Như `imageKey`, nhưng bỏ mã `%20`: nét vẽ lúc viết ghi địa chỉ như trong bài. */
function plainKey(img: Element, base: string): string {
  const key = imageKey(img, base);
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
}

/** Cả đoạn, nửa đầu, một phần tư đầu: chữ ở cuối đoạn bị sửa thì vẫn tìm ra. */
export function starts(quote: string): string[] {
  const all = squeeze(quote);
  return [1, 2, 4].map((n) => all.slice(0, Math.ceil(all.length / n))).filter((s, i) => i === 0 || s.length >= SHORTEST);
}

/** Khung đọc: bám vào đoạn chữ, ảnh, hoặc đầu trang khi Tài liệu không có chữ. */
export class FrameSheet implements Sheet<Range | Element> {
  private readonly shown: Shown;

  constructor(shown: Shown) {
    this.shown = shown;
  }

  get key() {
    return this.shown.doc;
  }

  size(): [number, number] {
    const frame = this.shown.doc.defaultView?.frameElement as HTMLElement | null;
    // Tài liệu ngắn thì phần giấy trống bên dưới cũng vẽ được.
    return [frame?.offsetWidth ?? 0, Math.max(frame?.offsetHeight ?? 0, frame?.parentElement?.clientHeight ?? 0)];
  }

  find(a: Anchor): Range | Element | null {
    const { doc, map, index, base } = this.shown;
    if (a.image_width !== null) {
      const same = [...doc.images].filter((img) => imageKey(img, base) === a.quote || plainKey(img, base) === a.quote);
      return same.length ? nearest(same, (img) => Math.abs(blockStart(img) - a.char_offset)) : null;
    }
    if (!a.quote) return doc.body;
    for (const quote of starts(a.quote)) {
      const range = locateIn(index(), map, { position: { char_offset: a.char_offset }, quote });
      if (range) return range;
    }
    return null;
  }

  box(spot: Range | Element) {
    if (spot === this.shown.doc.body) return { x: 0, y: 0, width: 0 };
    const r = [...spot.getClientRects()].find((b) => b.width > 0);
    return r ? { x: r.left, y: r.top, width: r.width } : null;
  }

  nearest(x: number, y: number): Near<Range | Element> {
    const { doc, map, index, base } = this.shown;
    for (const img of doc.images) {
      const r = img.getBoundingClientRect();
      if (r.width < 1 || x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      return { spot: img, anchor: { char_offset: blockStart(img), quote: imageKey(img, base), image_width: null }, imageWidth: r.width };
    }
    const words = index();
    const at = words.wordNear(x, y);
    if (at === null) return { spot: doc.body, anchor: { char_offset: 0, quote: '', image_width: null }, imageWidth: null };
    let found: Near<Range> | null = null;
    for (const size of QUOTES) {
      const range = words.range(at, words.text.slice(at, at + size));
      const passage = passageIn(doc.body, words, range)!;
      found = { spot: range, anchor: { char_offset: passage.position.char_offset ?? 0, quote: passage.quote, image_width: null }, imageWidth: null };
      // Mở lại mà tìm ra đúng chỗ này thì đủ.
      const again = locateIn(words, map, passage);
      if (again?.startContainer === range.startContainer && again.startOffset === range.startOffset) break;
    }
    return found!;
  }
}

export class TextInk<Spot extends object = Range | Element> {
  private readonly svg: SVGSVGElement;
  private readonly ink: Strokes;
  private readonly onBottom: (bottom: number) => void;
  private sheet: Sheet<Spot> | null = null;
  private fontSize = 18;
  private tool: Tool | null = null;
  private readonly drawn = new Map<Stroke, Drawn<Spot>>();
  private live: SVGPathElement | null = null;

  /** `onBottom` nhận chỗ thấp nhất cần có để thấy đủ các nét, 0 khi không có nét nào. */
  constructor(svg: SVGSVGElement, ink: Strokes, onBottom: (bottom: number) => void) {
    this.svg = svg;
    this.ink = ink;
    this.onBottom = onBottom;
    svg.addEventListener('pointerdown', this.onPointerDown);
  }

  destroy() {
    this.svg.removeEventListener('pointerdown', this.onPointerDown);
    this.svg.replaceChildren();
  }

  setTool(tool: Tool | null) {
    this.tool = tool;
    this.svg.classList.toggle('inking', tool !== null);
    this.svg.classList.toggle('erasing', tool === 'eraser');
  }

  /** Nội dung vừa nạp xong, đổi cỡ, hay đổi cỡ chữ. */
  layout(sheet: Sheet<Spot>, fontSize: number) {
    if (this.sheet?.key !== sheet.key) this.drawn.clear();
    this.sheet = sheet;
    this.fontSize = fontSize;
    this.fitLayer();
    this.drawn.forEach((d) => (d.fit = null));
    this.paint();
  }

  /** Vẽ lại sau khi các nét hay bố cục đổi. */
  paint() {
    if (!this.sheet) return;
    const strokes = this.ink.onText();
    const keep = new Set(strokes);
    for (const s of [...this.drawn.keys()]) if (!keep.has(s)) this.drawn.delete(s);
    for (const s of strokes) {
      let d = this.drawn.get(s);
      if (!d) this.drawn.set(s, (d = this.make(s.color, s.points, this.sheet.find(s.anchor!), null)));
      if (!d.fit && d.spot && (d.fit = this.fit(d.spot, s.anchor!))) place(d.path, d.fit);
    }
    const shown = [...this.drawn.values()].filter((d) => d.fit);
    this.svg.replaceChildren(...shown.map((d) => d.path), ...(this.live ? [this.live] : []));
    this.onBottom(shown.reduce((low, { fit, low: y }) => Math.max(low, fit!.y + y * fit!.scale + BELOW), 0));
    this.fitLayer();
  }

  /** Số nét không còn tìm được chỗ bám trong bản này. */
  get lost(): number {
    return [...this.drawn.values()].filter((d) => !d.spot).length;
  }

  /** Một đơn vị của nét dài mấy px, ở cỡ chữ đang xem. */
  private get unit(): number {
    return this.fontSize / TEXT_UNITS;
  }

  private fitLayer() {
    const [width, height] = this.sheet!.size();
    this.svg.setAttribute('width', String(width));
    this.svg.setAttribute('height', String(height));
  }

  private fit(spot: Spot, a: Pick<Anchor, 'image_width'>): Fit | null {
    const b = this.sheet!.box(spot);
    return b && { x: b.x, y: b.y, scale: a.image_width !== null && b.width ? b.width / a.image_width : this.unit };
  }

  private make(color: Pen, points: number[], spot: Spot | null, fit: Fit | null): Drawn<Spot> {
    const low = -least(points.filter((_, i) => i % 2).map((v) => -v)) + PEN_WIDTH[color] / 2;
    return { path: this.pathFor(color, points), spot, fit, low };
  }

  private pathFor(color: Pen, points: number[]): SVGPathElement {
    const path = document.createElementNS(SVG, 'path');
    path.classList.add(color);
    path.setAttribute('stroke', PEN_COLOR[color]);
    path.setAttribute('stroke-width', String(PEN_WIDTH[color]));
    path.setAttribute('d', pathOf(points));
    return path;
  }

  /** Chỗ bám cho một nét vừa vẽ, `points` tính từ góc trang. */
  private anchorFor(points: number[]): { spot: Spot; anchor: Anchor } {
    const { unit, fontSize } = this;
    const [xs, ys] = [0, 1].map((k) => points.filter((_, i) => i % 2 === k).map((v) => v * unit));
    const [left, right, top, bottom] = [least(xs), -least(xs.map((v) => -v)), least(ys), -least(ys.map((v) => -v))];
    const x = (left + right) / 2;
    // Nét gạch chân nằm dưới chữ, có khi gần dòng sau hơn: tính nó thuộc dòng ở trên.
    const y = (top + bottom) / 2 - (bottom - top < fontSize * 0.6 ? fontSize * 0.4 : 0);
    const { spot, anchor, imageWidth } = this.sheet!.nearest(x, y);
    if (imageWidth !== null) anchor.image_width = Math.max(1, Math.round(imageWidth / unit));
    return { spot, anchor };
  }

  private add(color: Pen, points: number[]) {
    const { spot, anchor } = this.anchorFor(points);
    const fit = this.fit(spot, anchor) ?? { x: 0, y: 0, scale: this.unit };
    const [x, y] = [fit.x / this.unit, fit.y / this.unit];
    const away = (v: number) => Math.round(Math.max(-MAX_AWAY, Math.min(MAX_AWAY, v)));
    const near = points.map((v, i) => away(v - (i % 2 ? y : x)));
    const stroke: Stroke = { id: 0, page_no: null, anchor, color, points: near };
    const made = this.make(color, near, spot, fit);
    place(made.path, fit);
    this.drawn.set(stroke, made);
    this.ink.draw(stroke);
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    const { tool, sheet, svg, unit } = this;
    if (!tool || !sheet || e.button !== 0 || this.live) return;
    e.preventDefault();
    // Các nét đang hiện, tính từ góc trang, để dò xem tẩy chạm nét nào.
    const flat = new Map<Stroke, Stroke>();
    if (tool === 'eraser') {
      for (const [s, { fit }] of this.drawn) {
        if (fit) flat.set({ ...s, points: s.points.map((v, i) => ((i % 2 ? fit.y : fit.x) + v * fit.scale) / unit) }, s);
      }
    }
    const canvas: Canvas = {
      onPage: () => [...flat.keys()],
      erase: (s, drag) => {
        this.ink.erase(flat.get(s)!, drag);
        flat.delete(s);
      },
      add: (_, color, points) => this.add(color, points),
    };
    const gesture = new Gesture(canvas, 0, tool, (points) => {
      if (this.live) return this.live.setAttribute('d', pathOf(points));
      this.live = this.pathFor(tool as Pen, points);
      place(this.live, { x: 0, y: 0, scale: unit });
      svg.append(this.live);
    });
    const step = (m: PointerEvent) => {
      const r = svg.getBoundingClientRect();
      const inside = (v: number, max: number) => Math.round(Math.max(0, Math.min(max, v)) / unit);
      gesture.step([inside(m.clientX - r.left, r.width), inside(m.clientY - r.top, r.height)], ERASER_PX / unit);
    };
    step(e);
    follow(svg, e, (m) => (m.getCoalescedEvents?.() ?? []).concat(m).forEach(step), () => {
      this.live?.remove();
      this.live = null;
      gesture.end();
    });
  };
}

function place(path: SVGPathElement, { x, y, scale }: Fit) {
  path.setAttribute('transform', `translate(${x} ${y}) scale(${scale})`);
}

const least = (list: number[]) => list.reduce((a, b) => Math.min(a, b), Infinity);

/** Ký tự đầu của khối chứa `el` trong file. */
const blockStart = (el: Element) => sourceOf(el.closest('[data-sourcepos]'))?.[0] ?? 0;
