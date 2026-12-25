import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ReadingFrame } from './ReadingFrame';

describe('ReadingFrame', () => {
  afterEach(cleanup);

  it('nhốt nội dung lạ: sandbox rỗng, không chạy script, không cùng origin với app', () => {
    render(<ReadingFrame src="bookdoc://view/88/index.html" title="Docker Handbook" />);
    const frame = screen.getByTitle('Docker Handbook');

    expect(frame.tagName).toBe('IFRAME');
    // Thiếu allow-scripts thì script trong Tài liệu không chạy, nên không gọi được command.
    // Thiếu allow-same-origin thì khung có origin riêng, không đụng được tới cửa sổ chính.
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(frame.getAttribute('src')).toBe('bookdoc://view/88/index.html');
  });
});
