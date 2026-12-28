import { describe, expect, it } from 'vitest';
import { firstBox, resized } from './pictureFrame';

const AREA = { left: 100, top: 50, right: 1100, bottom: 850 };

describe('firstBox', () => {
  it('đặt giữa ảnh ở chỗ thả, thu nhỏ mà giữ tỉ lệ', () => {
    expect(firstBox(1040, 520, { x: 600, y: 400 }, AREA)).toEqual({ left: 470, top: 335, right: 730, bottom: 465 });
  });
  it('ảnh nhỏ thì giữ nguyên cỡ', () => {
    expect(firstBox(60, 40, { x: 600, y: 400 }, AREA)).toEqual({ left: 570, top: 380, right: 630, bottom: 420 });
  });
  it('thả sát mép thì ảnh nằm trọn trong phần đang thấy', () => {
    expect(firstBox(100, 100, { x: 1095, y: 55 }, AREA)).toEqual({ left: 1000, top: 50, right: 1100, bottom: 150 });
  });
  it('ảnh rất dẹt vẫn đủ to để bấm', () => {
    const b = firstBox(4000, 10, { x: 600, y: 400 }, AREA);
    expect([b.right - b.left, b.bottom - b.top]).toEqual([260, 24]);
  });
});

describe('resized', () => {
  const box = { left: 100, top: 100, right: 300, bottom: 200 };
  it('kéo góc nào thì góc đối diện đứng yên, giữ tỉ lệ', () => {
    expect(resized(box, 'se', 400, 210)).toEqual({ left: 100, top: 100, right: 400, bottom: 250 });
    expect(resized(box, 'nw', 200, 160)).toEqual({ left: 200, top: 150, right: 300, bottom: 200 });
    expect(resized(box, 'ne', 500, 150)).toEqual({ left: 100, top: 0, right: 500, bottom: 200 });
    expect(resized(box, 'sw', 0, 150)).toEqual({ left: 0, top: 100, right: 300, bottom: 250 });
  });
  it('kéo quá góc đối diện thì dừng ở cỡ nhỏ nhất, không lật ngược', () => {
    expect(resized(box, 'se', 0, 0)).toEqual({ left: 100, top: 100, right: 148, bottom: 124 });
  });
});
