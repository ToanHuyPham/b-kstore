import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ReadingFrame } from './ReadingFrame';
import { frameHtml } from './read/frameHtml';

describe('ReadingFrame', () => {
  afterEach(cleanup);

  it('nhốt nội dung lạ: không chạy script, không gửi form, không mở cửa sổ', () => {
    const none = vi.fn();
    render(
      <ReadingFrame html="<p>Chữ</p>" title="Docker" theme="system" fontSize={18} onLayout={none} onLink={none} onHover={none} onKeyDown={none} />,
    );
    const frame = screen.getByTitle('Docker');
    // Có cả allow-scripts lẫn allow-same-origin thì script trong Tài liệu gọi được command của app.
    expect(frame.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(frame.hasAttribute('src')).toBe(false);
  });
});

describe('frameHtml', () => {
  const parse = (body: string) => new DOMParser().parseFromString(frameHtml(body), 'text/html');

  it('CSP không cho script, không cho gì từ mạng', () => {
    const csp = parse('<p>a</p>').querySelector('meta[http-equiv]')!.getAttribute('content')!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain('script-src');
    expect(csp).toContain('img-src data:');
    expect(csp).not.toMatch(/https?:/);
  });

  it('ảnh trên mạng thành khung trống kèm địa chỉ, ảnh nằm sẵn trong file thì giữ (US-23)', () => {
    const doc = parse('<img src="blocked:https://a.vn/x.png" alt="Sơ đồ"><img src="data:image/png;base64,AAAA"><img src="blocked:anh/b.png">');
    expect([...doc.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual(['data:image/png;base64,AAAA']);
    const boxes = [...doc.querySelectorAll('.no-image')].map((b) => b.textContent);
    expect(boxes).toEqual(['Sơ đồẢnh không nạp: https://a.vn/x.png', 'Ảnh không nạp: anh/b.png']);
  });

  it('chữ thay thế của ảnh không thành thẻ HTML', () => {
    const doc = parse('<img src="blocked:x" alt="&lt;b id=la&gt;">');
    expect(doc.querySelector('#la')).toBeNull();
    expect(doc.body.textContent).toContain('<b id=la>');
  });
});
