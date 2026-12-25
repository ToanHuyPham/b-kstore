import { Alert } from './Alert';
import { appState, folderPick, libraryOpen, type AppState } from './commands';
import { RestoreButton } from './Start';
import { useStateAction } from './useStateAction';

type Props = { state: Extract<AppState, { screen: 'library_error' }>; onState: (s: AppState) => void };

/** Thư viện đã dùng lần trước không mở được (US-02). Dữ liệu còn nguyên, nên không mời tạo Thư viện mới. */
export function LibraryError({ state, onState }: Props) {
  const { busy, error, run } = useStateAction(onState);
  const chooseOther = () =>
    run(async () => {
      const path = await folderPick(state.library_path);
      return path ? libraryOpen(path) : null;
    });

  return (
    <div className="start">
      <h1>Không mở được Thư viện</h1>
      <Alert message={(error ?? state.error).message} />
      <div className="row">
        <button type="button" className="primary" disabled={busy} onClick={() => run(appState)}>
          Thử lại
        </button>
        <button type="button" disabled={busy} onClick={chooseOther}>
          Chọn thư mục khác
        </button>
        <RestoreButton />
      </div>
    </div>
  );
}
