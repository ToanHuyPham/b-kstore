import { expect, it } from 'vitest';
import type { Stroke } from '../ui/commands';
import { fromSvg, SKETCH_HEIGHT, toSvg } from './sketch';

const strokes: Stroke[] = [
  { id: 0, page_no: 1, anchor: null, color: 'red', points: [0, 0, 100, 2000] },
  { id: 0, page_no: 1, anchor: null, color: 'marker', points: [50, 50] },
];

it('ghi ra .svg rồi đọc lại đúng từng nét', () => {
  const svg = toSvg(strokes);
  expect(fromSvg(svg)).toEqual(strokes);
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="800" height="181" viewBox="0 0 10000 2264"/);
  expect(svg).toContain('stroke-opacity="0.4"');
});

it('cao vừa đủ nội dung, không quá khung vẽ và không quá thấp', () => {
  const height = (y: number) => Number(/viewBox="0 0 10000 (\d+)"/.exec(toSvg([{ ...strokes[0], points: [0, y] }]))![1]);
  expect([height(10), height(SKETCH_HEIGHT)]).toEqual([1500, SKETCH_HEIGHT]);
});

it('hình khác, hay hình đã bị sửa hỏng, thì không vẽ tiếp', () => {
  expect(fromSvg('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>')).toBeNull();
  expect(fromSvg('không phải svg')).toBeNull();
  expect(fromSvg(toSvg(strokes).replace('data-pen="red"', 'data-pen="la"'))).toBeNull();
  expect(fromSvg(toSvg(strokes).replace('0 0 100 2000', '0 0 100'))).toBeNull();
});
