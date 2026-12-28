import { Dialog } from './Dialog';
import { SHORTCUTS } from './keys';

/** Bảng Phím tắt (US-55), mở bằng Ctrl + / hoặc từ Cài đặt. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog
      title="Phím tắt"
      onClose={onClose}
      noX
      wide
      footer={
        <>
          <span className="gap" />
          <button type="button" onClick={onClose}>
            Đóng
          </button>
        </>
      }
    >
      {SHORTCUTS.map(({ title, keys }) => (
        <section key={title} className="shortcuts">
          <h3>{title}</h3>
          <dl>
            {keys.map(([key, does]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{does}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </Dialog>
  );
}
