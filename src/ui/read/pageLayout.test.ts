import { describe, expect, it } from 'vitest';
import { nextZoom, PAGE_GAP, PageLayout } from './pageLayout';

const A4 = { width: 800, height: 1000 };

describe('PageLayout', () => {
  it('các Trang nối dọc, tìm được Trang theo độ cao và ngược lại', () => {
    const l = new PageLayout(60, A4);
    l.arrange(100, 700);
    expect(l.height).toBe(60 * 1000 + 59 * PAGE_GAP);
    expect(l.at(0)).toEqual({ page: 1, ratio: 0 });
    expect(l.at(l.topOf(23, 0.25))).toEqual({ page: 23, ratio: 0.25 });
    // Khoảng trống giữa hai Trang tính là cuối Trang trước.
    expect(l.at(1005)).toEqual({ page: 1, ratio: 1 });
    expect(l.at(1e9).page).toBe(60);
    expect(l.visible(900, 1500)).toEqual([1, 2]);
  });

  it('Vừa khung theo bề ngang, màn hình rộng thì dừng ở 150%', () => {
    const l = new PageLayout(2, A4);
    l.setSize(2, { width: 1600, height: 1000 });
    l.arrange('fit-page', 600);
    expect([l.box(1).width, l.box(1).height]).toEqual([600, 750]);
    expect([l.box(2).width, l.box(2).height]).toEqual([600, 375]);
    l.arrange('fit-page', 3000);
    expect(l.box(1).width).toBe(1200);
  });

  it('đổi mức phóng hay biết thêm cỡ thật của Trang trước thì vẫn về đúng chỗ', () => {
    const l = new PageLayout(10, A4);
    l.arrange(100, 700);
    const at = l.at(l.topOf(5, 0.4));
    expect(l.setSize(2, { width: 800, height: 400 })).toBe(true);
    expect(l.setSize(3, { width: 800, height: 1000.2 })).toBe(false);
    l.arrange(300, 700);
    expect(l.at(l.topOf(at.page, at.ratio))).toEqual({ page: 5, ratio: 0.4 });
  });
});

it('bước phóng nằm trong 50% tới 300%', () => {
  expect(nextZoom(88, 1)).toBe(100);
  expect(nextZoom(88, -1)).toBe(75);
  expect(nextZoom(100, 1)).toBe(125);
  expect(nextZoom(300, 1)).toBeNull();
  expect(nextZoom(50, -1)).toBeNull();
});
