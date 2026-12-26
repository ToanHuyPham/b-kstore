import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';

/** Nút ⋯ mở danh sách thao tác. Bấm ra ngoài, bấm một mục hoặc Esc là đóng. */
export function MoreMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    // Bấm vào Khung đọc thì trang chỉ biết là mình vừa mất bàn phím.
    const blur = () => setOpen(false);
    document.addEventListener('mousedown', close);
    window.addEventListener('blur', blur);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('blur', blur);
    };
  }, [open]);

  return (
    <div className="more" ref={box} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <button
        type="button"
        className="ib"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div className="menu" role="menu" onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}
