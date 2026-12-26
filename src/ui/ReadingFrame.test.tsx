import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ReadingFrame } from './ReadingFrame';
import { frameHtml } from './read/frameHtml';

const BASE = 'http://bookdoc.localhost/view/7/';

describe('ReadingFrame', () => {
  afterEach(cleanup);

  it('nhốt nội dung lạ: không chạy script, không gửi form, không mở cửa sổ', () => {
    const none = vi.fn();
    render(
      <ReadingFrame html="<p>Chữ</p>" base={BASE} own={false} title="Docker" theme="system" fontSize={18} onLayout={none} onLink={none} onHover={none} onKeyDown={none} />,
    );
    const frame = screen.getByTitle('Docker');
    // Có cả allow-scripts lẫn allow-same-origin thì script trong Tài liệu gọi được command của app.
    expect(frame.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(frame.hasAttribute('src')).toBe(false);
  });
});

describe('frameHtml', () => {
  const parse = (body: string, own = false) => new DOMParser().parseFromString(frameHtml(body, BASE, own).srcDoc, 'text/html');

  it('CSP không cho script, không cho gì từ mạng', () => {
    const csp = parse('<p>a</p>').querySelector('meta[http-equiv]')!.getAttribute('content')!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain('script-src');
    expect(csp).toContain('img-src data:');
    // Ngoài ảnh của chính Tài liệu này thì không địa chỉ nào được phép.
    expect(csp.match(/https?:\S*/g)).toEqual([BASE]);
    expect(csp).not.toContain('unsafe-inline');
  });

  it('ảnh trên mạng thành khung trống kèm địa chỉ, ảnh nằm sẵn trong file thì giữ (US-23)', () => {
    const doc = parse('<img src="blocked:https://a.vn/x.png" alt="Sơ đồ"><img src="data:image/png;base64,AAAA"><img src="blocked:anh/b.png">');
    expect([...doc.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual(['data:image/png;base64,AAAA']);
    const boxes = [...doc.querySelectorAll('.no-image')].map((b) => b.textContent);
    expect(boxes).toEqual(['Sơ đồẢnh không nạp: https://a.vn/x.png', 'Ảnh không nạp: anh/b.png']);
  });

  it('ảnh trong .zip trỏ tới bookdoc, ảnh thiếu thành khung trống có tên ảnh (US-12)', () => {
    const doc = parse('<img src="view:anh/so%20do.png"><img src="missing:images/a.png">');
    expect(doc.querySelector('img')!.getAttribute('src')).toBe(`${BASE}anh/so%20do.png`);
    expect(doc.querySelector('.no-image')!.textContent).toBe('Thiếu ảnh: images/a.png');
  });

  it('ảnh Word loại không vẽ được thì báo tên; ảnh bìa EPUB dạng SVG trỏ tới bookdoc; giữ danh sách chương', () => {
    const doc = parse('<html><body data-toc="[1]" class="x"><img src="unshown:image1.emf"><svg><image href="view:a.png"></image></svg></body></html>');
    expect(doc.querySelector('.no-image')!.textContent).toBe('Loại ảnh này không hiện được: image1.emf');
    expect(doc.querySelector('image')!.getAttribute('href')).toBe(`${BASE}a.png`);
    expect([doc.body.dataset.toc, doc.body.className]).toEqual(['[1]', '']);
  });

  it('.html: CSS lấy ra khỏi trang, giữ thuộc tính của <html> và <body>, 100vh đổi về vùng đọc (US-17)', () => {
    const body =
      '<html class="goc"><head></head><body class="b" style="margin:0"><style media="print">.h-100vh{height:100vh;top:-5.5dvh;background:url("view:a.png")}</style><p style="color:red">a</p></body></html>';
    const { srcDoc, sheets } = frameHtml(body, BASE, true);
    expect(sheets).toEqual([
      {
        media: 'print',
        css: `.h-100vh{height:calc(100 * var(--bookstore-vh, 8px));top:calc(-5.5 * var(--bookstore-vh, 8px));background:url("${BASE}a.png")}`,
      },
    ]);
    expect(srcDoc).not.toContain('<style');
    expect(srcDoc).not.toContain(' style=');
    const doc = new DOMParser().parseFromString(srcDoc, 'text/html');
    expect([doc.documentElement.className, doc.body.className]).toEqual(['goc', 'b']);
    expect(doc.head.querySelector('meta[http-equiv]')).not.toBeNull();
  });

  it('chữ thay thế của ảnh không thành thẻ HTML', () => {
    const doc = parse('<img src="blocked:x" alt="&lt;b id=la&gt;">');
    expect(doc.querySelector('#la')).toBeNull();
    expect(doc.body.textContent).toContain('<b id=la>');
  });
});
