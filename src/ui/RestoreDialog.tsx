import { useEffect, useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { backupRestore, backupSnapshots, folderPick, type RestoredLibrary, type Snapshot } from './commands';
import { Dialog } from './Dialog';
import { LibraryPlace } from './LibraryPlace';
import { fileSize, shortDateTime } from './text';
import { closeWindow, onCloseRequested, onJobProgress } from './windowEvents';

type Props = {
  /** Thư mục backup đang dùng, để hiện sẵn các bản trong đó. */
  folder: string | null;
  onRestored: (r: RestoredLibrary) => void;
  onClose: () => void;
};

/** Khôi phục từ backup (US-35): chọn thư mục backup, chọn một bản, chọn thư mục trống cho Thư viện mới. */
export function RestoreDialog({ folder: startFolder, onRestored, onClose }: Props) {
  const [folder, setFolder] = useState(startFolder);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [chosen, setChosen] = useState<Snapshot | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  /** Vừa bấm đóng cửa sổ giữa lúc khôi phục. */
  const [asking, setAsking] = useState(false);
  const busy = progress !== null;

  async function look(path: string) {
    setFolder(path);
    setError(null);
    setSnapshots([]);
    setChosen(null);
    try {
      const found = await backupSnapshots(path);
      setSnapshots(found);
      setChosen(found[0]);
    } catch (e) {
      setError(e as ApiError);
    }
  }

  useEffect(() => {
    if (startFolder !== null) void look(startFolder);
  }, []);

  useEffect(() => {
    if (!busy) return;
    const stops = [
      onJobProgress(({ job, done, total }) => {
        if (job === 'restore') setProgress({ done, total });
      }),
      onCloseRequested(() => setAsking(true)),
    ];
    return () => stops.forEach((stop) => stop());
  }, [busy]);

  async function choose() {
    try {
      const path = await folderPick(folder);
      if (path) await look(path);
    } catch (e) {
      setError(e as ApiError);
    }
  }

  async function restore() {
    if (!chosen || !target) return;
    setError(null);
    setProgress({ done: 0, total: 0 });
    try {
      onRestored(await backupRestore(chosen.path, target));
    } catch (e) {
      setError(e as ApiError);
      setProgress(null);
      setAsking(false);
    }
  }

  // Thư mục backup dùng chung cho nhiều Thư viện thì phải ghi rõ bản nào của Thư viện nào.
  const many = new Set(snapshots.map((s) => s.library_path)).size > 1;

  return (
    <Dialog
      title="Khôi phục từ backup"
      onClose={() => !busy && onClose()}
      noX
      wide
      footer={
        <>
          <span className="gap" />
          {asking && (
            <button type="button" className="primary danger" onClick={() => void closeWindow()}>
              Vẫn đóng app
            </button>
          )}
          <button type="button" disabled={busy} onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="primary" disabled={busy || !chosen || !target} onClick={restore}>
            Khôi phục
          </button>
        </>
      }
    >
      {progress && (
        <p role="status">{progress.total ? `Đang khôi phục: ${progress.done}/${progress.total} file` : 'Đang kiểm bản backup…'}</p>
      )}
      {asking && <Alert message="Đang khôi phục. Đóng app bây giờ thì phải làm lại từ đầu." />}
      {/* Chỉ giấu đi, để khôi phục không được thì các lựa chọn vẫn còn. */}
      <div className="restore" hidden={busy}>
        {error && <Alert message={error.message} />}
        <label htmlFor="backup-folder">Thư mục backup</label>
        <div className="row">
          <input id="backup-folder" value={folder ?? ''} readOnly spellCheck={false} />
          <button type="button" onClick={choose}>
            Chọn thư mục backup
          </button>
        </div>
        {snapshots.length > 0 && (
          <fieldset className="snapshots">
            <legend>Bản backup</legend>
            {snapshots.map((s) => (
              <label key={s.path}>
                <input type="radio" name="snapshot" checked={s === chosen} onChange={() => setChosen(s)} />
                <span>
                  <b>{shortDateTime(s.created_at)}</b>
                  {`, ${s.book_count} Sách, ${s.document_count} Tài liệu, ${fileSize(s.size_bytes)}`}
                  {many && <small>{s.library_path}</small>}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {snapshots.length > 0 && (
          <LibraryPlace id="restore-path" label="Thư mục trống cho Thư viện mới" start={null} disabled={false} onChange={setTarget} />
        )}
        <p className="hint">Thư viện đang có vẫn nằm nguyên chỗ cũ, không bị ghi đè.</p>
      </div>
    </Dialog>
  );
}

/** Nút mở hộp Khôi phục, ở màn hình Bắt đầu và lúc Thư viện không mở được. */
export function RestoreButton({ disabled, onRestored }: { disabled: boolean; onRestored: (r: RestoredLibrary) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => setOpen(true)}>
        Khôi phục từ backup
      </button>
      {open && <RestoreDialog folder={null} onRestored={onRestored} onClose={() => setOpen(false)} />}
    </>
  );
}
