/** Phần tính toán của bảng tính (US-42): bề rộng cột, cột và dòng đang thấy, và nạp dòng theo từng khúc. */
import { sheetRows, type SheetCell } from '../commands';

export const ROW_HEIGHT = 30;
/** Số dòng mỗi lần xin, bằng cỡ khúc phía Rust. */
const CHUNK = 200;
/** Giữ tối đa bấy nhiêu khúc trong bộ nhớ, khoảng 1600 dòng. */
const KEEP = 8;

/** Mép trái của từng cột theo px, thêm một số cuối là bề rộng cả bảng. */
export function columnEdges(widths: number[]): number[] {
  const edges = [0];
  for (const w of widths) edges.push(edges[edges.length - 1] + Math.min(380, Math.max(56, Math.round(w * 7.8 + 22))));
  return edges;
}

/** Các cột nằm trong khoảng `[from, to]` px: chỉ số đầu, và chỉ số ngay sau cột cuối. */
export function visibleColumns(edges: number[], from: number, to: number): [number, number] {
  const count = edges.length - 1;
  let first = 0;
  while (first < count - 1 && edges[first + 1] <= from) first++;
  let end = first;
  while (end < count && edges[end] < to) end++;
  return [first, end];
}

/** Các dòng của một sheet, nạp dần khi cuộn tới. */
export class SheetRows {
  private readonly chunks = new Map<number, SheetCell[][] | null>();
  private readonly revisionId: number;
  private readonly sheet: number;
  private readonly onLoad: () => void;
  private readonly onError: (e: unknown) => void;
  private closed = false;

  /** `sheet` đếm từ 1. `onLoad` gọi mỗi khi có thêm dòng. */
  constructor(revisionId: number, sheet: number, onLoad: () => void, onError: (e: unknown) => void) {
    this.revisionId = revisionId;
    this.sheet = sheet;
    this.onLoad = onLoad;
    this.onError = onError;
  }

  /** Ô của dòng `row`, hoặc `null` khi chưa nạp. Không tự nạp. */
  get(row: number): SheetCell[] | null {
    return this.chunks.get(Math.floor(row / CHUNK))?.[row % CHUNK] ?? null;
  }

  /** Nạp các dòng `[from, to)` nếu chưa có. Khúc xa nhất bị bỏ khỏi bộ nhớ, trừ khúc đầu vì dòng đầu luôn hiện. */
  need(from: number, to: number) {
    const first = Math.floor(from / CHUNK);
    const last = Math.floor(Math.max(from, to - 1) / CHUNK);
    for (const chunk of new Set([0, ...Array.from({ length: last - first + 1 }, (_, i) => first + i)])) {
      if (!this.chunks.has(chunk)) this.load(chunk);
    }
    const far = [...this.chunks.keys()].filter((c) => c !== 0 && (c < first || c > last)).sort((a, b) => Math.abs(b - first) - Math.abs(a - first));
    for (const chunk of far.slice(0, Math.max(0, this.chunks.size - KEEP))) this.chunks.delete(chunk);
  }

  close() {
    this.closed = true;
  }

  private load(chunk: number) {
    this.chunks.set(chunk, null);
    sheetRows(this.revisionId, this.sheet, chunk * CHUNK, CHUNK).then(
      (rows) => {
        // Đã cuộn đi xa trong lúc chờ thì bỏ.
        if (this.closed || !this.chunks.has(chunk)) return;
        this.chunks.set(chunk, rows);
        this.onLoad();
      },
      (e) => {
        this.chunks.delete(chunk);
        if (!this.closed) this.onError(e);
      },
    );
  }
}
