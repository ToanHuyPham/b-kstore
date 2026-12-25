import { useEffect, useState } from 'react';
import { ApiError } from './api';
import { appState, windowBackdrop, type AppState } from './commands';

type Load = { kind: 'loading' } | { kind: 'ready'; state: AppState } | { kind: 'failed'; error: ApiError };

export function App() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  useEffect(() => {
    appState().then(
      (state) => setLoad({ kind: 'ready', state }),
      (error: ApiError) => setLoad({ kind: 'failed', error }),
    );
  }, []);

  useBackdrop();

  return (
    <div className="app">
      <nav className="side" aria-label="Thư viện">
        <div className="brand">BookStore</div>
        <div className="side-list" />
        <div className="side-foot">
          <span>Tạo Sách</span>
          <span>Thùng rác</span>
          <span>Cài đặt</span>
        </div>
      </nav>
      <main className="center">{load.kind !== 'loading' && <Screen load={load} />}</main>
      {/* Tạm hiện luôn cho thấy đủ ba cột. Khi có màn hình Đọc (ticket 11) chỉ hiện ở Đọc và Viết, theo docs/giao-dien.md. */}
      <aside className="info" aria-label="Thông tin" />
    </div>
  );
}

function Screen({ load }: { load: Exclude<Load, { kind: 'loading' }> }) {
  if (load.kind === 'failed') return <Alert message={load.error.message} />;
  const { state } = load;
  switch (state.screen) {
    case 'start':
      return <h1>Bắt đầu</h1>;
    case 'home':
      return <h1>Tất cả Sách</h1>;
    case 'library_error':
      return <Alert message={state.error.message} />;
  }
}

function Alert({ message }: { message: string }) {
  return (
    <p className="alert" role="alert">
      {message}
    </p>
  );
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
