import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { Dialog } from './Dialog';

/** Phần Bài viết đưa cho hộp vẽ, dù là vẽ tay hay Sơ đồ. */
export type DrawingProps = {
  isNew: boolean;
  /** Đưa hình vào bài. Lỗi thì hộp vẽ ở lại, chưa mất gì. */
  onDone: (svg: string) => Promise<void>;
  onClose: () => void;
  /** Hình đang vẽ, để rời màn hình Viết giữa chừng thì vẫn giữ. Trả về `null` là chưa vẽ gì thêm. */
  current: MutableRefObject<(() => string | null) | null>;
};

type Props = DrawingProps & {
  title: string;
  size: 'sketch' | 'diagram';
  /** Đã vẽ gì đó, nên đóng thì phải hỏi lại. */
  changed: boolean;
  empty: boolean;
  svg: () => string;
  children: ReactNode;
};

/** Khung ngoài của hộp vẽ trong Bài viết: chèn, báo lỗi, hỏi lại khi đóng. */
export function DrawingDialog({ isNew, onDone, onClose, current, title, size, changed, empty, svg, children }: Props) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const latest = useRef(() => null as string | null);
  latest.current = () => (changed && !empty ? svg() : null);
  useEffect(() => {
    current.current = () => latest.current();
    return () => void (current.current = null);
  }, [current]);

  async function done() {
    setBusy(true);
    setError(null);
    try {
      await onDone(svg());
    } catch (e) {
      setBusy(false);
      setError(`Không chèn được hình. ${(e as ApiError).message}`);
    }
  }

  const close = () => (changed ? setAsking(true) : onClose());
  return (
    <Dialog
      title={title}
      size={size}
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
            <button type="button" className="primary" disabled={busy || empty} onClick={() => void done()}>
              {isNew ? 'Chèn vào bài' : 'Xong'}
            </button>
          </>
        )
      }
    >
      {children}
      {error && <Alert message={error} />}
    </Dialog>
  );
}
