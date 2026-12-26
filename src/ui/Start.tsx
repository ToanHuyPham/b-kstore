import { useState } from 'react';
import { Alert } from './Alert';
import { libraryCreate, pickAndOpenLibrary, type AppState, type RestoredLibrary } from './commands';
import { LibraryPlace } from './LibraryPlace';
import { RestoreButton } from './RestoreDialog';
import { useStateAction } from './useStateAction';

type Props = { suggestedPath: string | null; onState: (s: AppState) => void; onRestored: (r: RestoredLibrary) => void };

/** Màn hình Bắt đầu: tạo Thư viện mới, mở Thư viện có sẵn, hoặc khôi phục từ backup (US-01). */
export function Start({ suggestedPath, onState, onRestored }: Props) {
  const [path, setPath] = useState<string | null>(null);
  const { busy, error, run } = useStateAction(onState);

  return (
    <div className="start">
      <h1>Bắt đầu</h1>
      <p className="muted">Thư viện là một thư mục trên máy này, chứa mọi Sách của bạn.</p>
      {error && <Alert message={error.message} />}

      <section className="card">
        <h2>Tạo Thư viện mới</h2>
        <LibraryPlace id="library-path" label="Nơi lưu Thư viện" start={suggestedPath} disabled={busy} onChange={setPath} />
        <button
          type="button"
          className="primary"
          disabled={busy || path === null}
          onClick={() => path !== null && run(() => libraryCreate(path))}
        >
          Tạo
        </button>
      </section>

      <div className="row">
        <button type="button" disabled={busy} onClick={() => run(() => pickAndOpenLibrary(null))}>
          Mở Thư viện có sẵn
        </button>
        <RestoreButton disabled={busy} onRestored={onRestored} />
      </div>
    </div>
  );
}
