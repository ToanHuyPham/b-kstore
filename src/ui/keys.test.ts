import { describe, expect, it } from 'vitest';
import { shortcutOf } from './keys';

const press = (key: string, more: Partial<KeyboardEventInit> = {}) => shortcutOf(new KeyboardEvent('keydown', { key, ctrlKey: true, ...more }));

describe('Phím tắt (US-55)', () => {
  it('nhận đúng phím, kể cả khi bật Caps Lock', () => {
    expect([press('k'), press('K'), press('/'), press('ArrowRight'), press('e')]).toEqual(['find', 'find', 'help', 'next', 'edit']);
    expect([press('z'), press('z', { shiftKey: true })]).toEqual(['undo', null]);
    expect(press('F1', { ctrlKey: false })).toBe('help');
  });

  it('giữ thêm Shift, Alt hay phím Windows thì không phải, trừ dấu +', () => {
    expect([press('k', { shiftKey: true }), press('n', { altKey: true }), press('b', { metaKey: true })]).toEqual([null, null, null]);
    expect(press('+', { shiftKey: true })).toBe('bigger');
  });

  it('gõ chữ thường thì không phải phím tắt', () => {
    expect([press('n', { ctrlKey: false }), press('/', { ctrlKey: false }), press('z', { ctrlKey: false }), press('v')]).toEqual([null, null, null, null]);
  });

  it('chặn in trang, lưu trang, nạp lại trang của trình duyệt', () => {
    expect([press('p'), press('s'), press('r'), press('R', { shiftKey: true }), press('F5'), press('F5', { ctrlKey: false })]).toEqual(Array(6).fill('browser'));
  });
});
