import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Pen } from './commands';
import { Icon } from './icons';
import { InkTools } from './InkTools';
import type { Strokes, Tool } from './read/ink';

/** Bút dùng gần nhất, nhớ tới khi tắt app. */
let lastPen: Pen = 'red';

type Options = {
  /** Các nét của Tài liệu đang mở. */
  ink: { readonly current: Strokes | null };
  title: string;
  /** Nền có thể tối: ô màu trên thanh bút đổi theo màu nét. */
  themed?: boolean;
};

/** Cầm bút khi đọc (US-49, US-53): nút Bút, thanh bút nổi, phím Esc và Ctrl + Z. */
export function usePen({ ink, title, themed }: Options): {
  tool: Tool | null;
  setTool: (t: Tool | null) => void;
  setCanUndo: (can: boolean) => void;
  button: ReactNode;
  /** Các bút và nút Xong, chưa có khung ngoài. */
  tools: ReactNode;
  bar: ReactNode;
} {
  const [tool, setTool] = useState<Tool | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const strokes = useRef(ink);
  strokes.current = ink;
  const holding = tool !== null;

  useEffect(() => {
    if (!holding) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('input, textarea, [contenteditable=true], [role=dialog]')) return;
      if (e.key === 'Escape') setTool(null);
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') strokes.current.current?.undo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [holding]);

  const tools = tool && (
    <>
      <InkTools
        tool={tool}
        canUndo={canUndo}
        onTool={(t) => {
          if (t !== 'eraser') lastPen = t;
          setTool(t);
        }}
        onUndo={() => ink.current?.undo()}
      />
      <button type="button" title="Cất bút (Esc)" onClick={() => setTool(null)}>
        Xong
      </button>
    </>
  );
  return {
    tool,
    tools,
    setTool,
    setCanUndo,
    button: (
      <button type="button" className="ib" aria-label="Bút" title={title} aria-pressed={holding} onClick={() => setTool(tool ? null : lastPen)}>
        <Icon name="ink" />
      </button>
    ),
    bar: tool && (
      <div className="ink-dock">
        <div className={themed ? 'ink-bar themed' : 'ink-bar'} role="toolbar" aria-label="Bút" onMouseDown={(e) => e.preventDefault()}>
          {tools}
        </div>
      </div>
    ),
  };
}
