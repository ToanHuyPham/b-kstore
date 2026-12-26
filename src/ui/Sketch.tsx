import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { SKETCH_HEIGHT, toSvg } from '../edit/sketch';
import type { Stroke } from './commands';
import { DrawingDialog, type DrawingProps } from './DrawingDialog';
import { InkTools } from './InkTools';
import { clampPoint, ERASER_PX, Gesture, PAGE_UNITS, pathOf, PEN_COLOR, PEN_WIDTH, Strokes, type Tool } from './read/ink';

/** Vẽ tay một hình cho Bài viết (US-51). `start` là các nét của hình đang sửa, hình mới thì trống. */
export function Sketch({ start, ...rest }: DrawingProps & { start: Stroke[] }) {
  const [, redraw] = useState(0);
  const [strokes] = useState(() => new Strokes(start, () => redraw((n) => n + 1)));
  const [tool, setTool] = useState<Tool>('black');
  const [live, setLive] = useState<number[] | null>(null);
  const board = useRef<SVGSVGElement>(null);
  const gesture = useRef<{ id: number; step: (e: PointerEvent) => void; end: () => void } | null>(null);

  // Không để bàn phím ở nút bút đầu tiên: viền của nó trông như bút đang chọn.
  useEffect(() => board.current?.focus(), []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      e.stopPropagation();
      strokes.undo();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [strokes]);

  function down(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || gesture.current) return;
    const svg = e.currentTarget;
    const g = new Gesture(strokes, 1, tool, setLive);
    const step = (m: PointerEvent) => {
      const r = svg.getBoundingClientRect();
      const unit = PAGE_UNITS / r.width;
      g.step(clampPoint((m.clientX - r.left) * unit, (m.clientY - r.top) * unit, SKETCH_HEIGHT), ERASER_PX * unit);
    };
    svg.setPointerCapture(e.pointerId);
    gesture.current = { id: e.pointerId, step, end: () => g.end() };
    step(e.nativeEvent);
  }
  function move(e: ReactPointerEvent) {
    if (gesture.current?.id !== e.pointerId) return;
    (e.nativeEvent.getCoalescedEvents?.() ?? []).concat(e.nativeEvent).forEach(gesture.current.step);
  }
  function up(e: ReactPointerEvent) {
    if (gesture.current?.id !== e.pointerId) return;
    gesture.current.end();
    gesture.current = null;
    setLive(null);
  }

  const drawn = strokes.onPage(1);
  const shape = (color: Stroke['color'], points: number[], key: number | string) => (
    <path key={key} className={color} stroke={PEN_COLOR[color]} strokeWidth={PEN_WIDTH[color]} d={pathOf(points)} />
  );
  return (
    <DrawingDialog {...rest} title={rest.isNew ? 'Vẽ tay' : 'Vẽ tiếp'} size="sketch" changed={strokes.canUndo} empty={drawn.length === 0} svg={() => toSvg(drawn)}>
      <div className="sketch-tools" role="toolbar" aria-label="Bút" onMouseDown={(e) => e.preventDefault()}>
        <InkTools tool={tool} canUndo={strokes.canUndo} onTool={setTool} onUndo={() => strokes.undo()} />
      </div>
      <svg
        ref={board}
        tabIndex={-1}
        className={`sketch ink${tool === 'eraser' ? ' erasing' : ''}`}
        viewBox={`0 0 ${PAGE_UNITS} ${SKETCH_HEIGHT}`}
        role="img"
        aria-label="Khung vẽ"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        {drawn.map((s, i) => shape(s.color, s.points, i))}
        {live && tool !== 'eraser' && shape(tool, live, 'live')}
      </svg>
    </DrawingDialog>
  );
}
