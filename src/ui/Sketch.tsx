import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { SKETCH_HEIGHT, toSvg } from '../edit/sketch';
import { Alert } from './Alert';
import type { ApiError } from './api';
import type { Stroke } from './commands';
import { Dialog } from './Dialog';
import { InkTools } from './InkTools';
import { clampPoint, ERASER_PX, Gesture, PAGE_UNITS, pathOf, PEN_COLOR, PEN_WIDTH, Strokes, type Tool } from './read/ink';

type Props = {
  /** Các nét của hình đang sửa. Hình mới thì trống. */
  start: Stroke[];
  isNew: boolean;
  /** Đưa hình vào bài. Lỗi thì hộp vẽ ở lại, chưa mất nét nào. */
  onDone: (svg: string) => Promise<void>;
  onClose: () => void;
  /** Hình đang vẽ, để rời màn hình Viết giữa chừng thì vẫn giữ. `null` là chưa vẽ gì thêm. */
  current: MutableRefObject<(() => string | null) | null>;
};

/** Vẽ tay một hình cho Bài viết (US-51). */
export function Sketch({ start, isNew, onDone, onClose, current }: Props) {
  const [, redraw] = useState(0);
  const [strokes] = useState(() => new Strokes(start, () => redraw((n) => n + 1)));
  const [tool, setTool] = useState<Tool>('black');
  const [live, setLive] = useState<number[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  useEffect(() => {
    current.current = () => {
      const drawn = strokes.onPage(1);
      return strokes.canUndo && drawn.length ? toSvg(drawn) : null;
    };
    return () => void (current.current = null);
  }, [strokes, current]);

  async function done() {
    setBusy(true);
    setError(null);
    try {
      await onDone(toSvg(strokes.onPage(1)));
    } catch (e) {
      setBusy(false);
      setError(`Không chèn được hình. ${(e as ApiError).message}`);
    }
  }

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
  const close = () => (strokes.canUndo ? setAsking(true) : onClose());
  const shape = (color: Stroke['color'], points: number[], key: number | string) => (
    <path key={key} className={color} stroke={PEN_COLOR[color]} strokeWidth={PEN_WIDTH[color]} d={pathOf(points)} />
  );
  return (
    <Dialog
      title={isNew ? 'Vẽ tay' : 'Vẽ tiếp'}
      wide
      onClose={close}
      footer={
        asking ? (
          <>
            <span role="alert">Bỏ những gì vừa vẽ?</span>
            <span className="gap" />
            <button type="button" onClick={() => setAsking(false)}>
              Vẽ tiếp
            </button>
            <button type="button" className="primary danger" onClick={onClose}>
              Bỏ
            </button>
          </>
        ) : (
          <>
            <span className="gap" />
            <button type="button" onClick={close}>
              Hủy
            </button>
            <button type="button" className="primary" disabled={busy || drawn.length === 0} onClick={() => void done()}>
              {isNew ? 'Chèn vào bài' : 'Xong'}
            </button>
          </>
        )
      }
    >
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
      {error && <Alert message={error} />}
    </Dialog>
  );
}
