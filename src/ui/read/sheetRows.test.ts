import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SheetRows, columnEdges, visibleColumns } from './sheetRows';
import { sheetRows, type SheetCell } from '../commands';

vi.mock('../commands', () => ({ sheetRows: vi.fn() }));
const ask = vi.mocked(sheetRows);
const rowsOf = (from: number, count: number): SheetCell[][] => Array.from({ length: count }, (_, i) => [[0, `d${from + i}`, false]]);

describe('cột của bảng tính', () => {
  it('bề rộng theo chữ dài nhất, không quá hẹp, không quá rộng', () => {
    expect(columnEdges([1, 10, 900])).toEqual([0, 56, 156, 536]);
  });

  it('chỉ lấy cột đang thấy', () => {
    const edges = [0, 100, 200, 300, 400];
    expect(visibleColumns(edges, 0, 150)).toEqual([0, 2]);
    expect(visibleColumns(edges, 200, 300)).toEqual([2, 3]);
    expect(visibleColumns(edges, 350, 400)).toEqual([3, 4]);
    expect(visibleColumns([0], 0, 100)).toEqual([0, 0]);
  });
});

describe('SheetRows', () => {
  beforeEach(() => {
    ask.mockReset().mockImplementation(async (_r, _s, from, count) => rowsOf(from, count));
  });

  it('nạp đúng khúc đang cần, một lần, luôn có dòng đầu', async () => {
    const onLoad = vi.fn();
    const rows = new SheetRows(7, 2, onLoad, vi.fn());
    rows.need(950, 1010);
    rows.need(950, 1010);
    expect(ask.mock.calls).toEqual([[7, 2, 0, 200], [7, 2, 800, 200], [7, 2, 1000, 200]]);
    expect(rows.get(960)).toBeNull();
    await vi.waitFor(() => expect(onLoad).toHaveBeenCalledTimes(3));
    expect([rows.get(0), rows.get(960), rows.get(1009)].map((r) => r?.[0][1])).toEqual(['d0', 'd960', 'd1009']);
  });

  it('cuộn hết sheet lớn mà bộ nhớ chỉ giữ vài khúc gần chỗ đang xem', async () => {
    const rows = new SheetRows(7, 1, () => {}, vi.fn());
    for (let r = 0; r < 50_000; r += 100) {
      rows.need(r, r + 60);
      await Promise.resolve();
    }
    await vi.waitFor(() => expect(rows.get(49_900)).not.toBeNull());
    let kept = 0;
    for (let r = 0; r < 50_000; r += 200) if (rows.get(r)) kept++;
    expect(kept).toBeLessThanOrEqual(9);
    expect(rows.get(0)).not.toBeNull();
  });

  it('nạp lỗi thì báo, đóng rồi thì thôi', async () => {
    ask.mockRejectedValue({ message: 'hỏng' });
    const onError = vi.fn();
    const rows = new SheetRows(7, 1, () => {}, onError);
    rows.need(0, 10);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith({ message: 'hỏng' }));
    rows.need(0, 10);
    rows.close();
    await new Promise((r) => setTimeout(r, 5));
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
