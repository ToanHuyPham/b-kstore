import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { App } from './App';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const invokeMock = vi.mocked(invoke);

const SUGGESTED = 'C:\\Users\\u\\BokStorage';
const START = { screen: 'start', suggested_path: SUGGESTED };
const OK_PATH = { onedrive: false, error: null };
const NOT_FOUND = {
  screen: 'library_error',
  library_path: 'E:\\BokStorage',
  suggested_path: SUGGESTED,
  error: { code: 'LIBRARY_NOT_FOUND', message: 'Không tìm thấy Thư viện ở E:\\BokStorage.', details: { path: 'E:\\BokStorage' } },
};

const button = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name });
const click = async (name: string) => fireEvent.click(await button(name));

/** Thư viện trống: các command của màn hình chính. */
const EMPTY_LIBRARY: Record<string, unknown> = {
  home_get: { continue_reading: null, drafts: [] },
  books_list: [],
  tags_list: [],
  backup_status: { folder: null, same_drive: false, last: null, last_ok: null, warn_days: null },
  settings_get: { books_sort: 'recent' },
};

/** Giả lập Rust: mỗi command trả về một giá trị, hoặc reject nếu là `{ reject }`. */
function rust(responses: Record<string, unknown>) {
  invokeMock.mockImplementation(async (cmd: string) => {
    const r = (cmd in responses ? responses[cmd] : EMPTY_LIBRARY[cmd]) as { reject?: unknown } | undefined;
    if (r && typeof r === 'object' && 'reject' in r) throw r.reject;
    return r;
  });
}

describe('App', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });
  afterEach(() => {
    cleanup();
    delete document.documentElement.dataset.backdrop;
  });

  it('chưa có Thư viện thì mở màn hình Bắt đầu', async () => {
    rust({ app_state: START, library_check_path: OK_PATH, window_backdrop: 'mica' });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Bắt đầu' })).toBeTruthy();
  });

  it('có Thư viện thì mở màn hình chính', async () => {
    rust({ app_state: { screen: 'home', library_path: 'C:\\Users\\u\\BokStorage' }, window_backdrop: 'mica' });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Thư viện' })).toBeTruthy();
  });

  describe('Bắt đầu (US-01)', () => {
    it('có ba lựa chọn, ô đường dẫn điền sẵn thư mục gợi ý', async () => {
      rust({ app_state: START, library_check_path: OK_PATH, window_backdrop: 'mica' });
      render(<App />);
      expect((await screen.findByLabelText<HTMLInputElement>('Nơi lưu Thư viện')).value).toBe(SUGGESTED);
      expect(screen.getByRole('heading', { name: 'Tạo Thư viện mới' })).toBeTruthy();
      expect(await button('Mở Thư viện có sẵn')).toBeTruthy();
      expect(await button('Khôi phục từ backup')).toBeTruthy();
    });

    it('bấm Tạo thì tạo ở đường dẫn trong ô rồi vào màn hình chính', async () => {
      rust({
        app_state: START,
        library_check_path: OK_PATH,
        library_create: { screen: 'home', library_path: SUGGESTED },
        window_backdrop: 'mica',
      });
      render(<App />);
      await vi.waitFor(async () => expect((await button('Tạo')).disabled).toBe(false));
      await click('Tạo');

      expect(await screen.findByRole('heading', { name: 'Thư viện' })).toBeTruthy();
      expect(invokeMock).toHaveBeenCalledWith('library_create', { path: SUGGESTED });
      expect(await screen.findByText('Chưa có Sách nào.')).toBeTruthy();
      expect(within(screen.getByRole('main')).getByRole('button', { name: 'Tạo Sách' })).toBeTruthy();
      expect(screen.getByRole('note').textContent).toContain('Bạn chưa chọn thư mục backup.');
    });

    it('Chọn thư mục đổi được đường dẫn; bấm Hủy thì giữ nguyên', async () => {
      rust({ app_state: START, library_check_path: OK_PATH, folder_pick: 'D:\\Sach', window_backdrop: 'mica' });
      render(<App />);
      const path = await screen.findByLabelText<HTMLInputElement>('Nơi lưu Thư viện');
      await click('Chọn thư mục');
      await vi.waitFor(() => expect(path.value).toBe('D:\\Sach'));
      expect(invokeMock).toHaveBeenCalledWith('folder_pick', { start: SUGGESTED });
      expect(invokeMock).toHaveBeenCalledWith('library_check_path', { path: 'D:\\Sach' });

      rust({ library_check_path: OK_PATH, folder_pick: null });
      await click('Chọn thư mục');
      await act(async () => {});
      expect(path.value).toBe('D:\\Sach');
    });

    it('thư mục đang có file khác thì nút Tạo tắt và hiện câu báo', async () => {
      const message = 'Thư mục này đang có file khác. Hãy chọn thư mục trống.';
      rust({
        app_state: START,
        library_check_path: { onedrive: false, error: { code: 'DIR_NOT_EMPTY', message, details: { path: SUGGESTED } } },
        window_backdrop: 'mica',
      });
      render(<App />);
      expect((await screen.findByRole('alert')).textContent).toBe(message);
      expect((await button('Tạo')).disabled).toBe(true);
    });

    it('thư mục trong OneDrive thì cảnh báo, bấm Vẫn dùng thư mục này mới tạo được', async () => {
      rust({ app_state: START, library_check_path: { onedrive: true, error: null }, window_backdrop: 'mica' });
      render(<App />);
      expect((await screen.findByRole('alert')).textContent).toContain(
        'OneDrive có thể làm hỏng database khi đang sync. Nên chọn thư mục khác.',
      );
      expect((await button('Tạo')).disabled).toBe(true);
      await click('Vẫn dùng thư mục này');
      expect((await button('Tạo')).disabled).toBe(false);
    });

    it('đồng ý OneDrive cho thư mục này không tính cho thư mục khác', async () => {
      rust({
        app_state: START,
        library_check_path: { onedrive: true, error: null },
        folder_pick: 'C:\\Users\\u\\OneDrive\\Khac',
        window_backdrop: 'mica',
      });
      render(<App />);
      await click('Vẫn dùng thư mục này');
      await click('Chọn thư mục');
      expect(await button('Vẫn dùng thư mục này')).toBeTruthy();
      expect((await button('Tạo')).disabled).toBe(true);
    });

    it('tạo lỗi thì hiện câu báo và ở lại Bắt đầu', async () => {
      const message = 'Không ghi được vào thư mục này. Hãy chọn thư mục khác.';
      rust({
        app_state: START,
        library_check_path: OK_PATH,
        library_create: { reject: { code: 'DIR_NOT_WRITABLE', message, details: null } },
        window_backdrop: 'mica',
      });
      render(<App />);
      await vi.waitFor(async () => expect((await button('Tạo')).disabled).toBe(false));
      await click('Tạo');
      expect((await screen.findByRole('alert')).textContent).toBe(message);
      expect(screen.getByRole('heading', { name: 'Bắt đầu' })).toBeTruthy();
    });

    it('Mở Thư viện có sẵn: chọn nhầm thư mục thì báo, chọn đúng thì vào màn hình chính', async () => {
      const message = 'Thư mục này không có Thư viện BokStorage.';
      rust({
        app_state: START,
        library_check_path: OK_PATH,
        folder_pick: 'D:\\Tai',
        library_open: { reject: { code: 'NOT_A_LIBRARY', message, details: null } },
        window_backdrop: 'mica',
      });
      render(<App />);
      await click('Mở Thư viện có sẵn');
      expect((await screen.findByRole('alert')).textContent).toBe(message);

      rust({ folder_pick: 'D:\\Sach', library_open: { screen: 'home', library_path: 'D:\\Sach' } });
      await click('Mở Thư viện có sẵn');
      expect(await screen.findByRole('heading', { name: 'Thư viện' })).toBeTruthy();
      expect(invokeMock).toHaveBeenCalledWith('library_open', { path: 'D:\\Sach' });
    });
  });

  describe('Thư viện không mở được (US-02)', () => {
    it('hiện câu báo của Rust và bốn nút', async () => {
      rust({ app_state: NOT_FOUND, window_backdrop: 'mica' });
      render(<App />);
      expect((await screen.findByRole('alert')).textContent).toBe('Không tìm thấy Thư viện ở E:\\BokStorage.');
      expect(await button('Thử lại')).toBeTruthy();
      expect(await button('Chọn thư mục khác')).toBeTruthy();
      expect(await button('Khôi phục từ backup')).toBeTruthy();
      expect(await button('Tạo Thư viện mới')).toBeTruthy();
    });

    it('bấm Tạo Thư viện mới thì về Bắt đầu, chưa tạo gì cho tới khi bấm Tạo', async () => {
      rust({ app_state: NOT_FOUND, library_check_path: OK_PATH, window_backdrop: 'mica' });
      render(<App />);
      await click('Tạo Thư viện mới');
      expect(await screen.findByRole('heading', { name: 'Bắt đầu' })).toBeTruthy();
      expect(screen.getByLabelText<HTMLInputElement>('Nơi lưu Thư viện').value).toBe(SUGGESTED);
      expect(invokeMock).not.toHaveBeenCalledWith('library_create', expect.anything());
    });

    it('cắm lại ổ rồi bấm Thử lại thì vào màn hình chính', async () => {
      rust({ app_state: NOT_FOUND, window_backdrop: 'mica' });
      render(<App />);
      await button('Thử lại');
      rust({ app_state: { screen: 'home', library_path: 'E:\\BokStorage' } });
      await click('Thử lại');
      expect(await screen.findByRole('heading', { name: 'Thư viện' })).toBeTruthy();
    });

    it('chọn thư mục khác mà không phải Thư viện thì hiện lý do mới, vẫn còn các nút', async () => {
      const message = 'Thư mục này không có Thư viện BokStorage.';
      rust({
        app_state: NOT_FOUND,
        folder_pick: 'D:\\Tai',
        library_open: { reject: { code: 'NOT_A_LIBRARY', message, details: null } },
        window_backdrop: 'mica',
      });
      render(<App />);
      await click('Chọn thư mục khác');
      await vi.waitFor(() => expect(screen.getByRole('alert').textContent).toBe(message));
      expect(await button('Thử lại')).toBeTruthy();
    });

    it('chọn đúng thư mục mới thì vào màn hình chính', async () => {
      rust({
        app_state: NOT_FOUND,
        folder_pick: 'F:\\BokStorage',
        library_open: { screen: 'home', library_path: 'F:\\BokStorage' },
        window_backdrop: 'mica',
      });
      render(<App />);
      await click('Chọn thư mục khác');
      expect(await screen.findByRole('heading', { name: 'Thư viện' })).toBeTruthy();
    });
  });

  it('command lỗi thì hiện câu báo, không trắng màn hình', async () => {
    rust({
      app_state: { reject: { code: 'IO_ERROR', message: 'Không đọc ghi được config.json.', details: null } },
      window_backdrop: 'mica',
    });
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toContain('Không đọc ghi được config.json.');
  });

  it('màn hình chính có cột trái và cột giữa; cột phải chỉ có ở Đọc và Viết', async () => {
    rust({ app_state: { screen: 'home', library_path: 'C:\\L' }, window_backdrop: 'mica' });
    render(<App />);
    await screen.findByRole('heading', { name: 'Thư viện' });
    expect(screen.getByRole('navigation', { name: 'Thư viện' })).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('Windows bật Transparency effects thì dùng Mica', async () => {
    rust({ app_state: START, library_check_path: OK_PATH, window_backdrop: 'mica' });
    render(<App />);
    await vi.waitFor(() => expect(document.documentElement.dataset.backdrop).toBe('mica'));
  });

  it('Windows tắt Transparency effects thì dùng nền đặc', async () => {
    rust({ app_state: START, library_check_path: OK_PATH, window_backdrop: 'solid' });
    render(<App />);
    await vi.waitFor(() => expect(document.documentElement.dataset.backdrop).toBe('solid'));
  });

  it('chưa biết nền thì dùng nền đặc', async () => {
    rust({ app_state: START, library_check_path: OK_PATH, window_backdrop: { reject: 'command window_backdrop not found' } });
    render(<App />);
    await screen.findByRole('heading', { name: 'Bắt đầu' });
    expect(document.documentElement.dataset.backdrop).toBe('solid');
  });

  it('đổi cài đặt Windows rồi quay lại app thì nền đổi theo', async () => {
    rust({ app_state: START, library_check_path: OK_PATH, window_backdrop: 'solid' });
    render(<App />);
    await vi.waitFor(() => expect(document.documentElement.dataset.backdrop).toBe('solid'));

    rust({ app_state: START, library_check_path: OK_PATH, window_backdrop: 'mica' });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await vi.waitFor(() => expect(document.documentElement.dataset.backdrop).toBe('mica'));
  });
});
