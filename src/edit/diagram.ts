/**
 * Sơ đồ (US-52): các khối, dây nối, và nhánh ý. Đây là phần tính toán, không đụng tới màn hình.
 * Tọa độ là tâm của khối, đơn vị px ở cỡ 100%.
 */

/** Thiết bị: tên, hình trong khung 24 × 24, màu hình. */
export const DEVICES = {
  internet: { label: 'Internet', icon: 'M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 9.3 4.4 4.4 0 0 0 7 18z', color: '#2f6fb0' },
  firewall: { label: 'Firewall', icon: 'M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M6 9.7v4.6M12 9.7v4.6M18 9.7v4.6M9 14.3V19M15 14.3V19', color: '#c2410c' },
  router: { label: 'Router', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM7 10h9m-2.5-2.5L16 10l-2.5 2.5M17 14H8m2.5 2.5L8 14l2.5-2.5', color: '#2f6fb0' },
  switch: { label: 'Switch', icon: 'M3 8h18v8H3zM6.5 12h.01M9.5 12h.01M12.5 12h.01M15.5 12h.01M18 12h.01', color: '#2f6fb0' },
  server: { label: 'Server', icon: 'M4 4h16v7H4zM4 13h16v7H4zM8 7.5h.01M8 16.5h.01', color: '#2e7d5b' },
  container: { label: 'VM, container', icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9', color: '#2e7d5b' },
  storage: { label: 'NAS, database', icon: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3', color: '#7c4dba' },
  computer: { label: 'Máy tính', icon: 'M3 4h18v12H3zM8 20h8M12 16v4', color: '#6f675d' },
  wifi: { label: 'Wi-Fi', icon: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01', color: '#2f6fb0' },
} as const;

export type Device = keyof typeof DEVICES;
/** Ngoài thiết bị còn có Ô ý, để làm sơ đồ tư duy, và Ghi chú. */
export type BlockKind = Device | 'idea' | 'note';

export type Block = {
  id: number;
  kind: BlockKind;
  x: number;
  y: number;
  text: string;
  /** Dòng phụ của thiết bị, ví dụ địa chỉ IP. */
  note?: string;
};
export type Wire = { from: number; to: number; label?: string; dash?: boolean; arrow?: boolean };
export type Diagram = { nodes: Block[]; edges: Wire[] };

export const EMPTY: Diagram = { nodes: [], edges: [] };

/** Font có sẵn của hệ điều hành: file .svg xem như ảnh thì không dùng được font của app. */
export const FONT = "'Segoe UI', system-ui, sans-serif";
const TEXT = { title: `600 14px ${FONT}`, sub: `12.5px ${FONT}`, idea: `500 14.5px ${FONT}`, root: `700 17px ${FONT}`, note: `14px ${FONT}` };

const LINE = 20;
const NOTE_WIDTH = 220;
const BRANCH_GAP = 56;
const SIBLING_GAP = 12;

let canvas: CanvasRenderingContext2D | null | undefined;
function widthOf(text: string, font: string): number {
  canvas ??= document.createElement('canvas').getContext('2d');
  if (!canvas) return text.length * 8;
  canvas.font = font;
  return canvas.measureText(text).width;
}
export const labelWidth = (text: string) => widthOf(text, TEXT.sub) + 14;

/** Chia chữ của Ghi chú thành từng dòng. */
export function noteLines(text: string): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    for (const word of paragraph.split(' ')) {
      const longer = line ? `${line} ${word}` : word;
      if (line && widthOf(longer, TEXT.note) > NOTE_WIDTH - 24) {
        lines.push(line);
        line = word;
      } else line = longer;
    }
    return [...lines, line];
  });
}

const find = (d: Diagram, id: number) => d.nodes.find((n) => n.id === id);

/** Ô ý không phải nhánh của Ô ý nào. */
export function isRoot(d: Diagram, n: Block): boolean {
  return n.kind === 'idea' && !d.edges.some((e) => e.to === n.id && find(d, e.from)?.kind === 'idea');
}

export type Size = { w: number; h: number };
export function sizeOf(d: Diagram, n: Block): Size {
  if (n.kind === 'note') return { w: NOTE_WIDTH, h: Math.max(48, 22 + noteLines(n.text).length * LINE) };
  if (n.kind === 'idea') {
    const root = isRoot(d, n);
    return { w: Math.max(root ? 120 : 64, widthOf(n.text, root ? TEXT.root : TEXT.idea) + (root ? 44 : 30)), h: root ? 50 : 38 };
  }
  return { w: Math.max(150, 64 + Math.max(widthOf(n.text, TEXT.title), widthOf(n.note ?? '', TEXT.sub))), h: n.note ? 58 : 46 };
}

type Point = { x: number; y: number };

/** Điểm trên đường từ tâm `a` tới `b`, cách mép khối `a` `gap` px. */
function edgeOf(a: Point, size: Size, b: Point, gap: number): Point {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  if (!dx && !dy) return a;
  const t = Math.min((size.w / 2 + gap) / Math.abs(dx || 1e-9), (size.h / 2 + gap) / Math.abs(dy || 1e-9), 1);
  return { x: a.x + dx * t, y: a.y + dy * t };
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Đường vẽ của dây, chỗ đặt nhãn, và đầu mũi tên. */
export function wirePath(d: Diagram, e: Wire): { path: string; middle: Point; arrow: string | null } | null {
  const [a, b] = [find(d, e.from), find(d, e.to)];
  if (!a || !b) return null;
  const [sa, sb] = [sizeOf(d, a), sizeOf(d, b)];
  if (a.kind === 'idea' && b.kind === 'idea') {
    const dir = b.x >= a.x ? 1 : -1;
    const [x1, x2] = [round(a.x + (dir * sa.w) / 2), round(b.x - (dir * sb.w) / 2)];
    const cx = round((x1 + x2) / 2);
    return { path: `M${x1} ${a.y}C${cx} ${a.y} ${cx} ${b.y} ${x2} ${b.y}`, middle: { x: cx, y: (a.y + b.y) / 2 }, arrow: e.arrow ? head({ x: x2, y: b.y }, dir, 0) : null };
  }
  const [u, v] = [edgeOf(a, sa, b, 4), edgeOf(b, sb, a, 4)];
  const length = Math.hypot(v.x - u.x, v.y - u.y) || 1;
  const [ux, uy] = [(v.x - u.x) / length, (v.y - u.y) / length];
  return {
    path: `M${round(u.x)} ${round(u.y)}L${round(v.x)} ${round(v.y)}`,
    middle: { x: (u.x + v.x) / 2, y: (u.y + v.y) / 2 },
    arrow: e.arrow ? head(v, ux, uy) : null,
  };
}

/** Đầu mũi tên có mũi ở `at`, chỉ theo hướng đơn vị (`ux`, `uy`). */
function head(at: Point, ux: number, uy: number): string {
  const [bx, by] = [at.x - ux * 11, at.y - uy * 11];
  return `M${round(at.x)} ${round(at.y)}L${round(bx - uy * 5)} ${round(by + ux * 5)}L${round(bx + uy * 5)} ${round(by - ux * 5)}z`;
}

/** Khung chứa mọi khối: trái, trên, rộng, cao. */
export function bounds(d: Diagram): { x: number; y: number; w: number; h: number } {
  if (!d.nodes.length) return { x: -200, y: -100, w: 400, h: 200 };
  const boxes = d.nodes.map((n) => ({ n, s: sizeOf(d, n) }));
  const [x, y] = [Math.min(...boxes.map(({ n, s }) => n.x - s.w / 2)), Math.min(...boxes.map(({ n, s }) => n.y - s.h / 2))];
  return { x, y, w: Math.max(...boxes.map(({ n, s }) => n.x + s.w / 2)) - x, h: Math.max(...boxes.map(({ n, s }) => n.y + s.h / 2)) - y };
}

/** Các Ô ý nằm dưới `id`, không kể chính nó. */
function branchesOf(d: Diagram, id: number): Set<number> {
  const found = new Set<number>();
  const walk = (from: number) => {
    for (const e of d.edges) {
      if (e.from !== from || e.to === id || found.has(e.to) || find(d, e.to)?.kind !== 'idea') continue;
      found.add(e.to);
      walk(e.to);
    }
  };
  if (find(d, id)?.kind === 'idea') walk(id);
  return found;
}

/**
 * Xếp lại nhánh của mọi Ô ý gốc cho khỏi chồng nhau. Ô gốc đứng yên; nhánh nằm bên trái hay phải là theo chỗ của nó so với
 * ô gốc, thứ tự trên dưới cũng vậy, nên kéo một nhánh sang chỗ khác là đổi bên, đổi thứ tự.
 */
export function arrange(d: Diagram): Diagram {
  const at = new Map(d.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  const seen = new Set<number>();
  type Tree = { node: Block; size: Size; height: number; kids: Tree[] };
  const grow = (node: Block): Tree => {
    seen.add(node.id);
    const below = d.edges.filter((e) => e.from === node.id).map((e) => find(d, e.to));
    const kids = below.filter((n): n is Block => {
      if (n?.kind !== 'idea' || seen.has(n.id)) return false;
      seen.add(n.id);
      return true;
    });
    const grown = kids.sort((a, b) => a.y - b.y).map(grow);
    const size = sizeOf(d, node);
    return { node, size, kids: grown, height: Math.max(size.h, stack(grown)) };
  };
  const stack = (kids: Tree[]) => kids.reduce((sum, k) => sum + k.height, 0) + SIBLING_GAP * Math.max(0, kids.length - 1);
  const place = (parent: Tree, kids: Tree[], dir: 1 | -1) => {
    const from = at.get(parent.node.id)!;
    let y = from.y - stack(kids) / 2;
    for (const k of kids) {
      at.set(k.node.id, { x: Math.round(from.x + dir * (parent.size.w / 2 + BRANCH_GAP + k.size.w / 2)), y: Math.round(y + k.height / 2) });
      y += k.height + SIBLING_GAP;
      place(k, k.kids, dir);
    }
  };
  for (const n of d.nodes) {
    if (!isRoot(d, n)) continue;
    const tree = grow(n);
    place(tree, tree.kids.filter((k) => k.node.x >= n.x), 1);
    place(tree, tree.kids.filter((k) => k.node.x < n.x), -1);
  }
  return { ...d, nodes: d.nodes.map((n) => ({ ...n, ...at.get(n.id)! })) };
}

const nextId = (d: Diagram) => Math.max(0, ...d.nodes.map((n) => n.id)) + 1;

/** Thêm một khối gần (`x`, `y`), né chỗ đã có khối. Trả về Sơ đồ mới và mã của khối. */
export function addBlock(d: Diagram, kind: BlockKind, x: number, y: number): [Diagram, number] {
  const id = nextId(d);
  let [px, py] = [Math.round(x), Math.round(y)];
  while (d.nodes.some((n) => Math.abs(n.x - px) < 24 && Math.abs(n.y - py) < 24)) [px, py] = [px + 32, py + 64];
  const text = kind === 'idea' ? 'Ý mới' : kind === 'note' ? 'Ghi chú' : DEVICES[kind].label;
  return [{ ...d, nodes: [...d.nodes, { id, kind, x: px, y: py, text }] }, id];
}

/** Thêm một khối nối với `id`: Ô ý thì thêm nhánh, thiết bị thì thêm một cái cùng loại ở dưới. */
export function addChild(d: Diagram, id: number, left = false): [Diagram, number] {
  const parent = find(d, id)!;
  const kids = d.edges.filter((e) => e.from === id).map((e) => find(d, e.to)).filter((n) => n !== undefined);
  if (parent.kind === 'idea' || parent.kind === 'note') {
    const root = isRoot(d, parent) || parent.kind === 'note';
    // Nhánh của một nhánh thì luôn đi tiếp về phía đang đi.
    const above = d.edges.map((e) => (e.to === id ? find(d, e.from) : undefined)).find((n) => n?.kind === 'idea');
    const dir = root ? (left ? -1 : 1) : above && parent.x < above.x ? -1 : 1;
    const y = Math.max(parent.y, ...kids.map((k) => k.y + 1));
    const child: Block = { id: nextId(d), kind: 'idea', x: parent.x + dir * 200, y, text: 'Ý mới' };
    return [arrange({ nodes: [...d.nodes, child], edges: [...d.edges, { from: id, to: child.id }] }), child.id];
  }
  const last = kids.at(-1);
  const [next, child] = addBlock(d, parent.kind, last ? last.x + sizeOf(d, last).w + 40 : parent.x, last ? last.y : parent.y + 140);
  return [{ ...next, edges: [...next.edges, { from: id, to: child }] }, child];
}

/** Nối hai khối. `null` khi đã nối rồi. */
export function connect(d: Diagram, from: number, to: number): Diagram | null {
  const joined = d.edges.some((e) => (e.from === from && e.to === to) || (e.from === to && e.to === from));
  return from === to || joined ? null : arrange({ ...d, edges: [...d.edges, { from, to }] });
}

/** Bỏ một khối, kèm các nhánh của nó. */
export function removeBlock(d: Diagram, id: number): Diagram {
  const gone = branchesOf(d, id).add(id);
  return arrange({ nodes: d.nodes.filter((n) => !gone.has(n.id)), edges: d.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to)) });
}

/** Dời một khối đi (`dx`, `dy`), các nhánh đi theo. */
export function moveBlock(d: Diagram, id: number, dx: number, dy: number): Diagram {
  const moved = branchesOf(d, id).add(id);
  return { ...d, nodes: d.nodes.map((n) => (moved.has(n.id) ? { ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy) } : n)) };
}

export const changeBlock = (d: Diagram, id: number, change: Partial<Block>): Diagram =>
  arrange({ ...d, nodes: d.nodes.map((n) => (n.id === id ? { ...n, ...change } : n)) });
export const changeWire = (d: Diagram, index: number, change: Partial<Wire>): Diagram => ({
  ...d,
  edges: d.edges.map((e, i) => (i === index ? { ...e, ...change } : e)),
});

/** Sơ đồ đang sửa và các bước lùi, tiến. */
export class DiagramHistory {
  now: Diagram;
  private past: Diagram[] = [];
  private future: Diagram[] = [];
  /** Các lần đổi liền nhau cùng `step` thì lùi một lần: gõ một ô chữ, kéo một khối. */
  private step: string | null = null;
  private readonly onChange: () => void;

  constructor(start: Diagram, onChange: () => void) {
    this.now = start;
    this.onChange = onChange;
  }

  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }

  change(next: Diagram, step: string | null = null) {
    if (step === null || step !== this.step) this.past = [...this.past.slice(-199), this.now];
    this.step = step;
    this.future = [];
    this.now = next;
    this.onChange();
  }

  undo() {
    const last = this.past.pop();
    if (last) this.go(last, this.future);
  }
  redo() {
    const next = this.future.pop();
    if (next) this.go(next, this.past);
  }

  private go(to: Diagram, other: Diagram[]) {
    other.push(this.now);
    this.step = null;
    this.now = to;
    this.onChange();
  }
}

/** Thẻ chứa dữ liệu trong file .svg. Rust cũng tìm thẻ này, xem `services/diagram.rs`. */
export const DATA_ID = 'bookstore-so-do';
export const toData = (d: Diagram) => JSON.stringify({ version: 1, ...d });

/** Sơ đồ nằm trong một file .svg. `null` là ảnh khác, hoặc dữ liệu đã hỏng. */
export function fromSvg(svg: string): Diagram | null {
  const data = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector(`metadata[id="${DATA_ID}"]`)?.textContent;
  if (!data) return null;
  try {
    const raw = JSON.parse(data) as { nodes: Block[]; edges: Wire[] };
    const isText = (v: unknown) => v === undefined || typeof v === 'string';
    const ids = new Set(raw.nodes.map((n) => n.id));
    const known = (k: string) => k === 'idea' || k === 'note' || Object.hasOwn(DEVICES, k);
    const ok =
      ids.size === raw.nodes.length &&
      raw.nodes.every((n) => [n.id, n.x, n.y].every(Number.isFinite) && known(n.kind) && typeof n.text === 'string' && isText(n.note)) &&
      raw.edges.every((e) => ids.has(e.from) && ids.has(e.to) && isText(e.label));
    return ok ? { nodes: raw.nodes, edges: raw.edges } : null;
  } catch {
    return null;
  }
}
