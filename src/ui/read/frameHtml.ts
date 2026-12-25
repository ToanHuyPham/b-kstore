import readerCss from './reader.css?url';

/** Rust đổi địa chỉ ảnh không được nạp thành `blocked:{địa chỉ thật}` (services/view.rs). */
const BLOCKED = 'blocked:';

/** Chỉ CSS và font của app, cùng ảnh nằm sẵn trong file. Không có gì từ mạng, không có script. */
const CSP = "default-src 'none'; style-src 'self'; font-src 'self'; img-src data:";

/**
 * Trang HTML cho Khung đọc, từ Bản đọc Rust đã lọc. DOMParser không nạp ảnh hay chạy script.
 * Ảnh trên mạng, ảnh nằm ngoài file thành khung trống kèm địa chỉ (US-23).
 */
export function frameHtml(body: string): string {
  const doc = new DOMParser().parseFromString(body, 'text/html');
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (/^data:image\//i.test(src)) continue;
    const box = doc.createElement('span');
    box.className = 'no-image';
    const alt = img.getAttribute('alt');
    if (alt) box.appendChild(doc.createElement('b')).textContent = alt;
    const address = src.startsWith(BLOCKED) ? src.slice(BLOCKED.length) : src;
    box.append(address ? `Ảnh không nạp: ${address}` : 'Ảnh không có địa chỉ');
    img.replaceWith(box);
  }
  const css = new URL(readerCss, document.baseURI).href;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><link rel="stylesheet" href="${css}"></head><body>${doc.body.innerHTML}</body></html>`;
}
