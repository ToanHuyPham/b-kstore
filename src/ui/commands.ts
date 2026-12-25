import { call } from './api';

/** Lỗi dạng {code, message, details} nằm trong một kết quả thành công, ví dụ lỗi Thư viện của app_state. */
export type ErrorShape = { code: string; message: string; details: Record<string, unknown> | null };

/** Màn hình mở ra lúc khởi động. */
export type AppState =
  | { screen: 'start' }
  | { screen: 'home'; library_path: string }
  | { screen: 'library_error'; library_path: string; error: ErrorShape };

/** Nền cửa sổ: Mica, hay nền đặc khi Windows tắt Transparency effects. */
export type Backdrop = 'mica' | 'solid';

export const appState = () => call<AppState>('app_state');
export const windowBackdrop = () => call<Backdrop>('window_backdrop');
