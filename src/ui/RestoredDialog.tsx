import { useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { backupRun, folderPick, settingsUpdate, type RestoredLibrary } from './commands';
import { Dialog } from './Dialog';
import { restoredLibraryText } from './text';

/** Kết quả Khôi phục từ backup (US-35), hiện trên Thư viện vừa khôi phục. */
export function RestoredDialog({ result, onClose }: { result: RestoredLibrary; onClose: () => void }) {
  const { state, damaged, covers, missing_backup_folder: missing } = result;
  const [error, setError] = useState<ApiError | null>(null);

  /** Máy mới không có thư mục backup cũ: chọn thư mục khác rồi backup luôn. */
  async function choose() {
    setError(null);
    try {
      const folder = await folderPick(null);
      if (folder === null) return;
      await settingsUpdate({ backup_folder: folder });
      await backupRun();
      onClose();
    } catch (e) {
      setError(e as ApiError);
    }
  }

  return (
    <Dialog
      title="Khôi phục từ backup"
      onClose={onClose}
      noX
      footer={
        <>
          <span className="gap" />
          {missing && (
            <button type="button" onClick={choose}>
              Chọn thư mục backup
            </button>
          )}
          <button type="button" className="primary" onClick={onClose}>
            Đóng
          </button>
        </>
      }
    >
      {error && <Alert message={error.message} />}
      <p className="lead">{restoredLibraryText(damaged.length)}</p>
      {damaged.length > 0 && (
        <ul className="lost" aria-label="Tài liệu mất File gốc">
          {damaged.map((name, i) => (
            <li key={i}>{name}</li>
          ))}
        </ul>
      )}
      {damaged.length > 0 && <p>Còn file đó ở chỗ khác thì mở Tài liệu rồi bấm Thay file để lấy lại.</p>}
      {covers.length > 0 && <p>Sách mất ảnh bìa: {covers.join(', ')}.</p>}
      {state.screen === 'home' && <p className="hint">Thư viện nằm ở {state.library_path}.</p>}
      {missing && <p>Không thấy thư mục backup cũ {missing} trên máy này. Hãy chọn lại.</p>}
    </Dialog>
  );
}
