import { useEffect, useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { folderPick, libraryCheckPath, type PathCheck } from './commands';

type Props = {
  /** `id` của ô đường dẫn, để gắn nhãn. */
  id: string;
  label: string;
  start: string | null;
  disabled: boolean;
  /** Thư mục dùng được, hoặc `null` khi chưa chọn, không trống, hay nằm trong OneDrive mà chưa đồng ý. */
  onChange: (path: string | null) => void;
};

/** Chọn thư mục trống để đặt Thư viện: tạo mới (US-01) hoặc khôi phục từ backup (US-35). */
export function LibraryPlace({ id, label, start, disabled, onChange }: Props) {
  // Là object để chọn lại đúng thư mục cũ thì vẫn kiểm lại, ví dụ sau khi dọn file trong đó.
  const [place, setPlace] = useState({ path: start ?? '' });
  const [check, setCheck] = useState<PathCheck | null>(null);
  const [oneDriveAccepted, setOneDriveAccepted] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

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

  const usable = check !== null && check.error === null;
  const chosen = usable && (!check.onedrive || oneDriveAccepted) ? place.path : null;
  useEffect(() => onChange(chosen), [chosen]);

  async function choose() {
    setError(null);
    try {
      const path = await folderPick(place.path || null);
      if (path) setPlace({ path });
    } catch (e) {
      setError(e as ApiError);
    }
  }

  return (
    <>
      <label htmlFor={id}>{label}</label>
      <div className="row">
        <input id={id} value={place.path} readOnly spellCheck={false} />
        <button type="button" disabled={disabled} onClick={choose}>
          Chọn thư mục
        </button>
      </div>
      {error && <Alert message={error.message} />}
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
    </>
  );
}
