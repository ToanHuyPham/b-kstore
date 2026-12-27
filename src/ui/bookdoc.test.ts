import { beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  convertFileSrc: (_path: string, protocol: string) => `${protocol}://localhost/`,
}));
const invokeMock = vi.mocked(invoke);

beforeEach(() => {
  vi.resetModules();
  invokeMock.mockReset();
});

it('trình phát dùng địa chỉ Rust cho biết, chỉ hỏi một lần; không có thì dùng bookdoc://', async () => {
  invokeMock.mockResolvedValue('http://127.0.0.1:4000/abc/');
  let { playableUrl } = await import('./bookdoc');
  expect(await playableUrl('bookdoc://localhost/original/7')).toBe('http://127.0.0.1:4000/abc/original/7');
  expect(await playableUrl('bookdoc://localhost/import/x')).toBe('http://127.0.0.1:4000/abc/import/x');
  expect(invokeMock).toHaveBeenCalledTimes(1);

  vi.resetModules();
  invokeMock.mockResolvedValue(null);
  ({ playableUrl } = await import('./bookdoc'));
  expect(await playableUrl('bookdoc://localhost/original/7')).toBe('bookdoc://localhost/original/7');
});

it('hỏi lỗi thì lần sau hỏi lại', async () => {
  const { playableUrl } = await import('./bookdoc');
  invokeMock.mockRejectedValueOnce({ code: 'IO_ERROR', message: 'x', details: null });
  await expect(playableUrl('bookdoc://localhost/original/7')).rejects.toBeTruthy();
  invokeMock.mockResolvedValue(null);
  expect(await playableUrl('bookdoc://localhost/original/7')).toBe('bookdoc://localhost/original/7');
});
