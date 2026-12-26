import type { CSSProperties } from 'react';
import type { Pen } from './commands';
import { Icon } from './icons';
import { PEN_COLOR, type Tool } from './read/ink';

const PEN_LABEL: Record<Pen, string> = { red: 'Bút đỏ', blue: 'Bút xanh dương', green: 'Bút xanh lá', black: 'Bút đen', marker: 'Bút dạ vàng' };

type Props = { tool: Tool; canUndo: boolean; onTool: (t: Tool) => void; onUndo: () => void };

/** Các bút, Tẩy và Hoàn tác, dùng khi vẽ lên Trang và khi vẽ tay trong Bài viết. */
export function InkTools({ tool, canUndo, onTool, onUndo }: Props) {
  return (
    <>
      {(Object.keys(PEN_LABEL) as Pen[]).map((p) => (
        <button
          key={p}
          type="button"
          className={`pen-dot ${p}`}
          style={{ '--pen': PEN_COLOR[p] } as CSSProperties}
          aria-label={PEN_LABEL[p]}
          title={PEN_LABEL[p]}
          aria-pressed={tool === p}
          onClick={() => onTool(p)}
        />
      ))}
      <button type="button" className="ib" aria-label="Tẩy" title="Tẩy: chạm vào nét nào thì xóa cả nét đó" aria-pressed={tool === 'eraser'} onClick={() => onTool('eraser')}>
        <Icon name="eraser" />
      </button>
      <button type="button" className="ib" aria-label="Hoàn tác" title="Hoàn tác (Ctrl + Z)" disabled={!canUndo} onClick={onUndo}>
        <Icon name="undo" />
      </button>
    </>
  );
}
