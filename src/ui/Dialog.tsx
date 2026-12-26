import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Icon } from './icons';

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  wide?: boolean;
  /** Hộp vẽ, cỡ riêng trong styles.css. */
  size?: 'sketch' | 'diagram';
  /** Bỏ nút X, khi chân hộp đã có nút tên Đóng làm việc khác. */
  noX?: boolean;
};

/** Hộp thoại giữa màn hình. Esc hay nút X là đóng. */
export function Dialog({ title, onClose, children, footer, wide, size, noX }: Props) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Ô bên trong có thể đã tự nhận bàn phím.
    if (box.current?.contains(document.activeElement)) return;
    const first = box.current?.querySelector<HTMLElement>('input:not([disabled]), textarea, button:not(.dlg-x)');
    first?.focus();
  }, []);

  // Nút vừa bấm biến mất (ví dụ Hoàn tác) thì bàn phím rơi về trang, Esc vẫn phải đóng hộp thoại trên cùng.
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.activeElement !== document.body) return;
      if ([...document.querySelectorAll('[role="dialog"]')].at(-1) === box.current) latest.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        className={`dlg${wide ? ' wide' : ''}${size ? ` ${size}-dlg` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <header>
          <h2 id={titleId}>{title}</h2>
          {!noX && (
            <button type="button" className="ib dlg-x" aria-label="Đóng" onClick={onClose}>
              <Icon name="x" />
            </button>
          )}
        </header>
        <div className="dlg-body">{children}</div>
        <footer>{footer}</footer>
      </div>
    </div>
  );
}

type ConfirmProps = { title: string; message: string; action: string; busy?: boolean; onConfirm: () => void; onClose: () => void };

/** Hỏi lại trước một việc khó lấy lại, ví dụ xóa. */
export function ConfirmDialog({ title, message, action, busy, onConfirm, onClose }: ConfirmProps) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <span className="gap" />
          <button type="button" onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="primary danger" disabled={busy} onClick={onConfirm}>
            {action}
          </button>
        </>
      }
    >
      <p className="lead">{message}</p>
    </Dialog>
  );
}
