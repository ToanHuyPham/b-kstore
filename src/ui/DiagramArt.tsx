import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { bounds, DATA_ID, DEVICES, FONT, isRoot, labelWidth, noteLines, sizeOf, toData, wirePath, type Block, type Diagram } from '../edit/diagram';

/** Khối hoặc dây đang chọn. */
export type Picked = { node: number } | { wire: number } | null;

const INK = '#1f1b16';
const MUTED = '#6f675d';
const LINE = '#8a8177';
const PICKED = '#9a3412';

/**
 * Hình của Sơ đồ. Màu và font ghi thẳng vào từng thẻ, vì file .svg xem như ảnh thì không có CSS của app.
 * Nền luôn trắng nên màu không đổi theo nền tối. `live` là đang sửa: thẻ có mã khối, dây để bấm vào được.
 */
export function DiagramArt({ diagram, picked = null, live = false }: { diagram: Diagram; picked?: Picked; live?: boolean }) {
  return (
    <g fontFamily={FONT} fill="none" strokeLinecap="round" strokeLinejoin="round">
      {diagram.edges.map((e, i) => {
        const w = wirePath(diagram, e);
        const color = picked && 'wire' in picked && picked.wire === i ? PICKED : LINE;
        return (
          w && (
            <g key={i} data-wire={live ? i : undefined}>
              {live && <path d={w.path} stroke="transparent" strokeWidth={16} />}
              <path d={w.path} stroke={color} strokeWidth={2} strokeDasharray={e.dash ? '6 6' : undefined} />
              {w.arrow && <path d={w.arrow} fill={color} stroke={color} />}
            </g>
          )
        );
      })}
      {diagram.nodes.map((n) => (
        <g key={n.id} data-node={live ? n.id : undefined}>
          <BlockArt diagram={diagram} block={n} on={!!picked && 'node' in picked && picked.node === n.id} />
        </g>
      ))}
      {diagram.edges.map((e, i) => {
        const w = e.label ? wirePath(diagram, e) : null;
        if (!w) return null;
        const width = labelWidth(e.label!);
        return (
          <g key={i} data-wire={live ? i : undefined}>
            <rect x={w.middle.x - width / 2} y={w.middle.y - 11} width={width} height={22} rx={5} fill="#fff" />
            <text x={w.middle.x} y={w.middle.y + 4.5} fontSize={12.5} fill={MUTED} textAnchor="middle">
              {e.label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function BlockArt({ diagram, block: n, on }: { diagram: Diagram; block: Block; on: boolean }) {
  const { w, h } = sizeOf(diagram, n);
  const [x, y] = [n.x - w / 2, n.y - h / 2];
  const stroke = on ? PICKED : undefined;
  const width = on ? 2.5 : 1.5;
  if (n.kind === 'note') {
    return (
      <>
        <rect x={x} y={y} width={w} height={h} rx={4} fill="#fff4d6" stroke={stroke ?? '#e3cf94'} strokeWidth={width} />
        {noteLines(n.text).map((line, i) => (
          <text key={i} x={x + 12} y={y + 26 + i * 20} fontSize={14} fill={INK}>
            {line}
          </text>
        ))}
      </>
    );
  }
  if (n.kind === 'idea') {
    const root = isRoot(diagram, n);
    return (
      <>
        <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={root ? INK : '#f3f1ec'} stroke={stroke ?? (root ? INK : '#cfc8bd')} strokeWidth={width} />
        <text x={n.x} y={n.y + (root ? 6 : 5)} fontSize={root ? 17 : 14.5} fontWeight={root ? 700 : 500} fill={root ? '#fff' : INK} textAnchor="middle">
          {n.text}
        </text>
      </>
    );
  }
  const device = DEVICES[n.kind];
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={10} fill="#fff" stroke={stroke ?? '#cfc8bd'} strokeWidth={width} />
      <path d={device.icon} transform={`translate(${x + 14} ${n.y - 12})`} stroke={device.color} strokeWidth={1.7} />
      <text x={x + 50} y={n.note ? n.y - 4 : n.y + 5} fontSize={14} fontWeight={600} fill={INK}>
        {n.text}
      </text>
      {n.note && (
        <text x={x + 50} y={n.y + 15} fontSize={12.5} fill={MUTED}>
          {n.note}
        </text>
      )}
    </>
  );
}

const MARGIN = 24;

/** File .svg của Sơ đồ: hình để app khác xem, kèm dữ liệu để sửa tiếp. */
export function toSvg(diagram: Diagram): string {
  const { x, y, w, h } = bounds(diagram);
  const box = [x - MARGIN, y - MARGIN, w + 2 * MARGIN, h + 2 * MARGIN].map(Math.round);
  const holder = document.createElement('div');
  const root = createRoot(holder);
  flushSync(() =>
    root.render(
      <svg width={box[2]} height={box[3]} viewBox={box.join(' ')}>
        <metadata id={DATA_ID}>{toData(diagram)}</metadata>
        <rect x={box[0]} y={box[1]} width={box[2]} height={box[3]} fill="#fff" />
        <DiagramArt diagram={diagram} />
      </svg>,
    ),
  );
  const svg = new XMLSerializer().serializeToString(holder.firstElementChild!);
  root.unmount();
  return `${svg}\n`;
}
