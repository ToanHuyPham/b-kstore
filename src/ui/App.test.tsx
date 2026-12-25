import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { App } from './App';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const invokeMock = vi.mocked(invoke);

/** Giả lập Rust: mỗi command trả về một giá trị, hoặc reject nếu là `{ reject }`. */
function rust(responses: Record<string, unknown>) {
  invokeMock.mockImplementation(async (cmd: string) => {
    const r = responses[cmd] as { reject?: unknown } | undefined;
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
    rust({ app_state: { screen: 'start' }, window_backdrop: 'mica' });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Bắt đầu' })).toBeTruthy();
  });

  it('có Thư viện thì mở màn hình chính', async () => {
    rust({ app_state: { screen: 'home', library_path: 'C:\\Users\\u\\BookStore' }, window_backdrop: 'mica' });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Tất cả Sách' })).toBeTruthy();
  });

  it('Thư viện không mở được thì hiện câu báo của Rust', async () => {
    rust({
      app_state: {
        screen: 'library_error',
        library_path: 'E:\\BookStore',
        error: { code: 'LIBRARY_NOT_FOUND', message: 'Không tìm thấy Thư viện ở E:\\BookStore.', details: { path: 'E:\\BookStore' } },
      },
      window_backdrop: 'mica',
    });
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toContain('Không tìm thấy Thư viện ở E:\\BookStore.');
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
    await screen.findByRole('heading', { name: 'Tất cả Sách' });
    expect(screen.getByRole('navigation', { name: 'Thư viện' })).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('Windows bật Transparency effects thì dùng Mica', async () => {
    rust({ app_state: { screen: 'start' }, window_backdrop: 'mica' });
    render(<App />);
    await vi.waitFor(() => expect(document.documentElement.dataset.backdrop).toBe('mica'));
  });

  it('Windows tắt Transparency effects thì dùng nền đặc', async () => {
    rust({ app_state: { screen: 'start' }, window_backdrop: 'solid' });
    render(<App />);
    await vi.waitFor(() => expect(document.documentElement.dataset.backdrop).toBe('solid'));
  });

  it('chưa biết nền thì dùng nền đặc', async () => {
    rust({ app_state: { screen: 'start' }, window_backdrop: { reject: 'command window_backdrop not found' } });
    render(<App />);
    await screen.findByRole('heading', { name: 'Bắt đầu' });
    expect(document.documentElement.dataset.backdrop).toBe('solid');
  });

  it('đổi cài đặt Windows rồi quay lại app thì nền đổi theo', async () => {
    rust({ app_state: { screen: 'start' }, window_backdrop: 'solid' });
    render(<App />);
    await vi.waitFor(() => expect(document.documentElement.dataset.backdrop).toBe('solid'));

    rust({ app_state: { screen: 'start' }, window_backdrop: 'mica' });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await vi.waitFor(() => expect(document.documentElement.dataset.backdrop).toBe('mica'));
  });
});
