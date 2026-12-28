/**
 * Đoạn tô (US-48): đổi chỗ đang bôi đen thành chữ và vị trí để lưu, rồi tìm lại đúng chữ đó để vẽ. Dùng chung cho
 * Khung đọc và lớp chữ của PDF. So chữ thì bỏ hết khoảng trắng, như `services/highlights.rs`.
 * Vẽ bằng CSS Custom Highlight nên không đụng tới cây DOM, màu nằm ở `::highlight(hl-…)`.
 */
import { BLOCKS, type TextPositions } from './textPositions';
import type { HighlightColor, Position } from '../commands';

/** Một đoạn chữ và chỗ của nó. */
export type Passage = { position: Position; quote: string };

/** Khung chữ nhật tính theo cửa sổ app. */
export type Area = { left: number; top: number; right: number; bottom: number };

const GAPS = 'br,p,div,li,tr,td,th,h1,h2,h3,h4,h5,h6,pre,blockquote,section,dt,dd,hr';
export const squeeze = (s: string) => s.replace(/\s+/g, '');

/** Mọi chữ trong `root` nối liền, kèm đường về từng nút chữ. */
export class TextIndex {
  private readonly nodes: Text[] = [];
  /** Vị trí đầu của từng nút trong `text`. */
  private readonly starts: number[] = [];
  readonly text: string;

  /** `skip` là những phần không phải chữ của bài. */
  constructor(root: Element, skip = 'style, script') {
    const walker = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
    const parts: string[] = [];
    let at = 0;
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const s = squeeze(n.data);
      if (!s || n.parentElement?.closest(skip)) continue;
      this.nodes.push(n);
      this.starts.push(at);
      parts.push(s);
      at += s.length;
    }
    this.text = parts.join('');
  }

  /** Mọi chỗ có đoạn `quote`, là vị trí trong `text`. */
  find(quote: string): number[] {
    const q = squeeze(quote);
    const all: number[] = [];
    if (q) for (let i = this.text.indexOf(q); i >= 0; i = this.text.indexOf(q, i + 1)) all.push(i);
    return all;
  }

  range(at: number, quote: string): Range {
    const range = this.nodes[0].ownerDocument.createRange();
    const [from, a] = this.place(at);
    const [to, b] = this.place(at + squeeze(quote).length - 1);
    range.setStart(from, a);
    range.setEnd(to, b + 1);
    return range;
  }

  /** Vị trí trong `text` của chữ đầu tiên và ngay sau chữ cuối cùng nằm trong `range`. `null` khi không có chữ nào. */
  span(range: Range): [number, number] | null {
    let from = -1;
    let to = -1;
    // Mỗi phép so chỗ tốn theo số khối của Tài liệu, nên tìm nút đầu bằng cách chia đôi.
    let i = 0;
    for (let end = this.nodes.length; i < end; ) {
      const mid = (i + end) >> 1;
      if (range.comparePoint(this.nodes[mid], this.nodes[mid].data.length) < 0) i = mid + 1;
      else end = mid;
    }
    for (; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (range.comparePoint(n, 0) > 0) break;
      const a = n === range.startContainer ? squeeze(n.data.slice(0, range.startOffset)).length : 0;
      const b = squeeze(n === range.endContainer ? n.data.slice(0, range.endOffset) : n.data).length;
      if (b <= a) continue;
      if (from < 0) from = this.starts[i] + a;
      to = this.starts[i] + b;
    }
    return from < 0 ? null : [from, to];
  }

  /** Khoảng của `el` trong `text`. */
  extent(el: Element): [number, number] | null {
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    return this.span(range);
  }

  /** Vị trí trong `text` của từ gần điểm (x, y) nhất, tính theo cửa sổ của nó. Từ cùng dòng được ưu tiên hơn từ ở dòng khác. */
  wordNear(x: number, y: number): number | null {
    if (this.nodes.length === 0) return null;
    const range = this.nodes[0].ownerDocument.createRange();
    const away = (r: DOMRect) =>
      r.width > 0 ? Math.hypot(Math.max(r.left - x, 0, x - r.right), 4 * Math.max(r.top - y, 0, y - r.bottom)) : Infinity;
    const best = { away: Infinity, node: -1, at: 0 };
    /** Khoảng cách nhỏ nhất có thể có của chữ từ `a` tới `b`. */
    const bound = (n: Text, a: number, b: number) => {
      range.setStart(n, a);
      range.setEnd(n, b);
      return away(range.getBoundingClientRect());
    };
    const search = (i: number, a: number, b: number) => {
      const n = this.nodes[i];
      const middle = (a + b) >> 1;
      const gap = b - a > 200 ? n.data.slice(middle, b).search(/\s/) : -1;
      if (gap >= 0) {
        const cut = middle + gap;
        // Chia đôi, phần nào gần hơn thì tìm trước.
        const halves = ([[a, cut], [cut, b]] as const).map(([from, to]) => ({ from, to, d: bound(n, from, to) }));
        for (const { from, to, d } of halves.sort((p, q) => p.d - q.d)) if (d < best.away) search(i, from, to);
        return;
      }
      for (const m of n.data.slice(a, b).matchAll(/\S+/g)) {
        range.setStart(n, a + m.index);
        range.setEnd(n, a + m.index + m[0].length);
        const d = Math.min(...[...range.getClientRects()].map(away));
        if (d < best.away) Object.assign(best, { away: d, node: i, at: a + m.index });
      }
    };
    this.nodes
      .map((n, i) => ({ i, d: bound(n, 0, n.data.length) }))
      .sort((p, q) => p.d - q.d)
      .forEach(({ i, d }) => d < best.away && search(i, 0, this.nodes[i].data.length));
    return best.node < 0 ? null : this.starts[best.node] + squeeze(this.nodes[best.node].data.slice(0, best.at)).length;
  }

  /** Nút chữ và chỗ trong nút của ký tự thứ `at`. */
  place(at: number): [Text, number] {
    let i = this.starts.length - 1;
    while (this.starts[i] > at) i--;
    const { data } = this.nodes[i];
    let left = at - this.starts[i];
    for (let k = 0; k < data.length; k++) if (!/\s/.test(data[k]) && left-- === 0) return [this.nodes[i], k];
    return [this.nodes[i], data.length - 1];
  }

  /** Khung của từ bắt đầu ở ký tự thứ `at`. */
  wordBox(at: number): DOMRect {
    const [node, from] = this.place(at);
    const range = node.ownerDocument.createRange();
    range.setStart(node, from);
    range.setEnd(node, from + /^\S+/.exec(node.data.slice(from))![0].length);
    return range.getBoundingClientRect();
  }

  /** Nút chữ chứa ký tự thứ `at`. */
  nodeAt(at: number): Text {
    return this.place(at)[0];
  }
}

/** Chữ trong `range` để hiện ra: giữa hai khối, hai dòng có một dấu cách. */
export function readText(root: Element, range: Range): string {
  const walker = root.ownerDocument.createTreeWalker(root, 5 /* SHOW_TEXT | SHOW_ELEMENT */);
  let out = '';
  walker.currentNode = range.startContainer;
  for (let n: Node | null = walker.currentNode; n; n = walker.nextNode()) {
    if (range.comparePoint(n, 0) > 0) break;
    if (!range.intersectsNode(n)) continue;
    if (n.nodeType === 1) {
      if ((n as Element).matches(GAPS)) out += ' ';
      continue;
    }
    if (n.parentElement?.closest('style, script')) continue;
    const { data } = n as Text;
    out += data.slice(n === range.startContainer ? range.startOffset : 0, n === range.endContainer ? range.endOffset : data.length);
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Khoảng ký tự của khối trong file. */
export const sourceOf = (el: Element | null): [number, number] | null => {
  const m = /^(\d+)-(\d+)$/.exec(el?.getAttribute('data-sourcepos') ?? '');
  return m && [Number(m[1]), Number(m[2])];
};

/** Đoạn đang bôi đen trong Tài liệu chữ. Vị trí trong khối chia theo số chữ. */
export function passageIn(root: Element, index: TextIndex, range: Range): Passage | null {
  const span = index.span(range);
  if (!span) return null;
  let block = index.nodeAt(span[0]).parentElement?.closest('[data-sourcepos]') ?? null;
  while (block && !block.matches(BLOCKS)) block = block.parentElement?.closest('[data-sourcepos]') ?? null;
  const source = sourceOf(block);
  const extent = block && index.extent(block);
  const char_offset = source && extent ? source[0] + Math.floor(((span[0] - extent[0]) / (extent[1] - extent[0])) * (source[1] - source[0])) : 0;
  return { position: { char_offset }, quote: readText(root, range) };
}

/** Tìm lại một Đoạn tô trong Tài liệu chữ. Có nhiều chỗ giống nhau thì lấy chỗ gần vị trí đã lưu nhất. */
export function locateIn(index: TextIndex, map: TextPositions, { position, quote }: Passage): Range | null {
  const all = index.find(quote);
  if (all.length === 0) return null;
  let near = 0;
  const block = map.blockAt(position.char_offset ?? 0);
  const source = sourceOf(block);
  const extent = block && index.extent(block);
  if (all.length > 1 && source && extent) {
    const part = source[1] > source[0] ? Math.min(1, ((position.char_offset ?? 0) - source[0]) / (source[1] - source[0])) : 0;
    near = extent[0] + part * (extent[1] - extent[0]);
  }
  return index.range(nearest(all, (at) => Math.abs(at - near)), quote);
}

export function nearest<T>(list: T[], distance: (x: T) => number): T {
  return list.reduce((best, x) => (distance(x) < distance(best) ? x : best));
}

/** Khung bao `range`, tính theo cửa sổ app kể cả khi `range` nằm trong Khung đọc. */
export function areaOf(range: Range): Area {
  const r = range.getBoundingClientRect();
  const frame = range.startContainer.ownerDocument?.defaultView?.frameElement?.getBoundingClientRect();
  const [x, y] = [frame?.left ?? 0, frame?.top ?? 0];
  return { left: r.left + x, top: r.top + y, right: r.right + x, bottom: r.bottom + y };
}

const NOTED = 'hl-note';
const COLORS: HighlightColor[] = ['yellow', 'green', 'blue', 'pink'];

/** Các Đoạn tô đang vẽ trong một cửa sổ. */
export class HighlightPaint {
  private readonly win: Window & typeof globalThis;
  private readonly layers = new Map<string, Highlight>();
  private readonly shown = new Map<number, Range>();

  constructor(win: Window) {
    this.win = win as Window & typeof globalThis;
    // happy-dom không có.
    if (!this.win.CSS?.highlights) return;
    for (const name of [...COLORS.map((c) => `hl-${c}`), NOTED]) {
      const layer = new this.win.Highlight();
      this.layers.set(name, layer);
      this.win.CSS.highlights.set(name, layer);
    }
  }

  add(id: number, range: Range, color: HighlightColor, noted: boolean) {
    this.remove(id);
    this.shown.set(id, range);
    this.layers.get(`hl-${color}`)?.add(range);
    if (noted) this.layers.get(NOTED)?.add(range);
  }

  remove(id: number) {
    const range = this.shown.get(id);
    if (!range) return;
    this.shown.delete(id);
    this.layers.forEach((l) => l.delete(range));
  }

  clear() {
    this.shown.clear();
    this.layers.forEach((l) => l.clear());
  }

  get(id: number): Range | undefined {
    return this.shown.get(id);
  }

  /** Đoạn tô nằm dưới điểm này, tính theo cửa sổ của nó. Chồng nhau thì lấy đoạn ngắn nhất. */
  at(x: number, y: number): number | null {
    const hit = [...this.shown].filter(([, range]) =>
      [...range.getClientRects()].some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom),
    );
    return hit.length ? nearest(hit, ([, range]) => range.toString().length)[0] : null;
  }

  close() {
    this.layers.forEach((l, name) => this.win.CSS.highlights.get(name) === l && this.win.CSS.highlights.delete(name));
  }
}
