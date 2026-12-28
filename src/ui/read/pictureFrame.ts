/**
 * Khung quanh Ảnh dán đang chọn (US-54): kéo để dời, kéo góc để đổi cỡ, nút xóa. Đang kéo thì chỉ khung này đổi, thả ra mới ghi
 * chỗ mới. Dùng chung cho Trang PDF, Khung đọc và màn hình Viết, chỉ khác cách đổi ra chỗ của ảnh (`PictureLayer`).
 */
import { pictureUrl } from '../bookdoc';
import type { Stroke } from '../commands';
import { follow } from './ink';

/** Một khung, tính bằng px. */
export type Box = { left: number; top: number; right: number; bottom: number };

export interface PictureLayer {
  /** Khung của ảnh theo cửa sổ. `null` khi ảnh không còn, hay đang không hiện. */
  boxOf(picture: Stroke): Box | null;
  /** Dời ảnh tới khung mới, theo cửa sổ. Trả về ảnh ở chỗ mới. */
  move(picture: Stroke, to: Box): Stroke;
  remove(picture: Stroke): void;
}

const SVG = 'http://www.w3.org/2000/svg';
/** Ảnh thu nhỏ nhất còn bấm vào được. */
const SMALLEST = 24;
/** Ảnh vừa dán không to quá bấy nhiêu, để vừa chỗ trống cạnh chữ. */
const FIRST_SIZE = 260;
/** Nhích dưới bấy nhiêu px là bấm chọn, không phải kéo. */
const STILL = 3;

/** Ảnh trong lớp nét. `points` là hai góc, cùng đơn vị với nét. */
export function pictureShape({ picture, points: [left, top, right, bottom] }: Stroke): SVGImageElement {
  const image = document.createElementNS(SVG, 'image');
  image.setAttribute('href', pictureUrl(picture!));
  image.setAttribute('x', String(left));
  image.setAttribute('y', String(top));
  image.setAttribute('width', String(right - left));
  image.setAttribute('height', String(bottom - top));
  image.setAttribute('preserveAspectRatio', 'none');
  return image;
}

/** Khung cho ảnh vừa dán, giữa ảnh ở `at`, không lòi ra ngoài `area` là phần đang thấy. */
export function firstBox(width: number, height: number, at: { x: number; y: number }, area: Box): Box {
  const room = Math.min(FIRST_SIZE, (area.right - area.left) * 0.6, (area.bottom - area.top) * 0.6);
  const scale = Math.min(1, room / width, room / height);
  // Ảnh quá dẹt thì bề kia vẫn phải bấm được.
  const [w, h] = [Math.max(SMALLEST, width * scale), Math.max(SMALLEST, height * scale)];
  const inside = (v: number, size: number, from: number, to: number) => Math.max(from, Math.min(to - size, v - size / 2));
  const [left, top] = [inside(at.x, w, area.left, area.right), inside(at.y, h, area.top, area.bottom)];
  return { left, top, right: left + w, bottom: top + h };
}

/** Khung sau khi kéo góc `corner` (ví dụ 'se') tới (x, y). Góc đối diện đứng yên, giữ tỉ lệ. */
export function resized({ left, top, right, bottom }: Box, corner: string, x: number, y: number): Box {
  const [w, h] = [right - left, bottom - top];
  const [west, north] = [corner.includes('w'), corner.includes('n')];
  const wanted = Math.max((west ? right - x : x - left) / w, (north ? bottom - y : y - top) / h);
  const scale = Math.max(wanted, SMALLEST / Math.min(w, h));
  return {
    left: west ? right - w * scale : left,
    right: west ? right : left + w * scale,
    top: north ? bottom - h * scale : top,
    bottom: north ? bottom : top + h * scale,
  };
}

/** Khung `inner` nằm gọn trong `outer`, xê xích vài px cũng tính. */
export const holds = (outer: Box, inner: Box) =>
  inner.left >= outer.left - STILL && inner.top >= outer.top - STILL && inner.right <= outer.right + STILL && inner.bottom <= outer.bottom + STILL;

export class PictureFrame {
  /** Phần tử chứa khung, cuộn cùng Tài liệu. */
  private readonly host: HTMLElement;
  private readonly layer: PictureLayer;
  private readonly el = document.createElement('div');
  private readonly image = new Image();
  private picture: Stroke | null = null;
  /** Đang kéo, hoặc đang ghi chỗ mới: khung không chạy theo lớp nét. */
  private busy = false;

  constructor(host: HTMLElement, layer: PictureLayer) {
    this.host = host;
    this.layer = layer;
    const { el } = this;
    el.className = 'picture-frame';
    el.tabIndex = -1;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Ảnh dán đang chọn');
    this.image.alt = '';
    this.image.draggable = false;
    const corners = ['nw', 'ne', 'sw', 'se'].map((corner) => {
      const handle = document.createElement('i');
      handle.className = corner;
      handle.dataset.corner = corner;
      return handle;
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.title = 'Xóa ảnh này (Delete)';
    remove.setAttribute('aria-label', 'Xóa ảnh');
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    remove.addEventListener('click', () => this.remove());
    el.append(this.image, ...corners, remove);
    el.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && !remove.contains(e.target as Node)) this.drag(e, (e.target as HTMLElement).dataset.corner);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Delete' || (e.key === 'Backspace' && e.target === el)) this.remove();
      else if (e.key === 'Escape') this.leave();
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    el.addEventListener('focusout', (e) => {
      // Chuyển sang cửa sổ khác thì `activeElement` vẫn là khung, và ảnh vẫn được chọn.
      // Đã đóng thì chính việc gỡ khung ra gây event này, không được gỡ lần nữa.
      if (this.picture && !this.busy && !el.contains(e.relatedTarget as Node | null) && !el.contains(document.activeElement)) this.close();
    });
  }

  /** Nhấn chuột vào một ảnh: chọn nó, giữ chuột mà kéo thì dời luôn. */
  press(picture: Stroke, e: PointerEvent) {
    this.select(picture);
    this.drag(e);
  }

  select(picture: Stroke) {
    this.picture = picture;
    this.image.src = pictureUrl(picture.picture!);
    if (!this.el.isConnected) this.host.prepend(this.el);
    this.refresh();
    this.el.focus({ preventScroll: true });
  }

  /** Lớp nét vừa vẽ lại. */
  refresh() {
    if (!this.picture || this.busy) return;
    const box = this.layer.boxOf(this.picture);
    if (box) this.put(this.inHost(box));
    else this.close();
  }

  close() {
    this.picture = null;
    this.busy = false;
    this.el.classList.remove('moving');
    this.el.remove();
  }

  /** Thôi chọn, trả bàn phím cho phần đọc. */
  private leave() {
    this.close();
    this.host.closest<HTMLElement>('.scroll')?.focus({ preventScroll: true });
  }

  private remove() {
    const { picture } = this;
    if (!picture) return;
    this.leave();
    this.layer.remove(picture);
  }

  private origin(): { x: number; y: number } {
    const r = this.host.getBoundingClientRect();
    return { x: r.left + this.host.clientLeft, y: r.top + this.host.clientTop };
  }

  private inHost(b: Box): Box {
    const { x, y } = this.origin();
    return { left: b.left - x, top: b.top - y, right: b.right - x, bottom: b.bottom - y };
  }

  private put({ left, top, right, bottom }: Box) {
    Object.assign(this.el.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
  }

  private drag(e: PointerEvent, corner?: string) {
    const { el } = this;
    const from = this.layer.boxOf(this.picture!);
    if (this.busy || !from) return;
    e.preventDefault();
    // Chuột vừa nhấn không được lấy bàn phím khỏi khung, hay bôi đen chữ ở dưới.
    const keep = (m: Event) => m.preventDefault();
    window.addEventListener('mousedown', keep, true);
    // Tính theo phần tử chứa khung, nên lăn chuột trong lúc kéo vẫn đúng.
    const start = this.inHost(from);
    const point = (m: PointerEvent) => {
      const o = this.origin();
      const area = (this.host.closest('.scroll') ?? document.documentElement).getBoundingClientRect();
      return { x: Math.max(area.left, Math.min(area.right, m.clientX)) - o.x, y: Math.max(area.top, Math.min(area.bottom, m.clientY)) - o.y };
    };
    const first = point(e);
    let to: Box | null = null;
    this.busy = true;
    const step = (m: PointerEvent) => {
      const p = point(m);
      const [dx, dy] = [p.x - first.x, p.y - first.y];
      if (!to && Math.hypot(dx, dy) < STILL) return;
      if (corner) to = resized(start, corner, (corner.includes('w') ? start.left : start.right) + dx, (corner.includes('n') ? start.top : start.bottom) + dy);
      else to = { left: start.left + dx, top: start.top + dy, right: start.right + dx, bottom: start.bottom + dy };
      el.classList.add('moving');
      this.put(to);
    };
    follow(el, e, step, () => {
      const { picture } = this;
      window.removeEventListener('mousedown', keep, true);
      el.classList.remove('moving');
      // Khung đã đóng trong lúc kéo, ví dụ vừa mở Tài liệu khác.
      if (!picture || !el.isConnected) return this.close();
      if (to) {
        const o = this.origin();
        this.picture = this.layer.move(picture, { left: to.left + o.x, top: to.top + o.y, right: to.right + o.x, bottom: to.bottom + o.y });
      }
      this.busy = false;
      this.refresh();
    });
  }
}
