/**
 * Event mà Tauri gửi cho giao diện: kéo file từ File Explorer vào, bấm nút đóng cửa sổ, file đang sửa bằng Office vừa đổi.
 * Ngoài app (test, trình duyệt) không có Tauri thì không nghe gì.
 */
import { listen as tauriListen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { ErrorShape } from './api';
import type { OfficeApp } from './commands';

/** Lần sửa bằng Office vừa có chuyện: `saved` là có bản vừa lưu chưa lấy về, `closed` là hết lần sửa (US-40). */
export type DocumentChanged = { document_id: number; app: OfficeApp; change: 'saved' | 'closed'; kept_dir: string | null };

/** Nghe Rust báo người dùng vừa lưu hay đóng file trong Office. Trả về hàm thôi nghe. */
export function onDocumentChanged(handler: (e: DocumentChanged) => void): () => void {
  return listen(() => tauriListen<DocumentChanged>('document:changed', ({ payload }) => handler(payload)));
}

/** Tiến độ Xuất sách, backup hay khôi phục: đã chép `done` trên `total` file. */
export type JobProgress = { job: 'export' | 'backup' | 'restore'; done: number; total: number };

/** Nghe tiến độ của việc dài đang chạy ở Rust. Trả về hàm thôi nghe. */
export function onJobProgress(handler: (e: JobProgress) => void): () => void {
  return listen(() => tauriListen<JobProgress>('job:progress', ({ payload }) => handler(payload)));
}

/** Nghe Rust báo một lần backup vừa xong, kèm lỗi nếu không thành công. Trả về hàm thôi nghe. */
export function onBackupDone(handler: (error: ErrorShape | null) => void): () => void {
  return listen(() => tauriListen<ErrorShape | null>('backup:done', ({ payload }) => handler(payload)));
}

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
