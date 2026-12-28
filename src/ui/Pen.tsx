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
  /** Nút Dán ảnh: cửa sổ hẹp thì nó chỉ còn ở thanh bút. */
  extra?: ReactNode;
};

/** Cầm bút khi đọc (US-49, US-53): nút Bút, thanh bút nổi, phím Esc và Ctrl + Z. */
export function usePen({ ink, title, themed, extra }: Options): {
  tool: Tool | null;
  setTool: (t: Tool | null) => void;
  setCanUndo: (can: boolean) => void;
  button: ReactNode;
  /** Các bút và nút Xong, chưa có khung ngoài. */
  tools: ReactNode;
  bar: ReactNode;
  /** Phím bấm trong Khung đọc không tới được cửa sổ của app nên phải chuyển vào đây. */
  onKey: (e: KeyboardEvent) => void;
} {
  const [tool, setTool] = useState<Tool | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const strokes = useRef(ink);
  strokes.current = ink;
  const holding = tool !== null;

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as Element).closest?.('input, textarea, [contenteditable=true], [role=dialog]')) return;
    if (e.key === 'Escape' && holding) setTool(null);
    // Không cầm bút cũng hoàn tác được: vừa dời hay vừa xóa một Ảnh dán.
    else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && (holding || strokes.current.current?.canUndo)) strokes.current.current?.undo();
    else return;
    e.preventDefault();
  };
  const key = useRef(onKey);
  key.current = onKey;
  useEffect(() => {
    const press = (e: KeyboardEvent) => key.current(e);
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);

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
      {extra}
      <button type="button" title="Cất bút (Esc)" onClick={() => setTool(null)}>
        Xong
      </button>
    </>
  );
  return {
    tool,
    onKey,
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
