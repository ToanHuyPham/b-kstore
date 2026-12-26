/**
 * Nét bút trên Trang (US-49). Tọa độ tính theo một phần mười nghìn bề ngang Trang cho cả hai chiều, nên phóng to vẫn
 * đúng chỗ. Vẽ hay tẩy thì hiện ngay, ghi vào Thư viện ở phía sau, lần lượt từng việc.
 */
import { strokeAdd, strokeDelete, strokesList, type Pen, type Stroke } from '../commands';

/** Bề ngang Trang theo đơn vị của điểm. Bằng `PAGE_WIDTH` trong `services/strokes.rs`. */
export const PAGE_UNITS = 10_000;
const MAX_HEIGHT = 100_000;
const MAX_POINTS = 2000;
/** Bỏ điểm nằm gần đường nối hai bên hơn bấy nhiêu: chưa tới một điểm ảnh khi xem vừa khung. */
const TOLERANCE = 6;

export type Tool = Pen | 'eraser';

/** Bề dày nét. Bút dạ to bằng một dòng chữ. */
export const PEN_WIDTH: Record<Pen, number> = { black: 28, red: 28, blue: 28, green: 28, marker: 220 };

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
  Math.round(Math.max(0, Math.min(height, MAX_HEIGHT, y))),
];

/** Một lần vẽ, hoặc các nét vừa tẩy trong một lần kéo. */
type Step = { added: Stroke } | { erased: Stroke[] };

/** Các Nét bút của bản đang mở. */
export class Ink {
  private strokes: Stroke[] = [];
  private readonly past: Step[] = [];
  /** Các việc ghi, nối đuôi nhau, nên tẩy một nét vừa vẽ thì nét đó đã có mã. */
  private work: Promise<unknown> = Promise.resolve();
  private readonly documentId: number;
  private readonly revisionId: number;
  /** Trang `page` vừa đổi, `null` là mọi Trang. */
  private readonly onChange: (page: number | null) => void;
  private readonly onError: (message: string) => void;

  constructor(documentId: number, revisionId: number, onChange: (page: number | null) => void, onError: (message: string) => void) {
    this.documentId = documentId;
    this.revisionId = revisionId;
    this.onChange = onChange;
    this.onError = onError;
    this.run(() => this.load());
  }

  onPage(page: number): Stroke[] {
    return this.strokes.filter((s) => s.page_no === page);
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  add(page_no: number, color: Pen, points: number[]) {
    const stroke = { id: 0, page_no, color, points };
    this.past.push({ added: stroke });
    this.put(stroke);
  }

  /** Tẩy một nét. Các nét tẩy trong cùng lần kéo `drag` thì Hoàn tác cùng lúc. */
  erase(stroke: Stroke, drag: Stroke[]) {
    if (drag.length === 0) this.past.push({ erased: drag });
    drag.push(stroke);
    this.take(stroke);
  }

  undo() {
    const step = this.past.pop();
    if (!step) return;
    if ('added' in step) this.take(step.added);
    else step.erased.forEach((s) => this.put(s));
  }

  private put(stroke: Stroke) {
    this.strokes.push(stroke);
    this.onChange(stroke.page_no);
    this.run(async () => {
      stroke.id = await strokeAdd(this.documentId, this.revisionId, stroke.page_no, stroke.color, stroke.points);
    });
  }

  private take(stroke: Stroke) {
    this.strokes = this.strokes.filter((s) => s !== stroke);
    this.onChange(stroke.page_no);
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
