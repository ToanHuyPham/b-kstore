/**
 * Kiểm việc đọc chữ trong ảnh của PDF scan trên Edge chạy ẩn (US-50): vẽ Trang ra ảnh xám, tiến độ, dừng, làm tiếp.
 * Bộ đọc của Windows là giả, phần thật nằm ở scripts/thu-app-that.mjs.
 * Chạy: npm run build, rồi node scripts/thu-doc-chu-anh.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';
import { scanPdf } from './mau-pdf.mjs';

const PAGES = 12;
/** Ảnh trắng, có một ô đen ở giữa. */
const gray = Buffer.alloc(595 * 842, 255);
for (let y = 300; y < 340; y++) gray.fill(0, y * 595 + 200, y * 595 + 400);
const pdf = scanPdf(Array.from({ length: PAGES }, () => ({ width: 595, height: 842, gray })));

const app = await openApp({
  docs: [
    { id: 1, title: 'Bản scan', kind: 'pdf', page_count: PAGES, image_pages: PAGES },
    { id: 2, title: 'Ghi chú', kind: 'md' },
  ],
  bookdoc: (url, req) => {
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (!m) return { type: 'text/html; charset=utf-8', body: '<p data-sourcepos="0-3">Chữ</p>' };
    const begin = Number(m[1]);
    const end = Math.min(m[2] ? Number(m[2]) + 1 : Infinity, pdf.length);
    const headers = { 'Content-Range': `bytes ${begin}-${end - 1}/${pdf.length}`, 'Accept-Ranges': 'bytes', 'Access-Control-Expose-Headers': 'Content-Range' };
    return { status: 206, type: 'application/pdf', headers, body: pdf.subarray(begin, end) };
  },
  shots: process.argv[2],
});
const { outside, problems, js, sleep, until, check, shot, key } = app;
const sent = () => js(() => JSON.parse(sessionStorage.st).ocr?.[1] ?? []);
const press = (text) => js((t) => [...document.querySelectorAll('[aria-label="Chữ trong ảnh"] button')].find((b) => b.textContent.startsWith(t)).click(), text);
const hint = () => js(() => document.querySelector('[aria-label="Chữ trong ảnh"] .hint')?.textContent);

try {
  await until('Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await until('Trang scan', () => !!document.querySelector('.pdf-page canvas'));
  check('PDF scan có nút đọc chữ', (await hint())?.startsWith('12 Trang chỉ có ảnh'), await hint());
  await shot('ocr-truoc');
  await press('Đọc chữ trong ảnh');
  await until('vài Trang đầu', () => (JSON.parse(sessionStorage.st).ocr?.[1]?.length ?? 0) >= 2);
  await press('Dừng');
  await until('đã dừng', () => document.querySelector('[aria-label="Chữ trong ảnh"] button')?.textContent.startsWith('Đọc tiếp'));
  const half = await sent();
  check('dừng giữa chừng', half.length >= 2 && half.length < PAGES, half.length);
  const [a] = half;
  check('ảnh gửi đi đủ byte, cỡ 250 dpi', a.width === 2065 && a.height === 2923 && a.bytes === a.width * a.height, a);
  check('ảnh có nội dung của Trang', a.darkest < 30, a);
  await shot('ocr-dung');

  await press('Đọc tiếp');
  await until('đang chạy', () => !!document.querySelector('[aria-label="Chữ trong ảnh"] progress'));
  await shot('ocr-dang-doc');
  // Sang Tài liệu khác thì việc vẫn chạy.
  await key('ArrowRight', 39, 2);
  await until('Ghi chú', () => document.querySelector('.crumb')?.textContent.includes('Ghi chú'));
  await until('đủ Trang', (n) => JSON.parse(sessionStorage.st).ocr[1].length === n, PAGES);
  check('đọc tiếp đúng các Trang còn lại, mỗi Trang một lần', (await sent()).map((o) => o.page).join() === Array.from({ length: PAGES }, (_, i) => i + 1).join(), await sent());
  await key('ArrowLeft', 37, 2);
  await until('quay lại', () => document.querySelector('.crumb')?.textContent.includes('Bản scan') && !!document.querySelector('.pdf-page canvas'));
  await sleep(200);
  check('xong thì nói đã tìm được', (await hint())?.startsWith('Đã đọc xong'), await hint());

  check('không xin gì từ mạng', outside.length === 0, outside);
  check('không có lỗi trong trang', problems.length === 0, problems);
} catch (e) {
  check(e.stack, false);
  await shot('ocr-loi');
} finally {
  await app.finish();
}
