import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { DraftSession } from './draft';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), convertFileSrc: () => '' }));
const invokeMock = vi.mocked(invoke);
const calls = (command: string) => invokeMock.mock.calls.filter(([c]) => c === command).map(([, a]) => a);

const content = { title: 'T', body: 'chữ' as string | null, offset: 3 };
const hooks = { onSaving: vi.fn(), onSaved: vi.fn(), onError: vi.fn() };
const session = () => new DraftSession('s1', 2, () => ({ ...content }), hooks);
const FULL = { code: 'DISK_LOW', message: 'Ổ đĩa đầy.', details: null };

describe('Tự lưu (US-39)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    invokeMock.mockReset().mockImplementation(async (c) => (c === 'edit_save_draft' ? { saved_at: 'lúc này' } : { document: null }));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ngừng gõ 2 giây thì ghi một lần', async () => {
    const s = session();
    s.changed();
    await vi.advanceTimersByTimeAsync(1500);
    s.changed();
    await vi.advanceTimersByTimeAsync(1900);
    expect(calls('edit_save_draft')).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(calls('edit_save_draft')).toEqual([{ session_id: 's1', title: 'T', body: 'chữ' }]);
    expect(hooks.onSaved).toHaveBeenCalledWith('lúc này');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls('edit_save_draft')).toHaveLength(1);
  });

  it('gõ liên tục không nghỉ thì chậm nhất 10 giây vẫn ghi', async () => {
    const s = session();
    for (let i = 0; i < 11; i++) {
      s.changed();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(calls('edit_save_draft')).toHaveLength(1);
  });

  it('ghi lỗi thì báo, tự thử lại tới khi được', async () => {
    invokeMock.mockRejectedValueOnce(FULL);
    const s = session();
    s.changed();
    await vi.advanceTimersByTimeAsync(2000);
    expect(hooks.onError).toHaveBeenCalledWith('Ổ đĩa đầy.');
    expect(hooks.onSaved).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(hooks.onSaved).toHaveBeenCalledOnce();
  });

  it('Xong gửi chữ mới nhất, không ghi nháp thêm; bấm hai lần chỉ gửi một', async () => {
    const s = session();
    s.changed();
    await Promise.all([s.finish(), s.finish()]);
    expect(calls('edit_finish')).toEqual([{ session_id: 's1', title: 'T', body: 'chữ', char_offset: 3 }]);
    s.changed();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls('edit_save_draft')).toEqual([]);
  });

  it('Xong lỗi thì cất bản nháp, báo lý do, bấm lại được', async () => {
    invokeMock.mockRejectedValueOnce(FULL);
    const s = session();
    await expect(s.finish()).rejects.toMatchObject({ code: 'DISK_LOW' });
    expect(calls('edit_save_draft')).toHaveLength(1);
    expect(hooks.onError).toHaveBeenLastCalledWith('Ổ đĩa đầy.');
    await s.finish();
    expect(calls('edit_finish')).toHaveLength(2);
  });

  it('Bỏ thay đổi thì thôi ghi', async () => {
    const s = session();
    s.changed();
    await s.discard();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls('edit_discard')).toEqual([{ session_id: 's1' }]);
    expect(calls('edit_save_draft')).toEqual([]);
  });
});
