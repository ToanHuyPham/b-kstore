import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { ReadingSession } from './session';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const invokeMock = vi.mocked(invoke);
const saved = () => invokeMock.mock.calls.filter(([c]) => c === 'reading_save').map(([, a]) => (a as { position: unknown }).position);

beforeEach(() => {
  vi.useFakeTimers();
  invokeMock.mockReset().mockResolvedValue('reading');
});
afterEach(() => void vi.useRealTimers());

const session = () => new ReadingSession(1, 'reading', { onStatus: vi.fn(), onError: vi.fn() });

it('ghi một lần, trong vòng 2 giây sau khi ngừng cuộn', async () => {
  const s = session();
  for (const n of [10, 20, 30]) {
    s.moved({ char_offset: n });
    await vi.advanceTimersByTimeAsync(500);
  }
  expect(saved()).toEqual([]);
  await vi.advanceTimersByTimeAsync(1500);
  expect(saved()).toEqual([{ char_offset: 30 }]);
});

it('rời Tài liệu thì ghi ngay vị trí còn chờ, không cuộn thì không ghi', async () => {
  const s = session();
  s.moved({ char_offset: 7 });
  await s.close();
  expect(saved()).toEqual([{ char_offset: 7 }]);
  await vi.advanceTimersByTimeAsync(5000);
  await session().close();
  expect(saved()).toHaveLength(1);
});

it('về Chưa đọc thì bỏ vị trí còn chờ', async () => {
  const s = session();
  s.moved({ char_offset: 7 });
  await s.setStatus('unread');
  await s.close();
  await vi.advanceTimersByTimeAsync(5000);
  expect(saved()).toEqual([]);
});
