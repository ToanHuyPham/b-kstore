/**
 * Nét bút trên Trang (US-49). Tọa độ tính theo một phần mười nghìn bề ngang Trang cho cả hai chiều, nên phóng to vẫn
 * đúng chỗ. Vẽ hay tẩy thì hiện ngay, ghi vào Thư viện ở phía sau, lần lượt từng việc.
 */
import { strokeAdd, strokeDelete, strokesList, type Pen, type Stroke } from '../commands';

/** Bề ngang Trang theo đơn vị của điểm. */
export const PAGE_UNITS = 10_000;
/** Nét đi xa Trang, hay xa chỗ bám, nhất. Bằng `MAX_AWAY` trong `services/strokes.rs`. */
export const MAX_AWAY = 100_000;
const MAX_POINTS = 2000;
/** Bỏ điểm nằm gần đường nối hai bên hơn bấy nhiêu: chưa tới một điểm ảnh khi xem vừa khung. */
const TOLERANCE = 6;

export type Tool = Pen | 'eraser';

/** Bề dày nét. Bút dạ to bằng một dòng chữ. */
export const PEN_WIDTH: Record<Pen, number> = { black: 28, red: 28, blue: 28, green: 28, marker: 220 };
/** Giấy của Trang luôn trắng nên màu không đổi theo nền tối. Nét ở ngoài Trang thì đổi, xem `styles.css`. */
export const PEN_COLOR: Record<Pen, string> = { black: '#1f1b16', red: '#d12c1f', blue: '#1d5fd0', green: '#1c8a3a', marker: '#ffd400' };
/** Tẩy chạm nét cách con trỏ tối đa bấy nhiêu px. */
export const ERASER_PX = 8;

/** Đường vẽ của nét, uốn qua điểm giữa của từng đoạn cho mềm. Một điểm thì là một chấm. */
export function pathOf(points: number[]): string {
  const [x, y] = points;
  if (points.length <= 2) return `M${x} ${y}h0`;
  let d = `M${x} ${y}`;
  for (let i = 2; i + 3 < points.length; i += 2) {
    const [cx, cy, nx, ny] = points.slice(i, i + 4);
    d += `Q${cx} ${cy} ${Math.round((cx + nx) / 2)} ${Math.round((cy + ny) / 2)}`;
  }
  return `${d}L${points.at(-2)} ${points.at(-1)}`;
}

/** Khoảng cách từ điểm (x, y) tới đoạn thẳng nối điểm thứ `a` và thứ `b`. */
function distance(points: number[], a: number, b: number, x: number, y: number): number {
  const [ax, ay, bx, by] = [points[a * 2], points[a * 2 + 1], points[b * 2], points[b * 2 + 1]];
  const [dx, dy] = [bx - ax, by - ay];
  const long = dx * dx + dy * dy;
  const t = long ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** Bỏ các điểm thừa (Ramer, Douglas, Peucker). Còn nhiều quá thì bỏ mạnh tay hơn. */
export function simplify(points: number[], tolerance = TOLERANCE): number[] {
  const count = points.length / 2;
  const keep = new Set([0, count - 1]);
  const work: [number, number][] = [[0, count - 1]];
  for (let next = work.pop(); next; next = work.pop()) {
    const [a, b] = next;
    let far = tolerance;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distance(points, a, b, points[i * 2], points[i * 2 + 1]);
      if (d > far) [far, at] = [d, i];
    }
    if (at < 0) continue;
    keep.add(at);
    work.push([a, at], [at, b]);
  }
  if (keep.size > MAX_POINTS) return simplify(points, tolerance * 2);
  return points.filter((_, i) => keep.has(i >> 1));
}

/** Nét có đi qua chỗ cách (x, y) không quá `near` không. */
export function touches(stroke: Stroke, x: number, y: number, near: number): boolean {
  const { points } = stroke;
  const reach = near + PEN_WIDTH[stroke.color] / 2;
  for (let i = 0; i < Math.max(1, points.length / 2 - 1); i++) {
    if (distance(points, i, Math.min(i + 1, points.length / 2 - 1), x, y) <= reach) return true;
  }
  return false;
}

/** Đưa điểm về số nguyên nằm trong Trang cao `height`. */
export const clampPoint = (x: number, y: number, height: number): [number, number] => [
  Math.round(Math.max(0, Math.min(PAGE_UNITS, x))),
  Math.round(Math.max(0, Math.min(height, MAX_AWAY, y))),
];

/** Đưa một tọa độ về số nguyên trong khoảng ghi được. */
export const clampAway = (v: number): number => Math.round(Math.max(-MAX_AWAY, Math.min(MAX_AWAY, v)));

/** Một lần vẽ, các nét vừa tẩy trong một lần kéo, hoặc một Ảnh dán vừa dời cùng các nét nằm trên nó. */
type Step = { added: Stroke } | { erased: Stroke[] } | { old: Stroke[]; now: Stroke[] };

/** Các nét và những bước hoàn tác được. */
export class Strokes {
  protected strokes: Stroke[];
  protected readonly past: Step[] = [];
  /** Trang `page` vừa đổi, `null` là mọi nét, hoặc nét trên chữ. */
  protected readonly onChange: (page: number | null) => void;

  constructor(strokes: Stroke[], onChange: (page: number | null) => void) {
    this.strokes = strokes;
    this.onChange = onChange;
  }

  onPage(page: number): Stroke[] {
    return this.strokes.filter((s) => s.page_no === page);
  }

  /** Các nét trên chữ. */
  onText(): Stroke[] {
    return this.strokes.filter((s) => s.anchor !== null);
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  add(page_no: number, color: Pen, points: number[]) {
    this.draw({ id: 0, page_no, anchor: null, color, points });
  }

  /** Thêm một nét vừa vẽ, chưa có mã. */
  draw(stroke: Stroke) {
    this.past.push({ added: stroke });
    this.put(stroke);
  }

  /** Tẩy một nét. Các nét tẩy trong cùng lần kéo `drag` thì Hoàn tác cùng lúc. */
  erase(stroke: Stroke, drag: Stroke[]) {
    if (drag.length === 0) this.past.push({ erased: drag });
    drag.push(stroke);
    this.take(stroke);
  }

  /** Đổi các nét `old` thành `now`, Hoàn tác một lần là về hết. */
  replace(old: Stroke[], now: Stroke[]) {
    this.past.push({ old, now });
    this.swap(old, now);
  }

  /** Thêm trước, bớt sau: đang ghi mà lỗi thì không mất ảnh. */
  private swap(from: Stroke[], to: Stroke[]) {
    to.forEach((s) => this.put(s));
    from.forEach((s) => this.take(s));
  }

  undo() {
    const step = this.past.pop();
    if (!step) return;
    if ('added' in step) this.take(step.added);
    else if ('old' in step) this.swap(step.now, step.old);
    else step.erased.forEach((s) => this.put(s));
  }

  protected put(stroke: Stroke) {
    this.strokes = [...this.strokes, stroke];
    this.onChange(stroke.page_no);
  }

  protected take(stroke: Stroke) {
    this.strokes = this.strokes.filter((s) => s !== stroke);
    this.onChange(stroke.page_no);
  }
}

/** Các Nét bút của bản đang mở, ghi vào Thư viện. */
export class Ink extends Strokes {
  /** Các việc ghi, nối đuôi nhau, nên tẩy một nét vừa vẽ thì nét đó đã có mã. */
  private work: Promise<unknown> = Promise.resolve();
  private readonly documentId: number;
  private readonly revisionId: number;
  private readonly onError: (message: string) => void;

  constructor(documentId: number, revisionId: number, onChange: (page: number | null) => void, onError: (message: string) => void) {
    super([], onChange);
    this.documentId = documentId;
    this.revisionId = revisionId;
    this.onError = onError;
    this.run(() => this.load());
  }

  protected override put(stroke: Stroke) {
    super.put(stroke);
    this.run(async () => {
      stroke.id = await strokeAdd(this.documentId, this.revisionId, stroke);
    });
  }

  protected override take(stroke: Stroke) {
    super.take(stroke);
    this.run(() => strokeDelete(stroke.id));
  }

  private async load() {
    const saved = await strokesList(this.documentId);
    // Vẽ trước khi đọc xong thì nét đó chưa có mã, nằm trên cùng.
    this.strokes = [...saved, ...this.strokes.filter((s) => s.id === 0)];
    this.onChange(null);
  }

  /** Không ghi được thì báo, rồi hiện lại đúng những gì đang có trong Thư viện. */
  private run(action: () => Promise<unknown>) {
    this.work = this.work.then(action).catch(async (e: { message: string }) => {
      this.onError(e.message);
      this.past.length = 0;
      this.strokes = [];
      await this.load().catch(() => {});
    });
  }
}

/** Theo con trỏ vừa nhấn tới khi thả ra, kể cả khi ra ngoài `root`. */
export function follow(root: Element, e: PointerEvent, onMove: (m: PointerEvent) => void, onEnd: () => void) {
  const mine = (action: (m: PointerEvent) => void) => (m: Event) => (m as PointerEvent).pointerId === e.pointerId && action(m as PointerEvent);
  const move = mine(onMove);
  const end = mine(() => {
    root.removeEventListener('pointermove', move);
    root.removeEventListener('pointerup', end);
    root.removeEventListener('pointercancel', end);
    onEnd();
  });
  root.setPointerCapture(e.pointerId);
  root.addEventListener('pointermove', move);
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
}

/** Nơi nhận nét vừa vẽ, và cho biết đang có nét nào để tẩy. */
export type Canvas = Pick<Strokes, 'onPage' | 'erase' | 'add'>;

/** Một lần kéo bút hay tẩy, từ lúc nhấn xuống tới lúc thả ra. */
export class Gesture {
  private readonly to: Canvas;
  private readonly page: number;
  private readonly tool: Tool;
  /** Nét đang vẽ dở vừa dài thêm. */
  private readonly onLive: (points: number[]) => void;
  private readonly points: number[] = [];
  private readonly erased: Stroke[] = [];
  private last: [number, number] | null = null;

  constructor(to: Canvas, page: number, tool: Tool, onLive: (points: number[]) => void) {
    this.to = to;
    this.page = page;
    this.tool = tool;
    this.onLive = onLive;
  }

  /** Con trỏ tới điểm `at`. `near` là tầm với của tẩy. */
  step(at: [number, number], near: number) {
    const { last, points } = this;
    if (last && last[0] === at[0] && last[1] === at[1]) return;
    this.last = at;
    if (this.tool !== 'eraser') {
      points.push(...at);
      return this.onLive([...points]);
    }
    // Kéo nhanh thì chuột báo thưa: dò cả quãng ở giữa.
    const [x, y] = last ?? at;
    const steps = Math.max(1, Math.ceil(Math.hypot(at[0] - x, at[1] - y) / near));
    for (let i = 1; i <= steps; i++) {
      const [px, py] = [x + ((at[0] - x) * i) / steps, y + ((at[1] - y) * i) / steps];
      for (const s of this.to.onPage(this.page)) if (touches(s, px, py, near)) this.to.erase(s, this.erased);
    }
  }

  end() {
    if (this.tool !== 'eraser' && this.points.length) this.to.add(this.page, this.tool, simplify(this.points));
  }
}
