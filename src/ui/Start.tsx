import { useEffect, useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { folderPick, libraryCheckPath, libraryCreate, libraryOpen, type AppState, type PathCheck } from './commands';
import { useStateAction } from './useStateAction';

/** Màn hình Bắt đầu: tạo Thư viện mới, mở Thư viện có sẵn, hoặc khôi phục từ backup (US-01). */
export function Start({ suggestedPath, onState }: { suggestedPath: string | null; onState: (s: AppState) => void }) {
  // Là object để chọn lại đúng thư mục cũ thì vẫn kiểm lại, ví dụ sau khi dọn file trong đó.
  const [place, setPlace] = useState({ path: suggestedPath ?? '' });
  const [check, setCheck] = useState<PathCheck | null>(null);
  const [oneDriveAccepted, setOneDriveAccepted] = useState(false);
  const { busy, error, run } = useStateAction(onState);

  useEffect(() => {
    setCheck(null);
    setOneDriveAccepted(false);
    if (!place.path) return;
    let current = true;
    libraryCheckPath(place.path).then(
      (result) => current && setCheck(result),
      (e: ApiError) => current && setCheck({ onedrive: false, error: e }),
    );
    return () => {
      current = false;
    };
  }, [place]);

  const choosePlace = () =>
    run(async () => {
      const path = await folderPick(place.path || null);
      if (path) setPlace({ path });
      return null;
    });
  const openExisting = () =>
    run(async () => {
      const path = await folderPick(null);
      return path ? libraryOpen(path) : null;
    });

  const usable = check !== null && check.error === null;
  const canCreate = usable && (!check.onedrive || oneDriveAccepted) && !busy;

  return (
    <div className="start">
      <h1>Bắt đầu</h1>
      <p className="muted">Thư viện là một thư mục trên máy này, chứa mọi Sách của bạn.</p>
      {error && <Alert message={error.message} />}

      <section className="card">
        <h2>Tạo Thư viện mới</h2>
        <label htmlFor="library-path">Nơi lưu Thư viện</label>
        <div className="row">
          <input id="library-path" value={place.path} readOnly spellCheck={false} />
          <button type="button" disabled={busy} onClick={choosePlace}>
            Chọn thư mục
          </button>
        </div>
        {check?.error && <Alert message={check.error.message} />}
        {usable && check.onedrive && (
          <div className="warning" role="alert">
            <p>OneDrive có thể làm hỏng database khi đang sync. Nên chọn thư mục khác.</p>
            {!oneDriveAccepted && (
              <button type="button" onClick={() => setOneDriveAccepted(true)}>
                Vẫn dùng thư mục này
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          className="primary"
          disabled={!canCreate}
          onClick={() => run(() => libraryCreate(place.path))}
        >
          Tạo
        </button>
      </section>

      <div className="row">
        <button type="button" disabled={busy} onClick={openExisting}>
          Mở Thư viện có sẵn
        </button>
        <RestoreButton />
      </div>
    </div>
  );
}

/** Khôi phục từ backup làm ở ticket 25. Tới lúc đó nút này tắt. */
export function RestoreButton() {
  return (
    <button type="button" disabled title="Bản này chưa khôi phục được từ backup">
      Khôi phục từ backup
    </button>
  );
}
