import { Alert } from './Alert';
import { appState, pickAndOpenLibrary, type AppState, type RestoredLibrary } from './commands';
import { RestoreButton } from './RestoreDialog';
import { useStateAction } from './useStateAction';

type Props = {
  state: Extract<AppState, { screen: 'library_error' }>;
  onState: (s: AppState) => void;
  onRestored: (r: RestoredLibrary) => void;
};

/**
 * Thư viện đã dùng lần trước không mở được (US-02). "Tạo Thư viện mới" chỉ đưa về Bắt đầu:
 * chưa bấm Tạo ở đó thì app vẫn nhớ Thư viện cũ.
 */
export function LibraryError({ state, onState, onRestored }: Props) {
  const { busy, error, run } = useStateAction(onState);

  return (
    <div className="start">
      <h1>Không mở được Thư viện</h1>
      <Alert message={(error ?? state.error).message} />
      <div className="row">
        <button type="button" className="primary" disabled={busy} onClick={() => run(appState)}>
          Thử lại
        </button>
        <button type="button" disabled={busy} onClick={() => run(() => pickAndOpenLibrary(state.library_path))}>
          Chọn thư mục khác
        </button>
        <RestoreButton disabled={busy} onRestored={onRestored} />
        <button
          type="button"
          disabled={busy}
          onClick={() => onState({ screen: 'start', suggested_path: state.suggested_path })}
        >
          Tạo Thư viện mới
        </button>
      </div>
    </div>
  );
}
