import readerCss from './reader.css?url';
import pageCss from './page.css?url';

/** CSS của chính file .html, đưa vào khung bằng `applySheets`. */
export type Sheet = { css: string; media: string };
export type Frame = { srcDoc: string; sheets: Sheet[] };

/** Biến CSS giữ chiều cao vùng đọc, thay cho `vh` trong CSS của file .html. Tính theo px, bằng 1% chiều cao. */
export const VH = '--bookstore-vh';

/** Câu trên khung trống thay cho ảnh. `unshown` là loại ảnh WebView2 không vẽ được, như EMF của Word. */
const NO_IMAGE = { missing: 'Thiếu ảnh', blocked: 'Ảnh không nạp', unshown: 'Loại ảnh này không hiện được' };

/** Chỗ tạm giữ `style="…"` của file .html, vì CSP không cho viết thẳng `style` trong trang. */
const STYLE = 'data-bookstore-style';

/**
 * Trang HTML cho Khung đọc, từ Bản đọc Rust đã lọc. DOMParser không nạp ảnh hay chạy script.
 *
 * - `base` là `bookdoc://view/{revision_id}/`: ảnh nằm trong .zip, .docx, .epub của Tài liệu. CSP chỉ cho ảnh ở đúng địa chỉ này.
 * - `own` là file .html: giữ CSS của file, không dùng chữ và màu của app.
 *
 * Ảnh trên mạng và ảnh thiếu thành khung trống kèm địa chỉ (US-12, US-23).
 */
export function frameHtml(body: string, base: string, own = false): Frame {
  const doc = new DOMParser().parseFromString(body, 'text/html');
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (/^data:image\//i.test(src)) continue;
    if (src.startsWith('view:')) {
      img.setAttribute('src', base + src.slice(5));
      continue;
    }
    const box = doc.createElement('span');
    box.className = 'no-image';
    const alt = img.getAttribute('alt');
    if (alt) box.appendChild(doc.createElement('b')).textContent = alt;
    // Rust chỉ viết ra các dạng địa chỉ này, xem `Attached` trong services/view.rs.
    const [, kind, address] = /^(blocked|missing|unshown):(.*)$/s.exec(src) ?? ['', 'blocked', src];
    if (!address) box.append('Ảnh không có địa chỉ');
    else box.append(`${NO_IMAGE[kind as keyof typeof NO_IMAGE]}: ${address}`);
    img.replaceWith(box);
  }
  for (const el of doc.querySelectorAll('image[href^="view:"]')) {
    el.setAttribute('href', base + el.getAttribute('href')!.slice(5));
  }
  const sheets = own ? takeStyles(doc, base) : [];
  const css = new URL(own ? pageCss : readerCss, document.baseURI).href;
  // Chỉ CSS và font của app, ảnh nằm sẵn trong file hay trong .zip của nó. Không có gì từ mạng, không có script.
  const csp = `default-src 'none'; style-src 'self'; font-src 'self'; img-src data: ${base}`;
  // Tắt dò DNS trước: không có dòng này, WebView2 có thể hỏi địa chỉ máy của mọi link trong bài.
  const head = `<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta http-equiv="x-dns-prefetch-control" content="off"><link rel="stylesheet" href="${css}"></head>`;
  if (!own) {
    // Danh sách chương của .epub, để cột phải hiện ra.
    const toc = doc.body.getAttribute('data-toc');
    for (const { name } of [...doc.body.attributes]) doc.body.removeAttribute(name);
    if (toc) doc.body.setAttribute('data-toc', toc);
    return { srcDoc: `<!doctype html><html lang="vi" data-wait>${head}${doc.body.outerHTML}</html>`, sheets };
  }
  doc.head.remove();
  const html = doc.documentElement.outerHTML;
  const open = html.indexOf('<body');
  return { srcDoc: `<!doctype html>${html.slice(0, open)}${head}${html.slice(open)}`, sheets };
}

/** Lấy hết CSS ra khỏi trang: thẻ `<style>` thành danh sách, `style="…"` thành thuộc tính tạm. */
function takeStyles(doc: Document, base: string): Sheet[] {
  const fix = (css: string) =>
    css
      .replaceAll('url("view:', `url("${base}`)
      // Khung cao bằng cả bài, nên 100vh của file sẽ là cả bài. Đổi về chiều cao vùng đọc.
      .replace(/(?<=[\s:(,*/+])(-?(?:\d*\.)?\d+)[dsl]?vh\b/gi, `calc($1 * var(${VH}, 8px))`);
  const sheets = [...doc.querySelectorAll('style')].map((el) => {
    el.remove();
    return { css: fix(el.textContent ?? ''), media: el.getAttribute('media') ?? '' };
  });
  for (const el of doc.querySelectorAll('[style]')) {
    el.setAttribute(STYLE, fix(el.getAttribute('style') ?? ''));
    el.removeAttribute('style');
  }
  return sheets;
}

/**
 * Đưa CSS của file vào khung đã nạp xong. Đi qua CSSOM nên CSP vẫn giữ `style-src 'self'`; `@import` không có tác dụng,
 * còn ảnh trong CSS vẫn bị CSP của khung chặn nếu không thuộc Tài liệu.
 */
export function applySheets(doc: Document, sheets: Sheet[]) {
  const Sheet = (doc.defaultView as (Window & typeof globalThis) | null)?.CSSStyleSheet;
  if (!Sheet) return;
  doc.adoptedStyleSheets = sheets.map(({ css, media }) => {
    const sheet = new Sheet({ media });
    sheet.replaceSync(css);
    return sheet;
  });
  for (const el of doc.querySelectorAll<HTMLElement>(`[${STYLE}]`)) {
    el.style.cssText = el.getAttribute(STYLE)!;
    el.removeAttribute(STYLE);
  }
}
