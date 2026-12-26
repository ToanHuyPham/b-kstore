import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/** Kéo chưa tới bấy nhiêu px thì vẫn là bấm. */
const START_PX = 4;
/** Con trỏ cách mép vùng cuộn dưới bấy nhiêu px thì tự cuộn. */
const EDGE_PX = 56;

/**
 * Kéo thả trong app bằng pointer event. Không dùng kéo thả của HTML5: trên Windows, Tauri thay bộ nhận kéo thả của
 * WebView2 để nhận file từ File Explorer, nên `dragover`, `drop` không tới được trang.
 *
 * `targetAt` cho biết thả ở điểm này thì vào đâu, `null` là không thả được. Esc là bỏ.
 */
export function useDrag<Item, Target>(
  targetAt: (x: number, y: number, item: Item) => Target | null,
  onDrop: (item: Item, target: Target) => void,
) {
  const [drag, setDrag] = useState<{ item: Item; target: Target | null; x: number; y: number } | null>(null);
  const latest = useRef({ targetAt, onDrop });
  latest.current = { targetAt, onDrop };
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  function start(e: ReactPointerEvent<HTMLElement>, item: Item) {
    if (e.button !== 0) return;
    // Không bôi đen chữ trong lúc kéo. Ô tên đang gõ thì vẫn phải rời ra, để tên được lưu.
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    stop.current();
    const box = e.currentTarget.closest<HTMLElement>('.scroll');
    const from = { x: e.clientX, y: e.clientY };
    let at = from;
    let moving = false;
    let frame = 0;
    const update = () => setDrag({ item, target: latest.current.targetAt(at.x, at.y, item), ...at });
    /** Kéo tới sát mép trên hay mép dưới thì cuộn, càng sát càng nhanh. */
    const scroll = () => {
      frame = requestAnimationFrame(scroll);
      if (!box) return;
      const r = box.getBoundingClientRect();
      const step = Math.min(0, at.y - r.top - EDGE_PX) + Math.max(0, at.y - r.bottom + EDGE_PX);
      const before = box.scrollTop;
      if (step) box.scrollTop += step / 4;
      if (box.scrollTop !== before) update();
    };
    const move = (m: PointerEvent) => {
      at = { x: m.clientX, y: m.clientY };
      if (!moving && Math.hypot(at.x - from.x, at.y - from.y) < START_PX) return;
      if (!moving) {
        moving = true;
        frame = requestAnimationFrame(scroll);
        document.documentElement.classList.add('dragging');
      }
      update();
    };
    const up = (u: PointerEvent) => {
      end();
      const target = moving ? latest.current.targetAt(u.clientX, u.clientY, item) : null;
      if (target !== null) latest.current.onDrop(item, target);
    };
    const key = (k: KeyboardEvent) => k.key === 'Escape' && end();
    const end = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      window.removeEventListener('keydown', key);
      document.documentElement.classList.remove('dragging');
      stop.current = () => {};
      setDrag(null);
    };
    stop.current = end;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    window.addEventListener('keydown', key);
  }

  return { drag, start };
}
