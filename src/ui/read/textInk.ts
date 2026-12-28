/**
 * Nét bút trên Tài liệu đọc theo chữ (US-53). Mỗi nét bám vào đoạn chữ, hoặc ảnh, nằm ngay dưới nó: điểm của nét tính từ
 * góc trên bên trái chỗ bám, theo cỡ chữ. Đổi cỡ chữ hay bề rộng cửa sổ thì tìm lại chỗ bám rồi đặt nét vào đó.
 * Vẽ trên một lớp SVG nằm đè lên Khung đọc, nên không đụng tới nội dung của Tài liệu. Màn hình Viết dùng chung lớp này,
 * chỉ khác cách tìm chỗ bám (`Sheet`), xem `padInk.ts`.
 *
 * Lớp này phủ cả hai bên lề, tới mép vùng cuộn. Nét ở lề bám vào đầu đoạn văn ngang với nó, nên chữ xuống dòng khác thì nét
 * không chạy ngang. Các nét vẽ gần nhau ở chỗ trống bám chung một chỗ, nên một hình nhiều nét không bị rời ra. Cửa sổ hẹp
 * lại thì nét ở lề nằm ngoài vùng cuộn, kéo ngang là thấy.
 */
import type { Anchor, Pen, Stroke } from '../commands';
import { firstBox, holds, PictureFrame, pictureShape, type Box } from './pictureFrame';
import { clampAway, ERASER_PX, follow, Gesture, MAX_AWAY, pathOf, PEN_COLOR, PEN_WIDTH, type Canvas, type Strokes, type Tool } from './ink';
import { locateIn, nearest, passageIn, sourceOf, squeeze, type TextIndex } from './passages';
import { BLOCKS, type TextPositions } from './textPositions';

const SVG = 'http://www.w3.org/2000/svg';
/** Một cỡ chữ là bấy nhiêu đơn vị, để bút dày bằng bút trên Trang. */
export const TEXT_UNITS = 220;
/** Số chữ để nhận ra chỗ bám. Chưa đủ để phân biệt với đoạn giống nó thì lấy dài hơn. */
export const QUOTES = [40, 160, 640];
/** Đoạn ngắn nhất còn dùng để tìm lại. Bằng `SHORTEST` trong `services/strokes.rs`. */
const SHORTEST = 8;
/** Chừa thêm bấy nhiêu px dưới nét thấp nhất. */
const BELOW = 24;
/** Vẽ được cao hơn mép trên tờ giấy bấy nhiêu px, bằng lề của vùng cuộn. */
const ABOVE = 24;
/** Nét cách chữ hơn bấy nhiêu cỡ chữ là vẽ ở chỗ trống. */
const FREE = 0.8;
/** Hai nét ở chỗ trống cách nhau không quá bấy nhiêu cỡ chữ thì coi là cùng một hình. */
const TOGETHER = 2.5;
/** Kéo ngang tới nét xa nhất thì còn thừa bấy nhiêu px. */
const EDGE = 16;
/** Nét ở lề bám vào đầu đoạn văn, trừ khi đầu đoạn ở xa hơn bấy nhiêu px. */
export const FAR = 3000;

/**
 * Chỗ bám cho một nét vừa vẽ. `imageWidth` là bề ngang ảnh theo px, `null` khi bám vào chữ. `gap` là khoảng cách từ nét tới chữ
 * hay ảnh gần nhất.
 */
export type Near<Spot> = { spot: Spot; anchor: Anchor; imageWidth: number | null; gap: number };

/** Phần vẽ được của tờ giấy, tính bằng px. */
export type Ground = {
  /** Gốc tọa độ nằm dưới mép trên tờ giấy bấy nhiêu. */
  top: number;
  /** Vẽ được cao hơn gốc tọa độ bấy nhiêu. */
  above: number;
  width: number;
  height: number;
};

/** Tờ giấy đang vẽ lên. `Spot` là chỗ bám đã tìm thấy. Mọi tọa độ tính bằng px từ mép trái tờ giấy và `Ground.top`. */
export interface Sheet<Spot> {
  /** Đổi thì tìm lại mọi chỗ bám. */
  readonly key: object;
  ground(): Ground;
  find(a: Anchor): Spot | null;
  /** Góc trên bên trái chỗ bám. `null` khi nó đang bị ẩn. */
  box(spot: Spot): { x: number; y: number; width: number } | null;
  /** `block` là bám vào đầu đoạn văn thay vì đúng chữ ở cạnh, dùng cho Ảnh dán: chữ xuống dòng khác thì ảnh không chạy ngang. */
  nearest(x: number, y: number, block?: boolean): Near<Spot>;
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

type Bounds = Box;
/** Góc trên bên trái chỗ bám, và một đơn vị của nét dài mấy px. */
type Fit = { x: number; y: number; scale: number };
type Drawn<Spot> = { path: SVGElement; spot: Spot | null; fit: Fit | null; /** Khung bao, theo đơn vị của nét. */ bounds: Bounds };

/** Khoảng cách từ một điểm tới một khung, 0 khi nằm trong. */
export const gapTo = (r: Bounds, x: number, y: number) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));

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

  ground(): Ground {
    const frame = this.shown.doc.defaultView?.frameElement as HTMLElement | null;
    // Tài liệu ngắn thì phần giấy trống bên dưới cũng vẽ được.
    return { top: 0, above: ABOVE, width: frame?.offsetWidth ?? 0, height: Math.max(frame?.offsetHeight ?? 0, frame?.parentElement?.clientHeight ?? 0) };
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

  nearest(x: number, y: number, block = false): Near<Range | Element> {
    const { doc, map, index, base } = this.shown;
    for (const img of doc.images) {
      const r = img.getBoundingClientRect();
      if (r.width < 1 || x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      return { spot: img, anchor: { char_offset: blockStart(img), quote: imageKey(img, base), image_width: null }, imageWidth: r.width, gap: 0 };
    }
    const words = index();
    let at = words.wordNear(x, y);
    if (at === null) return { spot: doc.body, anchor: { char_offset: 0, quote: '', image_width: null }, imageWidth: null, gap: Infinity };
    const gap = gapTo(words.wordBox(at), x, y);
    if (gap > 0 && (block || beside(doc.body, x))) {
      // Ảnh ở bên phải danh sách thì theo dòng ngang với nó, không theo đoạn văn dài ở dưới dù chữ đoạn đó gần hơn.
      const side = block ? (words.wordNear(columnOf(doc.body).left, y) ?? at) : at;
      const near = words.nodeAt(side).parentElement?.closest(BLOCKS);
      const first = near && words.extent(near)?.[0];
      if (first != null && Math.abs(words.wordBox(first).top - y) < FAR) at = first;
    }
    let found: Near<Range> | null = null;
    for (const size of QUOTES) {
      const range = words.range(at, words.text.slice(at, at + size));
      const passage = passageIn(doc.body, words, range)!;
      found = { spot: range, anchor: { char_offset: passage.position.char_offset ?? 0, quote: passage.quote, image_width: null }, imageWidth: null, gap };
      // Mở lại mà tìm ra đúng chỗ này thì đủ.
      const again = locateIn(words, map, passage);
      if (again?.startContainer === range.startContainer && again.startOffset === range.startOffset) break;
    }
    return found!;
  }
}

/** `x` nằm ngoài cột chữ `column`, tức là ở lề. */
export function beside(column: HTMLElement, x: number): boolean {
  const { left, right } = columnOf(column);
  return x < left || x > right;
}

/** Hai mép của cột chữ, không kể lề của nó. */
export function columnOf(column: HTMLElement): { left: number; right: number } {
  const r = column.getBoundingClientRect();
  const { paddingLeft, paddingRight } = column.ownerDocument.defaultView!.getComputedStyle(column);
  return { left: r.left + parseFloat(paddingLeft), right: r.right - parseFloat(paddingRight) };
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
  private readonly frame: PictureFrame;
  /** Vùng cuộn chứa tờ giấy. */
  private readonly scroller: HTMLElement | null;
  private readonly resize = new ResizeObserver(() => this.sheet && this.fitLayer());
  /** Các nét đang hiện ra xa nhất tới đâu, theo px. */
  private reach = { left: 0, right: 0 };
  /** Mọi thứ trong vùng cuộn đang dời sang phải bấy nhiêu px, để kéo ngang thấy được nét ở lề trái. */
  private shift = 0;

  /** `onBottom` nhận chỗ thấp nhất cần có để thấy đủ các nét, 0 khi không có nét nào. */
  constructor(svg: SVGSVGElement, ink: Strokes, onBottom: (bottom: number) => void) {
    this.svg = svg;
    this.ink = ink;
    this.onBottom = onBottom;
    this.scroller = svg.closest<HTMLElement>('.scroll');
    // Lề rộng hẹp theo vùng cuộn, kể cả khi tờ giấy không đổi cỡ.
    if (this.scroller) this.resize.observe(this.scroller);
    svg.addEventListener('pointerdown', this.onPointerDown);
    this.frame = new PictureFrame(svg.parentElement!, {
      boxOf: (s) => {
        const d = this.drawn.get(s);
        const box = d && boxOf(d);
        return box ? shiftBox(box, this.corner()) : null;
      },
      move: (s, to) => this.movePicture(s, to),
      remove: (s) => this.ink.erase(s, []),
    });
  }

  destroy() {
    this.frame.close();
    this.resize.disconnect();
    this.moveBy(0);
    this.svg.removeEventListener('pointerdown', this.onPointerDown);
    this.svg.replaceChildren();
  }

  setTool(tool: Tool | null) {
    this.tool = tool;
    this.svg.classList.toggle('inking', tool !== null);
    this.svg.classList.toggle('erasing', tool === 'eraser');
    if (tool) this.frame.close();
  }

  /** Nội dung vừa nạp xong, đổi cỡ, hay đổi cỡ chữ. */
  layout(sheet: Sheet<Spot>, fontSize: number) {
    if (this.sheet?.key !== sheet.key) this.drawn.clear();
    this.sheet = sheet;
    this.fontSize = fontSize;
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
      if (!d) this.drawn.set(s, (d = this.make(s, this.sheet.find(s.anchor!), null)));
      if (!d.fit && d.spot && (d.fit = this.fit(d.spot, s.anchor!))) place(d.path, d.fit);
    }
    // Ảnh dán nằm dưới các nét, để vẽ đè lên được.
    const [pictures, pens] = [true, false].map((is) => [...this.drawn].filter(([s, d]) => d.fit && !!s.picture === is).map(([, d]) => d));
    const shown = [...pictures, ...pens];
    this.svg.replaceChildren(...shown.map((d) => d.path), ...(this.live ? [this.live] : []));
    const boxes = shown.map((d) => boxOf(d)!);
    this.reach = { left: least(boxes.map((b) => b.left)), right: most(boxes.map((b) => b.right)) };
    this.onBottom(Math.max(0, most(boxes.map((b) => b.bottom)) + BELOW));
    this.fitLayer();
    this.frame.refresh();
  }

  /** Số nét không còn tìm được chỗ bám trong bản này. */
  get lost(): number {
    return [...this.drawn.values()].filter((d) => !d.spot).length;
  }

  /** Một đơn vị của nét dài mấy px, ở cỡ chữ đang xem. */
  private get unit(): number {
    return this.fontSize / TEXT_UNITS;
  }

  /** Phủ tờ giấy, hai bên lề, và mọi nét nằm ngoài vùng đang thấy. */
  private fitLayer() {
    const { svg, reach } = this;
    const { top, above, width, height } = this.sheet!.ground();
    const room = this.room();
    // Bề dày nét và làm tròn không đáng để phải kéo ngang.
    const shift = reach.left < -room.left - 2 ? Math.ceil(-reach.left - room.left + EDGE) : 0;
    const left = room.left + shift;
    const right = Math.max(width, room.right, reach.right > room.right + 2 ? Math.ceil(reach.right + EDGE) : 0);
    const size = [left + right, above + height];
    svg.style.left = `${-left}px`;
    svg.style.top = `${top - above}px`;
    svg.setAttribute('width', String(size[0]));
    svg.setAttribute('height', String(size[1]));
    svg.setAttribute('viewBox', `${-left} ${-above} ${size[0]} ${size[1]}`);
    this.moveBy(shift);
  }

  /** Khi chưa kéo ngang: từ mép trái tờ giấy sang trái, sang phải, còn thấy được bao nhiêu px. */
  private room(): { left: number; right: number } {
    const [box, paper] = [this.scroller, this.svg.parentElement];
    if (!box || !paper) return { left: 0, right: 0 };
    const left = paper.getBoundingClientRect().left + paper.clientLeft - box.getBoundingClientRect().left - box.clientLeft + box.scrollLeft - this.shift;
    return { left: Math.max(0, Math.floor(left)), right: Math.floor(box.clientWidth - left) };
  }

  /** Dời mọi thứ sang phải rồi kéo ngang theo, nên chữ đứng yên. */
  private moveBy(shift: number) {
    const { scroller } = this;
    if (!scroller || shift === this.shift) return;
    const by = shift - this.shift;
    this.shift = shift;
    scroller.classList.toggle('ink-wide', shift > 0);
    scroller.style.setProperty('--ink-shift', `${shift}px`);
    scroller.scrollLeft += by;
  }

  private fit(spot: Spot, a: Pick<Anchor, 'image_width'>): Fit | null {
    const b = this.sheet!.box(spot);
    return b && { x: b.x, y: b.y, scale: a.image_width !== null && b.width ? b.width / a.image_width : this.unit };
  }

  private make(s: Stroke, spot: Spot | null, fit: Fit | null): Drawn<Spot> {
    const bounds = boundsOf(s.points);
    if (s.picture) return { path: pictureShape(s), spot, fit, bounds };
    bounds.bottom += PEN_WIDTH[s.color] / 2;
    return { path: this.pathFor(s.color, s.points), spot, fit, bounds };
  }

  private pathFor(color: Pen, points: number[]): SVGPathElement {
    const path = document.createElementNS(SVG, 'path');
    path.classList.add(color);
    path.setAttribute('stroke', PEN_COLOR[color]);
    path.setAttribute('stroke-width', String(PEN_WIDTH[color]));
    path.setAttribute('d', pathOf(points));
    return path;
  }

  /** Chỗ bám cho một nét vừa vẽ, `bounds` tính bằng px từ góc trang. `moving` là Ảnh dán đang dời cùng các nét trên nó. */
  private anchorFor(bounds: Bounds, picture = false, moving: Stroke[] = []): { spot: Spot; anchor: Anchor } {
    const { unit, fontSize } = this;
    const { left, top, right, bottom } = bounds;
    const x = (left + right) / 2;
    // Nét gạch chân nằm dưới chữ, có khi gần dòng sau hơn: tính nó thuộc dòng ở trên.
    const y = (top + bottom) / 2 - (bottom - top < fontSize * 0.6 ? fontSize * 0.4 : 0);
    const { spot, anchor, imageWidth, gap } = this.sheet!.nearest(x, y, picture);
    const same = gap > fontSize * FREE ? this.together(bounds, moving) : null;
    if (same) return same;
    if (imageWidth !== null) anchor.image_width = Math.max(1, Math.round(imageWidth / unit));
    return { spot, anchor };
  }

  /** Chỗ bám của nét đang hiện ở ngay cạnh khung `b`. */
  private together(b: Bounds, except: Stroke[]): { spot: Spot; anchor: Anchor } | null {
    let best = { away: this.fontSize * TOGETHER, found: null as { spot: Spot; anchor: Anchor } | null };
    for (const [s, d] of this.drawn) {
      const { anchor } = s;
      const o = boxOf(d);
      if (!o || !d.spot || !anchor || except.includes(s)) continue;
      const away = Math.hypot(Math.max(o.left - b.right, 0, b.left - o.right), Math.max(o.top - b.bottom, 0, b.top - o.bottom));
      const { x, y, scale } = d.fit!;
      const far = Math.max(x - b.left, b.right - x, y - b.top, b.bottom - y) / scale;
      if (away <= best.away && far < MAX_AWAY) best = { away, found: { spot: d.spot, anchor } };
    }
    return best.found;
  }

  private add(color: Pen, points: number[]) {
    const { unit } = this;
    const { spot, anchor } = this.anchorFor(boundsOf(points.map((v) => v * unit)));
    const fit = this.fit(spot, anchor) ?? { x: 0, y: 0, scale: unit };
    const near = points.map((v, i) => clampAway((v * unit - (i % 2 ? fit.y : fit.x)) / fit.scale));
    const stroke: Stroke = { id: 0, page_no: null, anchor, color, points: near };
    this.know(stroke, spot, fit);
    this.ink.draw(stroke);
  }

  /** Nét sắp thêm đã biết chỗ bám, khỏi tìm lại. */
  private know(stroke: Stroke, spot: Spot, fit: Fit) {
    const made = this.make(stroke, spot, fit);
    place(made.path, fit);
    this.drawn.set(stroke, made);
  }

  /** Góc trên bên trái tờ giấy, theo cửa sổ. */
  private corner(): { x: number; y: number } {
    const r = this.svg.getBoundingClientRect();
    const { x, y } = this.svg.viewBox.baseVal;
    return { x: r.left - x, y: r.top - y };
  }

  /** Dán một ảnh cỡ `width` × `height` vào chỗ `at` theo cửa sổ, rồi chọn nó (US-54). */
  addPicture(hash: string, width: number, height: number, at: { x: number; y: number }) {
    if (!this.sheet) return;
    const area = (this.scroller ?? document.documentElement).getBoundingClientRect();
    const box = shiftBox(firstBox(width, height, at, area), this.corner(), -1);
    const { spot, anchor } = this.anchorFor(box, true);
    const fit = this.fit(spot, anchor) ?? { x: 0, y: 0, scale: this.unit };
    const stroke: Stroke = { id: 0, page_no: null, anchor, color: 'black', points: pointsIn(box, fit), picture: hash };
    this.know(stroke, spot, fit);
    this.ink.draw(stroke);
    this.frame.select(stroke);
  }

  /** Dời ảnh tới khung `to` theo cửa sổ. Các nét vẽ trên ảnh đi theo. */
  private movePicture(picture: Stroke, to: Box): Stroke {
    const from = boxOf(this.drawn.get(picture)!)!;
    const box = shiftBox(to, this.corner(), -1);
    const on = [...this.drawn].filter(([s, d]) => !s.picture && d.fit && holds(from, boxOf(d)!)).map(([s]) => s);
    const { spot, anchor } = this.anchorFor(box, true, [picture, ...on]);
    const fit = this.fit(spot, anchor) ?? { x: 0, y: 0, scale: this.unit };
    const grow = (box.right - box.left) / (from.right - from.left);
    const moved = on.map((s): Stroke => {
      const was = this.drawn.get(s)!.fit!;
      const points = s.points.map((v, i) => {
        const [old, now, start] = i % 2 ? [from.top, box.top, was.y] : [from.left, box.left, was.x];
        return clampAway((now + (start + v * was.scale - old) * grow - (i % 2 ? fit.y : fit.x)) / fit.scale);
      });
      return { ...s, id: 0, anchor, points };
    });
    const next: Stroke = { ...picture, id: 0, anchor, points: pointsIn(box, fit) };
    for (const s of [next, ...moved]) this.know(s, spot, fit);
    this.ink.replace([picture, ...on], [next, ...moved]);
    return next;
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    const { tool, sheet, svg, unit } = this;
    if (!tool && e.button === 0) {
      const picture = [...this.drawn].find(([, d]) => d.path === e.target)?.[0];
      if (picture?.picture) return this.frame.press(picture, e);
    }
    if (!tool || !sheet || e.button !== 0 || this.live) return;
    e.preventDefault();
    // Các nét đang hiện, tính từ góc trang, để dò xem tẩy chạm nét nào.
    const flat = new Map<Stroke, Stroke>();
    if (tool === 'eraser') {
      for (const [s, { fit }] of this.drawn) {
        if (fit && !s.picture) flat.set({ ...s, points: s.points.map((v, i) => ((i % 2 ? fit.y : fit.x) + v * fit.scale) / unit) }, s);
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
      const { x, y } = svg.viewBox.baseVal;
      const inside = (v: number, max: number, from: number) => Math.round((Math.max(0, Math.min(max, v)) + from) / unit);
      gesture.step([inside(m.clientX - r.left, r.width, x), inside(m.clientY - r.top, r.height, y)], ERASER_PX / unit);
    };
    step(e);
    follow(svg, e, (m) => (m.getCoalescedEvents?.() ?? []).concat(m).forEach(step), () => {
      this.live?.remove();
      this.live = null;
      gesture.end();
    });
  };
}

function place(path: SVGElement, { x, y, scale }: Fit) {
  path.setAttribute('transform', `translate(${x} ${y}) scale(${scale})`);
}

/** Dời khung đi theo `by`, hay ngược lại khi `sign` là -1. */
const shiftBox = (b: Box, by: { x: number; y: number }, sign = 1): Box => ({
  left: b.left + sign * by.x,
  top: b.top + sign * by.y,
  right: b.right + sign * by.x,
  bottom: b.bottom + sign * by.y,
});

/** Hai góc của khung `b`, tính từ chỗ bám. */
const pointsIn = (b: Box, { x, y, scale }: Fit): number[] => [(b.left - x) / scale, (b.top - y) / scale, (b.right - x) / scale, (b.bottom - y) / scale].map(clampAway);

const least = (list: number[]) => list.reduce((a, b) => Math.min(a, b), Infinity);
const most = (list: number[]) => list.reduce((a, b) => Math.max(a, b), -Infinity);

function boundsOf(points: number[]): Bounds {
  const [xs, ys] = [0, 1].map((k) => points.filter((_, i) => i % 2 === k));
  return { left: least(xs), top: least(ys), right: most(xs), bottom: most(ys) };
}

/** Khung bao của một nét đang hiện, theo px. */
function boxOf({ fit, bounds: b }: Pick<Drawn<unknown>, 'fit' | 'bounds'>): Bounds | null {
  return fit && { left: fit.x + b.left * fit.scale, top: fit.y + b.top * fit.scale, right: fit.x + b.right * fit.scale, bottom: fit.y + b.bottom * fit.scale };
}

/** Ký tự đầu của khối chứa `el` trong file. */
const blockStart = (el: Element) => sourceOf(el.closest('[data-sourcepos]'))?.[0] ?? 0;
