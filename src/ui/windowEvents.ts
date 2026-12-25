/**
 * Event của cửa sổ mà Tauri gửi cho giao diện: kéo file từ File Explorer vào, bấm nút đóng cửa sổ.
 * Ngoài app (test, trình duyệt) không có Tauri thì không nghe gì.
 */
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';

/** Kéo file vào cửa sổ. `x`, `y` là tọa độ CSS trong cửa sổ; `paths` chỉ có khi thả. */
export type FileDrop = { type: 'over' | 'drop' | 'leave'; x: number; y: number; paths: string[] };

/** Nghe kéo thả file. Trả về hàm thôi nghe. */
export function onFileDrop(handler: (e: FileDrop) => void): () => void {
  return listen(() =>
    getCurrentWebview().onDragDropEvent(({ payload: p }) => {
      if (p.type === 'leave') return handler({ type: 'leave', x: 0, y: 0, paths: [] });
      // Tauri báo tọa độ theo pixel màn hình; CSS dùng pixel đã chia tỉ lệ.
      const ratio = window.devicePixelRatio || 1;
      const at = { x: p.position.x / ratio, y: p.position.y / ratio };
      handler(p.type === 'drop' ? { type: 'drop', ...at, paths: p.paths } : { type: 'over', ...at, paths: [] });
    }),
  );
}

/**
 * Chặn nút đóng cửa sổ và gọi `handler` thay vào. Chỉ nghe trong lúc cần hỏi lại, ví dụ đang thêm file;
 * thôi nghe thì cửa sổ đóng như thường.
 */
export function onCloseRequested(handler: () => void): () => void {
  return listen(() =>
    getCurrentWindow().onCloseRequested((e) => {
      e.preventDefault();
      handler();
    }),
  );
}

/** Đóng cửa sổ, không hỏi lại. */
export function closeWindow(): Promise<void> {
  return getCurrentWindow().destroy();
}

function listen(start: () => Promise<() => void>): () => void {
  let stop: (() => void) | null = null;
  let stopped = false;
  try {
    start().then(
      (unlisten) => (stopped ? unlisten() : (stop = unlisten)),
      (e: unknown) => console.error('Không nghe được event của cửa sổ', e),
    );
  } catch {
    // Không chạy trong app Tauri.
  }
  return () => {
    stopped = true;
    stop?.();
  };
}
