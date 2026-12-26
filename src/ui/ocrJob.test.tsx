import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { ocrPage, ocrPending } from './commands';
import { resetOcr, startOcr, stopOcr, useOcrJob } from './ocrJob';

const images = vi.hoisted(() => ({ closed: 0, fail: false }));
vi.mock('./commands', () => ({ ocrPage: vi.fn(), ocrPending: vi.fn() }));
vi.mock('./bookdoc', () => ({ originalUrl: (id: number) => `bookdoc://original/${id}` }));
vi.mock('./read/pageImages', () => ({
  PageImages: class {
    async page(n: number) {
      if (images.fail) throw new Error('hỏng');
      return { width: n, height: 1, gray: new Uint8Array(n) };
    }
    async close() {
      images.closed++;
    }
  },
}));

const doc = { id: 1, revision_id: 81, title: 'Sách scan' };
const job = () => renderHook(useOcrJob).result.current;
beforeEach(() => {
  resetOcr();
  Object.assign(images, { closed: 0, fail: false });
  vi.mocked(ocrPending).mockReset().mockResolvedValue([2, 5, 9]);
  vi.mocked(ocrPage).mockReset().mockResolvedValue(null);
});
afterEach(cleanup);

it('gửi lần lượt từng Trang chưa đọc, xong thì đóng file', async () => {
  await act(() => startOcr(doc));
  expect(vi.mocked(ocrPage).mock.calls.map((c) => c.slice(0, 5))).toEqual([[1, 81, 2, 2, 1], [1, 81, 5, 5, 1], [1, 81, 9, 9, 1]]);
  expect(job()).toMatchObject({ done: 3, total: 3, running: false, note: null });
  expect(images.closed).toBe(1);
});

it('bấm Dừng thì dừng sau Trang đang đọc', async () => {
  vi.mocked(ocrPage).mockImplementation(async () => (stopOcr(), null));
  await act(() => startOcr(doc));
  expect(job()).toMatchObject({ done: 1, total: 3, running: false });
  expect(images.closed).toBe(1);
});

it('một Trang không đọc được thì đọc tiếp Trang sau; lỗi khác thì dừng và nói lý do', async () => {
  vi.mocked(ocrPage).mockRejectedValueOnce(new ApiError('OCR_FAILED', 'x'));
  await act(() => startOcr(doc));
  expect(job()).toMatchObject({ done: 2, running: false, note: '1 Trang không đọc được chữ.' });

  vi.mocked(ocrPage).mockReset().mockRejectedValue(new ApiError('OCR_UNAVAILABLE', 'Windows chưa có bộ đọc chữ.'));
  await act(() => startOcr(doc));
  expect(vi.mocked(ocrPage)).toHaveBeenCalledTimes(1);
  expect(job()).toMatchObject({ done: 0, running: false, note: 'Windows chưa có bộ đọc chữ.' });

  images.fail = true;
  await act(() => startOcr(doc));
  expect(job()?.note).toBe('Không đọc được PDF này. File có thể đã hỏng.');
});

it('đang đọc Tài liệu này thì chưa nhận Tài liệu khác', async () => {
  let release = () => {};
  vi.mocked(ocrPage).mockImplementationOnce(() => new Promise((r) => (release = () => r(null))));
  const first = startOcr(doc);
  await vi.waitFor(() => expect(ocrPage).toHaveBeenCalled());
  await startOcr({ id: 2, revision_id: 90, title: 'Khác' });
  expect(job()?.title).toBe('Sách scan');
  release();
  await act(() => first);
  expect(job()?.done).toBe(3);
});
