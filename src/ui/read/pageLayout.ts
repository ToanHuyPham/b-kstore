import type { PdfZoom } from '../commands';

/** Cỡ một Trang ở 100%, tính bằng px. PDF tính theo point, 1 point là 1/72 inch, 1 px là 1/96 inch. */
export type PageSize = { width: number; height: number };

/** Khoảng trống giữa hai Trang, cũng là khoảng trống phía trên Trang vừa nhảy tới. */
export const PAGE_GAP = 12;
/** Vừa khung không phóng quá mức này, để màn hình rộng không làm chữ to quá. */
const MAX_FIT = 1.5;

/**
 * Các Trang nối dọc: Trang nào ở độ cao nào. Chỉ tính toán, không đụng tới màn hình.
 * Cỡ của Trang chưa đọc tới thì tạm lấy theo Trang mở đầu, vì đọc hết mọi Trang lúc mở thì chậm.
 */
export class PageLayout {
  private readonly sizes: PageSize[];
  private readonly boxes: { top: number; width: number; height: number }[] = [];

  constructor(count: number, guess: PageSize) {
    this.sizes = Array.from({ length: count }, () => guess);
  }

  get count(): number {
    return this.sizes.length;
  }

  /** Tổng chiều cao, không kể khoảng trống sau Trang cuối. */
  get height(): number {
    const last = this.boxes[this.count - 1];
    return last ? last.top + last.height : 0;
  }

  /** Ghi cỡ thật của Trang `page`. Trả về `true` khi khác cỡ đang dùng, phải xếp lại. */
  setSize(page: number, size: PageSize): boolean {
    const old = this.sizes[page - 1];
    if (Math.abs(old.width - size.width) < 0.5 && Math.abs(old.height - size.height) < 0.5) return false;
    this.sizes[page - 1] = size;
    return true;
  }

  /** Mức phóng của Trang `page`. Vừa khung thì Trang nào cũng vừa bề ngang của khung. */
  scale(page: number, zoom: PdfZoom, frameWidth: number): number {
    if (zoom !== 'fit-page') return zoom / 100;
    return Math.min(MAX_FIT, frameWidth / this.sizes[page - 1].width);
  }

  /** Xếp lại mọi Trang. Làm tròn từng Trang để tổng không lệch dần với những gì trình duyệt vẽ. */
  arrange(zoom: PdfZoom, frameWidth: number) {
    let top = 0;
    for (let i = 0; i < this.count; i++) {
      const scale = this.scale(i + 1, zoom, frameWidth);
      const width = Math.max(1, Math.round(this.sizes[i].width * scale));
      const height = Math.max(1, Math.round(this.sizes[i].height * scale));
      this.boxes[i] = { top, width, height };
      top += height + PAGE_GAP;
    }
  }

  box(page: number) {
    return this.boxes[page - 1];
  }

  size(page: number): PageSize {
    return this.sizes[page - 1];
  }

  /** Trang ở độ cao `y`, và đã đi được mấy phần của Trang đó. */
  at(y: number): { page: number; ratio: number } {
    const page = this.pageAt(y);
    const { top, height } = this.box(page);
    return { page, ratio: Math.min(1, Math.max(0, (y - top) / height)) };
  }

  topOf(page: number, ratio: number): number {
    const { top, height } = this.box(page);
    return top + ratio * height;
  }

  /** Trang đầu và Trang cuối còn thấy được giữa hai độ cao. */
  visible(from: number, to: number): [number, number] {
    return [this.pageAt(from), this.pageAt(to)];
  }

  /** Trang cuối cùng bắt đầu ở trên hoặc đúng `y`. */
  private pageAt(y: number): number {
    let lo = 0;
    let hi = this.count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.boxes[mid].top <= y + 0.5) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  }
}

/** Các mức của nút + và −. */
export const ZOOM_STEPS = [50, 75, 100, 125, 150, 200, 250, 300];

/** Mức phóng kế tiếp khi bấm + (`dir` 1) hoặc − (`dir` -1), tính từ mức đang thấy. Hết mức thì `null`. */
export function nextZoom(currentPercent: number, dir: 1 | -1): number | null {
  const next =
    dir === 1 ? ZOOM_STEPS.find((s) => s > currentPercent + 1) : ZOOM_STEPS.filter((s) => s < currentPercent - 1).at(-1);
  return next ?? null;
}
