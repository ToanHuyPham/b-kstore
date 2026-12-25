import { describe, expect, it } from 'vitest';
import { TextPositions } from './textPositions';

/** Tài liệu giả: mỗi khối là [thẻ, a, b, đầu, cao]. `scale` là cỡ chữ. */
function layout(blocks: [string, number, number, number, number][], scale = 1) {
  const root = document.createElement('div');
  for (const [tag, a, b, top, height] of blocks) {
    const el = root.appendChild(document.createElement(tag));
    el.setAttribute('data-sourcepos', `${a}-${b}`);
    el.getBoundingClientRect = () => ({ top: top * scale, height: height * scale }) as DOMRect;
  }
  return new TextPositions(root);
}

const DOC: [string, number, number, number, number][] = [
  ['h1', 0, 10, 40, 30],
  ['p', 12, 112, 80, 100],
  ['p', 114, 214, 200, 100],
];

describe('TextPositions', () => {
  it('đầu Tài liệu là ký tự 0', () => {
    expect(layout(DOC).offsetAt(0)).toBe(0);
    expect(new TextPositions(document.createElement('div')).offsetAt(50)).toBe(0);
  });

  it('đổi cỡ chữ rồi mở lại vẫn về đúng đoạn, đúng chỗ trong đoạn', () => {
    const offset = layout(DOC).offsetAt(230);
    expect(offset).toBe(144); // 30% đoạn thứ hai
    expect(layout(DOC, 1.6).topOf(offset)).toBeCloseTo(230 * 1.6);
  });

  it('ở khoảng trống giữa hai đoạn thì về cuối đoạn trước', () => {
    const p = layout(DOC);
    expect(p.offsetAt(190)).toBe(112);
    expect(p.topOf(112)).toBe(180);
  });

  it('chú thích nằm cuối trang nhưng ở đầu file vẫn tìm đúng', () => {
    const p = layout([
      ['p', 50, 100, 0, 50],
      ['p', 100, 150, 50, 50],
      ['p', 0, 40, 100, 20],
    ]);
    expect(p.topOf(20)).toBe(110);
    expect(p.topOf(100)).toBe(50);
    expect(p.offsetAt(110)).toBe(20);
  });
});
