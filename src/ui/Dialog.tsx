import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Icon } from './icons';

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  wide?: boolean;
  /** Bỏ nút X, khi chân hộp đã có nút tên Đóng làm việc khác. */
  noX?: boolean;
};

/** Hộp thoại giữa màn hình. Esc hay nút X là đóng. */
export function Dialog({ title, onClose, children, footer, wide, noX }: Props) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const first = box.current?.querySelector<HTMLElement>('input:not([disabled]), textarea, button:not(.dlg-x)');
    first?.focus();
  }, []);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        className={`dlg${wide ? ' wide' : ''}`}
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
