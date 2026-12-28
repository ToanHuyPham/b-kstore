import { beforeEach, expect, it, vi } from 'vitest';
import { strokeAdd, strokeDelete, strokesList, type Stroke } from '../commands';
import { clampAway, clampPoint, Ink, pathOf, simplify, touches } from './ink';

vi.mock('../commands', () => ({ strokeAdd: vi.fn(), strokeDelete: vi.fn(), strokesList: vi.fn() }));

const stroke = (id: number, points: number[], page_no = 1): Stroke => ({ id, page_no, anchor: null, color: 'red', points });
const settle = () => new Promise((r) => setTimeout(r));

beforeEach(() => {
  let id = 100;
  vi.mocked(strokeAdd).mockReset().mockImplementation(async () => ++id);
  vi.mocked(strokeDelete).mockReset().mockResolvedValue(null);
  vi.mocked(strokesList).mockReset().mockResolvedValue([stroke(1, [0, 0, 100, 0])]);
});

it('bỏ điểm thừa trên đường thẳng, giữ chỗ gãy và hai đầu', () => {
  expect(simplify([0, 0, 50, 1, 100, 0, 100, 100, 101, 150, 100, 200])).toEqual([0, 0, 100, 0, 100, 200]);
  expect(simplify([5, 5])).toEqual([5, 5]);
  const zigzag = Array.from({ length: 6000 }, (_, i) => [i, i % 2 ? 40 : 0]).flat();
  expect(simplify(zigzag).length).toBeLessThanOrEqual(4000);
});

it('đường vẽ: một điểm là một chấm, hai điểm là đoạn thẳng', () => {
  expect(pathOf([5, 6])).toBe('M5 6h0');
  expect(pathOf([0, 0, 10, 10])).toBe('M0 0L10 10');
  expect(pathOf([0, 0, 10, 0, 10, 10])).toBe('M0 0Q10 0 10 5L10 10');
});

it('tẩy trúng thân nét, không chỉ trúng điểm', () => {
  const s = stroke(1, [0, 0, 1000, 0]);
  expect(touches(s, 500, 100, 100)).toBe(true);
  expect(touches(s, 500, 200, 100)).toBe(false);
  expect(touches(stroke(1, [50, 50]), 60, 50, 5)).toBe(true);
});

it('Hình vẽ tay dừng ở mép giấy; nét trên Tài liệu ra ngoài Trang được, chỉ chặn khi quá xa', () => {
  expect(clampPoint(-5.2, 20_000, 14_142)).toEqual([0, 14_142]);
  expect([-5.2, 20_000, 1e9, -1e9].map(clampAway)).toEqual([-5, 20_000, 100_000, -100_000]);
});

it('vẽ rồi tẩy ngay thì đợi có mã mới tẩy; Hoàn tác từng bước', async () => {
  const errors: string[] = [];
  const ink = new Ink(7, 70, () => {}, (m) => errors.push(m));
  await settle();
  ink.add(1, 'blue', [1, 1]);
  const drag: Stroke[] = [];
  for (const s of ink.onPage(1)) ink.erase(s, drag);
  expect(ink.onPage(1)).toEqual([]);
  await settle();
  expect(vi.mocked(strokeDelete).mock.calls).toEqual([[1], [101]]);
  ink.undo();
  expect(ink.onPage(1)).toHaveLength(2);
  await settle();
  expect(vi.mocked(strokeAdd).mock.calls.at(-1)).toMatchObject([7, 70, { page_no: 1, anchor: null, color: 'blue', points: [1, 1] }]);
  ink.undo();
  await settle();
  // Nét được thêm lại có mã mới, tẩy đúng mã đó.
  expect(vi.mocked(strokeDelete).mock.calls.at(-1)).toEqual([103]);
  expect(ink.canUndo).toBe(false);
  expect(errors).toEqual([]);
});

it('không ghi được thì báo và hiện lại đúng những gì đã lưu', async () => {
  const errors: string[] = [];
  const ink = new Ink(7, 70, () => {}, (m) => errors.push(m));
  await settle();
  vi.mocked(strokeAdd).mockRejectedValue({ message: 'Ổ đĩa đầy.' });
  ink.add(1, 'red', [1, 1]);
  expect(ink.onPage(1)).toHaveLength(2);
  await settle();
  expect(errors).toEqual(['Ổ đĩa đầy.']);
  expect(ink.onPage(1).map((s) => s.id)).toEqual([1]);
  expect(ink.canUndo).toBe(false);
});
