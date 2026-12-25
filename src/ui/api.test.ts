import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { ApiError, call } from './api';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const invokeMock = vi.mocked(invoke);

describe('call', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('trả về kết quả của command', async () => {
    invokeMock.mockResolvedValue({ screen: 'start' });
    await expect(call('app_state')).resolves.toEqual({ screen: 'start' });
    expect(invokeMock).toHaveBeenCalledWith('app_state', undefined);
  });

  it('giữ nguyên lỗi {code, message, details} từ Rust', async () => {
    invokeMock.mockRejectedValue({
      code: 'TOO_MANY_FILES',
      message: 'Mỗi lần thêm tối đa 100 file. Bạn đang chọn 140 file.',
      details: { max: 100, count: 140 },
    });
    const err = await call('import_begin').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      code: 'TOO_MANY_FILES',
      message: 'Mỗi lần thêm tối đa 100 file. Bạn đang chọn 140 file.',
      details: { max: 100, count: 140 },
    });
  });

  it('lỗi thiếu details thì details là null', async () => {
    invokeMock.mockRejectedValue({ code: 'ITEM_IN_TRASH', message: 'Mục này đang ở trong Thùng rác.' });
    await expect(call('import_commit')).rejects.toMatchObject({ code: 'ITEM_IN_TRASH', details: null });
  });

  it('lỗi dạng chuỗi, ví dụ command chưa đăng ký, thành INTERNAL_ERROR', async () => {
    invokeMock.mockRejectedValue('command app_stat not found');
    await expect(call('app_stat')).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: 'App gặp lỗi chưa lường trước. Hãy thử lại.',
      details: { raw: 'command app_stat not found' },
    });
  });

  it('lỗi JavaScript thành INTERNAL_ERROR, giữ câu lỗi gốc trong details', async () => {
    invokeMock.mockRejectedValue(new TypeError('window.__TAURI_INTERNALS__ is undefined'));
    await expect(call('app_state')).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      details: { raw: 'TypeError: window.__TAURI_INTERNALS__ is undefined' },
    });
  });
});
