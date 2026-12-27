import { useEffect, useState } from 'react';
import logo from '../../src-tauri/icons/nguon.svg';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { appState, windowBackdrop, type AppState, type RestoredLibrary } from './commands';
import { Library } from './Library';
import { LibraryError } from './LibraryError';
import { RestoredDialog } from './RestoredDialog';
import { Start } from './Start';

type StartupLoad = { kind: 'loading' } | { kind: 'ready'; state: AppState } | { kind: 'failed'; error: ApiError };

export function App() {
  const [load, setLoad] = useState<StartupLoad>({ kind: 'loading' });

  /** Thư viện vừa khôi phục, để báo kết quả trên màn hình chính của nó. */
  const [restored, setRestored] = useState<RestoredLibrary | null>(null);

  const show = (state: AppState) => setLoad({ kind: 'ready', state });
  const showRestored = (r: RestoredLibrary) => {
    setRestored(r);
    show(r.state);
  };

  useEffect(() => {
    appState().then(
      show,
      (error: ApiError) => setLoad({ kind: 'failed', error }),
    );
  }, []);

  useBackdrop();

  // Thư viện đang mở thì cột trái có danh sách Sách, nên Library tự dựng cả ba cột.
  if (load.kind === 'ready' && load.state.screen === 'home') {
    return (
      <>
        <Library key={load.state.library_path} onRestored={showRestored} />
        {restored && <RestoredDialog result={restored} onClose={() => setRestored(null)} />}
      </>
    );
  }

  return (
    <div className="app">
      <nav className="side" aria-label="Thư viện">
        <div className="brand">
          <img className="logo" src={logo} alt="" />
          BokStorage
        </div>
        <div className="side-list" />
        <div className="side-foot">
          <span>Tạo Sách</span>
          <span>Thùng rác</span>
          <span>Cài đặt</span>
        </div>
      </nav>
      <main className="center">{load.kind !== 'loading' && <Screen load={load} onState={show} onRestored={showRestored} />}</main>
    </div>
  );
}

type ScreenProps = {
  load: Exclude<StartupLoad, { kind: 'loading' }>;
  onState: (state: AppState) => void;
  onRestored: (r: RestoredLibrary) => void;
};

function Screen({ load, onState, onRestored }: ScreenProps) {
  if (load.kind === 'failed') return <Alert message={load.error.message} />;
  const { state } = load;
  switch (state.screen) {
    case 'start':
      return <Start suggestedPath={state.suggested_path} onState={onState} onRestored={onRestored} />;
    case 'home':
      return null; // App đã dựng Library ở trên
    case 'library_error':
      return <LibraryError state={state} onState={onState} onRestored={onRestored} />;
  }
}

/**
 * Hỏi Rust nền cửa sổ là Mica hay nền đặc, rồi ghi vào <html data-backdrop>.
 * Hỏi lại mỗi lần cửa sổ được focus, vì người dùng có thể vừa đổi Transparency effects trong Windows.
 */
function useBackdrop() {
  useEffect(() => {
    const root = document.documentElement;
    let alive = true;
    const refresh = () =>
      windowBackdrop().then(
        (b) => alive && (root.dataset.backdrop = b),
        () => alive && (root.dataset.backdrop = 'solid'),
      );
    root.dataset.backdrop ??= 'solid';
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      alive = false;
      window.removeEventListener('focus', refresh);
    };
  }, []);
}
