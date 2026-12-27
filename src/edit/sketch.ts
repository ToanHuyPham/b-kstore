/**
 * Hình vẽ tay trong Bài viết (US-51) là một file .svg thường, app khác mở được. Các điểm của nét ghi thêm ở
 * `data-points` để mở ra vẽ tiếp. Đơn vị giống Nét bút: một phần mười nghìn bề ngang hình.
 */
import type { Pen, Stroke } from '../ui/commands';
import { PAGE_UNITS, pathOf, PEN_COLOR, PEN_WIDTH } from '../ui/read/ink';

/** Bề ngang hình khi hiện đủ cỡ, tính bằng px. */
const WIDTH = 800;
/** Bề cao khung vẽ, theo đơn vị của nét. */
export const SKETCH_HEIGHT = 6000;
const MARGIN = 250;
const MIN_HEIGHT = 1500;
const MARK = 've-tay';

/** Cắt bớt phần trống ở dưới, giữ nguyên bề ngang để nét không to nhỏ khác nhau giữa các hình. */
export function toSvg(strokes: Stroke[]): string {
  const bottom = Math.max(...strokes.map((s) => Math.max(...s.points.filter((_, i) => i % 2)) + PEN_WIDTH[s.color] / 2));
  const height = Math.round(Math.max(MIN_HEIGHT, Math.min(SKETCH_HEIGHT, bottom + MARGIN)));
  const paths = strokes.map(
    ({ color, points }) =>
      `<path data-pen="${color}" data-points="${points.join(' ')}" d="${pathOf(points)}" fill="none" stroke="${PEN_COLOR[color]}" ` +
      `stroke-width="${PEN_WIDTH[color]}"${color === 'marker' ? ' stroke-opacity="0.4"' : ''} stroke-linecap="round" stroke-linejoin="round"/>`,
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${Math.round((height * WIDTH) / PAGE_UNITS)}" ` +
    `viewBox="0 0 ${PAGE_UNITS} ${height}" data-bookstore="${MARK}">\n<rect width="${PAGE_UNITS}" height="${height}" fill="#fff"/>\n${paths.join('\n')}\n</svg>\n`
  );
}

/** Các nét trong một file .svg do app này vẽ. `null` là hình khác, không vẽ tiếp được. */
export function fromSvg(text: string): Stroke[] | null {
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (root.getAttribute('data-bookstore') !== MARK) return null;
  const strokes = [...root.querySelectorAll('path')].map((p): Stroke | null => {
    const color = p.getAttribute('data-pen') as Pen;
    const points = (p.getAttribute('data-points') ?? '').split(' ').map(Number);
    const ok = Object.hasOwn(PEN_COLOR, color) && points.length % 2 === 0 && points.every(Number.isFinite);
    return ok ? { id: 0, page_no: 1, anchor: null, color, points } : null;
  });
  return strokes.every((s) => s !== null) ? strokes : null;
}
