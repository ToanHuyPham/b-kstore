import { call, type ErrorShape } from './api';

/** Màn hình mở ra lúc khởi động. */
export type AppState =
  | { screen: 'start'; suggested_path: string | null }
  | { screen: 'home'; library_path: string }
  | { screen: 'library_error'; library_path: string; error: ErrorShape; suggested_path: string | null };

/** Nền cửa sổ: Mica, hay nền đặc khi Windows tắt Transparency effects. */
export type Backdrop = 'mica' | 'solid';

/** Kết quả kiểm thư mục định đặt Thư viện mới. `error` là lý do không tạo được ở đó. */
export type PathCheck = { onedrive: boolean; error: ErrorShape | null };

/** Gọi lại khi đang ở màn hình lỗi là thử mở lại Thư viện. */
export const appState = () => call<AppState>('app_state');
export const libraryCheckPath = (path: string) => call<PathCheck>('library_check_path', { path });
export const libraryCreate = (path: string) => call<AppState>('library_create', { path });
export const libraryOpen = (path: string) => call<AppState>('library_open', { path });
/** Hộp thoại chọn thư mục của Windows, mở sẵn ở `start`. Trả về `null` khi bấm Hủy. */
export const folderPick = (start: string | null) => call<string | null>('folder_pick', { start });
export const windowBackdrop = () => call<Backdrop>('window_backdrop');

/** Hỏi thư mục rồi mở Thư viện trong đó. Trả về `null` khi bấm Hủy. */
export async function pickAndOpenLibrary(start: string | null): Promise<AppState | null> {
  const path = await folderPick(start);
  return path ? libraryOpen(path) : null;
}
