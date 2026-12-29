/**
 * Chỗ đang đọc của chữ, tính theo ký tự trong file chứ không theo pixel (US-19): đổi cỡ chữ hay
 * kích thước cửa sổ thì vẫn về đúng đoạn. Mỗi khối của Bản đọc mang `data-sourcepos="a-b"`, là khoảng ký tự
 * của nó trong file. Bên trong một khối thì chia theo tỉ lệ chiều cao.
 */
type Block = { el: Element; start: number; end: number };

export const BLOCKS = 'p,h1,h2,h3,h4,h5,h6,li,pre,blockquote,tr,hr,ul,ol,table,div,dt,dd';

export class TextPositions {
  /** Theo thứ tự trên màn hình, để tìm khối ở một độ cao. */
  private readonly shown: Block[];
  /** Theo vị trí trong file, để tìm khối chứa một ký tự. Chú thích cuối trang nằm lệch thứ tự màn hình. */
  private readonly byStart: Block[];

  constructor(root: ParentNode) {
    this.shown = [...root.querySelectorAll('[data-sourcepos]')]
      .filter((el) => el.matches(BLOCKS))
      .flatMap((el) => {
        const m = /^(\d+)-(\d+)$/.exec(el.getAttribute('data-sourcepos') ?? '');
        return m ? [{ el, start: Number(m[1]), end: Number(m[2]) }] : [];
      });
    this.byStart = [...this.shown].sort((a, b) => a.start - b.start);
  }

  /** Ký tự nằm ở độ cao `y` của Khung đọc. Trên khối đầu tiên là 0. */
  offsetAt(y: number): number {
    // Sai số dưới 1 px do làm tròn khi cuộn không được đẩy về khối trước.
    const i = lastIndex(this.shown, (b) => b.el.getBoundingClientRect().top <= y + 1);
    if (i < 0) return 0;
    const { el, start, end } = this.shown[i];
    const r = el.getBoundingClientRect();
    const part = r.height > 0 ? Math.min(1, Math.max(0, (y - r.top) / r.height)) : 0;
    return start + Math.floor(part * (end - start));
  }

  /** Khối nhỏ nhất chứa ký tự `offset`. */
  blockAt(offset: number): Element | null {
    return this.byStart[lastIndex(this.byStart, (x) => x.start <= offset)]?.el ?? null;
  }

  /** Độ cao trong Khung đọc của ký tự `offset`. */
  topOf(offset: number): number {
    const b = this.byStart[lastIndex(this.byStart, (x) => x.start <= offset)];
    if (!b) return 0;
    const r = b.el.getBoundingClientRect();
    const part = b.end > b.start ? Math.min(1, (offset - b.start) / (b.end - b.start)) : 0;
    return r.top + part * r.height;
  }
}

/** Chỉ số cuối cùng mà `ok` còn đúng, với danh sách đúng trước sai sau. Không có thì -1. */
export function lastIndex<T>(list: T[], ok: (x: T) => boolean): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ok(list[mid])) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
