import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  addBlock, addChild, arrange, bounds, changeBlock, changeWire, connect, DEVICES, DiagramHistory, moveBlock, removeBlock,
  type BlockKind, type Device, type Diagram,
} from '../edit/diagram';
import { DiagramArt, type Picked } from './DiagramArt';
import { Icon, type IconName } from './icons';

type Mode = 'pick' | 'hand' | 'wire';
type Point = { x: number; y: number };
/** Điểm của Sơ đồ nằm ở góc trên bên trái khung, và cỡ xem. */
type Camera = Point & { zoom: number };
type Drag =
  | { as: 'pan'; from: Point; camera: Camera }
  | { as: 'move'; id: number; from: Point; start: Diagram; step: string }
  | { as: 'wire'; id: number; to: Point };

type Entry = { label: string; icon: string; color: string };
const PALETTE = Object.entries({
  idea: { label: 'Ô ý', icon: 'M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7z', color: 'currentColor' },
  note: { label: 'Ghi chú', icon: 'M5 4h14v11l-5 5H5zM14 20v-5h5', color: 'currentColor' },
  ...DEVICES,
}) as [BlockKind, Entry][];

const TIP: Record<Mode, string> = {
  pick: 'Bấm đúp chỗ trống để thêm Ô ý. Chọn một ô rồi bấm Tab để thêm nhánh, Shift + Tab để thêm nhánh bên trái.',
  hand: 'Kéo để di chuyển trang. Đang ở chế độ khác thì giữ phím Space rồi kéo.',
  wire: 'Kéo từ khối này sang khối kia để nối dây.',
};

const clampZoom = (z: number) => Math.min(3, Math.max(0.25, z));
/** Mã khối nằm ở phần tử `el`, nếu có. */
function blockAt(el: Element | null): number | null {
  const id = el?.closest('[data-node]')?.getAttribute('data-node');
  return id == null ? null : Number(id);
}
/** Số thứ tự của lần kéo, để mỗi lần kéo là một bước lùi. */
let drags = 0;

/** Chỗ vẽ Sơ đồ (US-52): thêm khối, nối dây, kéo, sửa chữ. `history` lấy từ `useDiagram` của component cha. */
export function DiagramBoard({ history }: { history: DiagramHistory }) {
  const [mode, setMode] = useState<Mode>('pick');
  const [picked, setPicked] = useState<Picked>(null);
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [space, setSpace] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const text = useRef<(HTMLInputElement & HTMLTextAreaElement) | null>(null);
  /** Vừa thêm khối: vẽ xong thì chọn sẵn chữ để gõ đè. */
  const fresh = useRef(false);
  const d = history.now;
  const node = picked && 'node' in picked ? d.nodes.find((n) => n.id === picked.node) : undefined;
  const wire = picked && 'wire' in picked ? d.edges[picked.wire] : undefined;

  /** Điểm của Sơ đồ nằm dưới con trỏ. */
  function pointAt(e: { clientX: number; clientY: number }): Point {
    const r = svg.current!.getBoundingClientRect();
    return { x: camera.x + (e.clientX - r.left) / camera.zoom, y: camera.y + (e.clientY - r.top) / camera.zoom };
  }
  function fit() {
    const r = svg.current!.getBoundingClientRect();
    const b = bounds(history.now);
    const zoom = Math.min(1.2, clampZoom(Math.min((r.width - 80) / b.w, (r.height - 80) / b.h)));
    setCamera({ zoom, x: b.x + b.w / 2 - r.width / 2 / zoom, y: b.y + b.h / 2 - r.height / 2 / zoom });
  }
  function zoomBy(factor: number, at?: { clientX: number; clientY: number }) {
    const r = svg.current!.getBoundingClientRect();
    const [px, py] = at ? [at.clientX - r.left, at.clientY - r.top] : [r.width / 2, r.height / 2];
    setCamera((c) => {
      const zoom = clampZoom(c.zoom * factor);
      return { zoom, x: c.x + px / c.zoom - px / zoom, y: c.y + py / c.zoom - py / zoom };
    });
  }
  const focusBoard = () => svg.current?.focus({ preventScroll: true });
  function focusText() {
    text.current?.focus({ preventScroll: true });
    text.current?.select();
  }

  useLayoutEffect(fit, []);
  useEffect(focusBoard, []);
  useEffect(() => {
    if (fresh.current) focusText();
    fresh.current = false;
  });
  // React nghe `wheel` ở chế độ passive, nên không chặn được trang cuộn theo.
  useEffect(() => {
    const el = svg.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey) return zoomBy(Math.exp(-e.deltaY * 0.0018), e);
      const [dx, dy] = e.shiftKey ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
      setCamera((c) => ({ ...c, x: c.x + dx / c.zoom, y: c.y + dy / c.zoom }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  function put([next, id]: [Diagram, number]) {
    history.change(next);
    setPicked({ node: id });
    fresh.current = true;
  }
  function add(kind: BlockKind) {
    const r = svg.current!.getBoundingClientRect();
    put(addBlock(d, kind, camera.x + r.width / 2 / camera.zoom, camera.y + r.height / 2 / camera.zoom));
    setMode('pick');
  }
  function remove() {
    if (node) history.change(removeBlock(d, node.id));
    else if (wire) history.change(arrange({ ...d, edges: d.edges.filter((e) => e !== wire) }));
    setPicked(null);
    focusBoard();
  }
  function step(back: boolean) {
    if (back) history.undo();
    else history.redo();
    // Dây chọn theo số thứ tự, lùi xong có thể là dây khác.
    setPicked((p) => (p && 'node' in p ? p : null));
    focusBoard();
  }

  function down(e: ReactPointerEvent<SVGSVGElement>) {
    if (drag || (e.button !== 0 && e.button !== 1)) return;
    e.preventDefault();
    focusBoard();
    const id = blockAt(e.target as Element);
    const on = (e.target as Element).closest('[data-wire]')?.getAttribute('data-wire');
    const from = pointAt(e);
    let next: Drag | null = { as: 'pan', from: { x: e.clientX, y: e.clientY }, camera };
    if (e.button === 0 && !space && mode !== 'hand') {
      if (mode === 'wire') next = id === null ? null : { as: 'wire', id, to: from };
      else if (id !== null) {
        setPicked({ node: id });
        next = { as: 'move', id, from, start: d, step: `drag:${++drags}` };
      } else if (on != null) {
        setPicked({ wire: Number(on) });
        next = null;
      } else setPicked(null);
    }
    if (next) e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(next);
  }
  function move(e: ReactPointerEvent) {
    if (drag?.as === 'pan') {
      const { x, y, zoom } = drag.camera;
      setCamera({ zoom, x: x - (e.clientX - drag.from.x) / zoom, y: y - (e.clientY - drag.from.y) / zoom });
    } else if (drag?.as === 'wire') setDrag({ ...drag, to: pointAt(e) });
    else if (drag?.as === 'move') {
      const at = pointAt(e);
      const [dx, dy] = [at.x - drag.from.x, at.y - drag.from.y];
      if (d === drag.start && Math.hypot(dx, dy) * camera.zoom < 4) return;
      history.change(moveBlock(drag.start, drag.id, Math.round(dx / 4) * 4, Math.round(dy / 4) * 4), drag.step);
    }
  }
  function up(e: ReactPointerEvent) {
    setDrag(null);
    if (drag?.as === 'move' && d !== drag.start) history.change(arrange(d), drag.step);
    if (drag?.as !== 'wire') return;
    // Đang giữ con trỏ ở khung vẽ nên `e.target` không phải khối nằm dưới.
    const to = blockAt(document.elementFromPoint(e.clientX, e.clientY));
    const next = to === null ? null : connect(d, drag.id, to);
    if (!next) return;
    history.change(next);
    setPicked({ wire: next.edges.length - 1 });
  }

  function onKey(e: ReactKeyboardEvent) {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const target = e.target as Element;
    const onBoard = target === svg.current;
    /** Phím này là của khung vẽ, không để nơi khác nhận nữa. */
    const take = (run: () => void) => {
      e.preventDefault();
      e.stopPropagation();
      run();
    };
    if (e.ctrlKey) {
      const run = { z: () => step(!e.shiftKey), y: () => step(false), '=': () => zoomBy(1.25), '+': () => zoomBy(1.25), '-': () => zoomBy(0.8), '0': fit }[key];
      return run && take(run);
    }
    if (e.altKey || e.nativeEvent.isComposing) return;
    // Tab ở ô chữ hay trên khung vẽ thì thêm nhánh; ở nút thì vẫn là đi tới nút kế.
    if (key === 'Tab' && node && (onBoard || target === text.current)) return take(() => put(addChild(d, node.id, e.shiftKey)));
    if (target.matches('input, textarea')) {
      if (key === 'Escape' || (key === 'Enter' && target.tagName === 'INPUT')) take(focusBoard);
      return;
    }
    if (!onBoard) return;
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
    if (key === 'Escape' && (picked || mode !== 'pick')) {
      take(() => {
        setPicked(null);
        setMode('pick');
      });
    } else if (key === ' ') take(() => setSpace(true));
    else if ((key === 'Delete' || key === 'Backspace') && (node || wire)) take(remove);
    else if ((key === 'F2' || key === 'Enter') && (node || wire)) take(focusText);
    else if (arrow) {
      take(() => {
        const far = e.shiftKey ? 24 : 4;
        if (node) history.change(moveBlock(d, node.id, arrow[0] * far, arrow[1] * far), `nudge:${node.id}`);
        else setCamera({ ...camera, x: camera.x + (arrow[0] * 60) / camera.zoom, y: camera.y + (arrow[1] * 60) / camera.zoom });
      });
    } else {
      const to = ({ v: 'pick', h: 'hand', c: 'wire' } as Record<string, Mode>)[key];
      if (to) setMode(to);
    }
  }

  const tool = (m: Mode, icon: IconName, label: string, hint: string) => (
    <button type="button" className="ib" aria-label={label} title={hint} aria-pressed={mode === m} onClick={() => setMode(m)}>
      <Icon name={icon} />
    </button>
  );
  const button = (icon: IconName, label: string, hint: string, run: () => void, disabled = false) => (
    <button type="button" className="ib" aria-label={label} title={hint} disabled={disabled} onClick={run}>
      <Icon name={icon} />
    </button>
  );
  const wiring = drag?.as === 'wire' ? { from: d.nodes.find((n) => n.id === drag.id), to: drag.to } : null;
  return (
    <div className="dg" onKeyDown={onKey} onKeyUp={(e) => e.key === ' ' && setSpace(false)}>
      <div className="dg-tools" role="toolbar" aria-label="Công cụ">
        {tool('pick', 'cursor', 'Chọn', 'Chọn, kéo khối (V)')}
        {tool('hand', 'hand', 'Kéo trang', 'Kéo trang (H), hoặc giữ Space')}
        {tool('wire', 'wire', 'Nối dây', 'Nối dây (C)')}
        <span className="dg-rule" />
        {button('undo', 'Lùi lại', 'Lùi lại (Ctrl + Z)', () => step(true), !history.canUndo)}
        {button('redo', 'Làm lại', 'Làm lại (Ctrl + Y)', () => step(false), !history.canRedo)}
        <span className="gap" />
        {button('minus', 'Thu nhỏ', 'Thu nhỏ (Ctrl + -)', () => zoomBy(0.8))}
        <button type="button" className="dg-zoom" title="Về 100%" onClick={() => zoomBy(1 / camera.zoom)}>
          {Math.round(camera.zoom * 100)}%
        </button>
        {button('plus', 'Phóng to', 'Phóng to (Ctrl + =)', () => zoomBy(1.25))}
        {button('fit', 'Vừa khung', 'Thấy cả Sơ đồ (Ctrl + 0)', fit)}
      </div>
      <div className="dg-body">
        <div className="dg-palette" role="toolbar" aria-label="Thêm khối">
          {PALETTE.map(([kind, p]) => (
            <button key={kind} type="button" title={`Thêm ${p.label}`} aria-label={`Thêm ${p.label}`} onClick={() => add(kind)}>
              <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
                <path d={p.icon} stroke={p.color} />
              </svg>
              <span>{p.label}</span>
            </button>
          ))}
        </div>
        <div className="dg-stage">
          <svg
            ref={svg}
            className={`dg-paper ${drag?.as === 'pan' ? 'panning' : space ? 'hand' : mode}`}
            tabIndex={0}
            role="application"
            aria-label="Khung vẽ Sơ đồ"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={() => setDrag(null)}
            onBlur={() => setSpace(false)}
            onDoubleClick={(e) => {
              if (mode !== 'pick') return;
              if ((e.target as Element).closest('[data-node], [data-wire]')) return focusText();
              const at = pointAt(e);
              put(addBlock(d, 'idea', at.x, at.y));
            }}
          >
            <g transform={`scale(${camera.zoom}) translate(${-camera.x} ${-camera.y})`}>
              <DiagramArt diagram={d} picked={picked} live />
              {wiring?.from && <path className="dg-wiring" d={`M${wiring.from.x} ${wiring.from.y}L${wiring.to.x} ${wiring.to.y}`} />}
            </g>
          </svg>
          {node && (
            <div className="dg-panel" role="group" aria-label="Khối đang chọn">
              <label className="field">
                {node.kind === 'note' ? 'Nội dung' : 'Tên'}
                {node.kind === 'note' ? (
                  <textarea ref={text} rows={4} value={node.text} onChange={(e) => history.change(changeBlock(d, node.id, { text: e.target.value }), `text:${node.id}`)} />
                ) : (
                  <input ref={text} value={node.text} maxLength={200} onChange={(e) => history.change(changeBlock(d, node.id, { text: e.target.value }), `text:${node.id}`)} />
                )}
              </label>
              {node.kind in DEVICES && (
                <>
                  <label className="field">
                    Dòng phụ
                    <input value={node.note ?? ''} maxLength={200} placeholder="IP, port, ghi chú" onChange={(e) => history.change(changeBlock(d, node.id, { note: e.target.value }), `note:${node.id}`)} />
                  </label>
                  <label className="field">
                    Loại
                    <select value={node.kind} onChange={(e) => history.change(changeBlock(d, node.id, { kind: e.target.value as Device }))}>
                      {Object.entries(DEVICES).map(([kind, { label }]) => (
                        <option key={kind} value={kind}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <div className="dg-acts">
                <button type="button" title="Thêm một khối nối với khối này (Tab)" onClick={() => put(addChild(d, node.id))}>
                  <Icon name="plus" />
                  Thêm nhánh
                </button>
                <span className="gap" />
                {button('trash', 'Xóa khối', 'Xóa (Delete)', remove)}
              </div>
            </div>
          )}
          {wire && picked && 'wire' in picked && (
            <div className="dg-panel" role="group" aria-label="Dây đang chọn">
              <label className="field">
                Nhãn
                <input ref={text} value={wire.label ?? ''} maxLength={200} placeholder="VLAN 10, 443/tcp" onChange={(e) => history.change(changeWire(d, picked.wire, { label: e.target.value }), `label:${picked.wire}`)} />
              </label>
              <label className="dg-check">
                <input type="checkbox" checked={wire.dash ?? false} onChange={(e) => history.change(changeWire(d, picked.wire, { dash: e.target.checked }))} />
                Nét đứt
              </label>
              <label className="dg-check">
                <input type="checkbox" checked={wire.arrow ?? false} onChange={(e) => history.change(changeWire(d, picked.wire, { arrow: e.target.checked }))} />
                Mũi tên
              </label>
              <div className="dg-acts">
                <span className="gap" />
                {button('trash', 'Xóa dây', 'Xóa (Delete)', remove)}
              </div>
            </div>
          )}
          <p className="dg-tip">{d.nodes.length ? TIP[mode] : 'Bấm một khối ở bên trái để bắt đầu, hoặc bấm đúp vào đây để thêm Ô ý.'}</p>
        </div>
      </div>
    </div>
  );
}

/** Sơ đồ đang sửa và các bước lùi của nó. Đổi thì component gọi hàm này vẽ lại. */
export function useDiagram(start: () => Diagram, onChange?: () => void): DiagramHistory {
  const [, redraw] = useState(0);
  const latest = useRef(onChange);
  latest.current = onChange;
  const [history] = useState(
    () =>
      new DiagramHistory(start(), () => {
        redraw((n) => n + 1);
        latest.current?.();
      }),
  );
  return history;
}
