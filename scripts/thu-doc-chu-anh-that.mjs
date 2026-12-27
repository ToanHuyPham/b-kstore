/**
 * Đọc chữ trong ảnh của PDF scan (US-50) bằng bộ đọc thật của Windows, trên app thật, trong thư mục tạm.
 * Cửa sổ app có hiện lên, đóng BokStorage trước. In ra tỉ lệ từ đọc đúng, tốc độ và bộ nhớ.
 *
 *   node scripts/thu-doc-chu-anh-that.mjs <bokstorage.exe> [thư mục để lưu ảnh chụp]
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addFile, check, files, finish, library, memory, open, sleep } from './app-that.mjs';
import { scanPdf } from './mau-pdf.mjs';

const SHOTS = process.argv[3];
const PAGES = 30;
const TEXT = [
  'Hướng dẫn cấu hình máy chủ cho người mới bắt đầu',
  'Trước khi cài đặt, hãy kiểm tra dung lượng ổ đĩa và kết nối mạng.',
  'Mỗi quyển sách gồm nhiều mục, mỗi mục chứa các tài liệu được sắp xếp',
  'theo thứ tự đọc. Điều khoản thanh toán: khách hàng chuyển khoản trong',
  'vòng mười ngày kể từ lúc nhận hóa đơn. Nếu quá hạn, hợp đồng sẽ tự động',
  'chấm dứt và hai bên cùng giải quyết những vấn đề còn lại. Buổi họp tuần',
  'sau bàn về ngân sách, lịch trình triển khai và việc tuyển thêm kỹ sư.',
];
const fold = (s) => s.toLowerCase().replaceAll('đ', 'd').normalize('NFD').replace(/\p{M}/gu, '').match(/[a-z0-9]+/g) ?? [];

let w;
try {
  w = await open();
  await w.invoke('library_create', { path: library });
  const book = await w.invoke('book_create', { request_id: 'r1', title: 'Sách scan', description: '', tags: [] });
  const section = book.value?.sections?.[0]?.id ?? (await w.invoke('book_get', { book_id: 1 })).value.sections[0].id;

  // Trang giả làm bản scan 200 dpi: giấy ngả xám, hơi nghiêng, có hạt.
  const scan = await w.js((lines) => {
    const c = Object.assign(document.createElement('canvas'), { width: 1654, height: 2339 });
    const g = c.getContext('2d');
    g.fillStyle = '#ece9e2';
    g.fillRect(0, 0, c.width, c.height);
    g.translate(150, 220);
    g.rotate(0.008);
    g.fillStyle = '#2b2b2b';
    lines.forEach((line, i) => {
      g.font = `${i ? 36 : 48}px "Times New Roman"`;
      g.fillText(line, 0, i * 62);
    });
    const { data } = g.getImageData(0, 0, c.width, c.height);
    let out = '';
    for (let i = 0; i < data.length; i += 4) out += String.fromCharCode(Math.max(0, Math.min(255, data[i] + Math.random() * 30 - 15)));
    return btoa(out);
  }, TEXT);
  const image = { width: 1654, height: 2339, gray: Buffer.from(scan, 'base64') };
  const path = join(files, 'Ban scan.pdf');
  writeFileSync(path, scanPdf(Array.from({ length: PAGES }, () => image)));
  const added = await addFile(w, section, path, { page_count: PAGES, texts: [] });
  check('thêm PDF scan', !added.error, added.error);

  await w.send('Page.enable');
  await w.send('Page.reload');
  await sleep(500);
  await w.until('Sách', () => !!document.querySelector('.book-card'));
  await w.js(() => document.querySelector('.book-card').click());
  await w.until('Mục lục', () => !!document.querySelector('.doc-row'));
  check('Mục lục nói không tìm được bên trong', await w.js(() => document.querySelector('main').textContent.includes('Không tìm được bên trong')));
  await w.js(() => document.querySelector('.doc-row').click());
  await w.until('Trang đầu', () => !!document.querySelector('.pdf-page canvas'));
  await w.js(() => window.resizeTo?.(1400, 900));
  await w.until('nút đọc chữ', () => !!document.querySelector('[aria-label="Chữ trong ảnh"] button'));
  await sleep(1500);
  const base = memory(w.app.pid).mb;

  const t0 = Date.now();
  await w.js(() => document.querySelector('[aria-label="Chữ trong ảnh"] button').click());
  let peak = 0;
  for (;;) {
    await sleep(700);
    peak = Math.max(peak, memory(w.app.pid).mb.total ?? 0);
    const text = await w.js(() => document.querySelector('[aria-label="Chữ trong ảnh"]')?.innerText ?? '');
    if (text.includes('Đã đọc xong')) break;
    if (!text.includes('Đang')) throw new Error(`Dừng giữa chừng: ${text}`);
    if (Date.now() - t0 > 180_000) throw new Error('Đọc quá 3 phút');
  }
  console.log(`${PAGES} Trang trong ${((Date.now() - t0) / 1000).toFixed(1)} giây. Bộ nhớ trước ${JSON.stringify(base)}, cao nhất ${peak} MB.`);
  await sleep(4000);
  console.log(`Bộ nhớ sau khi xong ${JSON.stringify(memory(w.app.pid).mb)}`);

  const find = async (q) => {
    const r = await w.invoke('search', { q, limit: 50, cursor: null });
    if (r.error) throw new Error(JSON.stringify(r.error));
    return r.value.results;
  };
  const words = [...new Set(TEXT.flatMap(fold))].filter((x) => x.length > 1);
  const hit = [];
  for (const word of words) if ((await find(word)).length) hit.push(word);
  console.log(`Tìm ra ${hit.length}/${words.length} từ. Sót: ${words.filter((x) => !hit.includes(x)).join(' ')}`);
  check('tìm ra ít nhất 75% số từ', hit.length / words.length >= 0.75);
  const phrase = await find('cấu hình máy chủ');
  check('gõ có dấu vẫn ra, đúng Trang', phrase[0]?.page_no >= 1, phrase);
  console.log(`Đoạn trích: ${phrase[0]?.snippet.map((s) => s[0]).join('')}`);
  if (SHOTS) {
    const { result } = await w.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(SHOTS, 'ocr-that.png'), Buffer.from(result.data, 'base64'));
  }
  check('không có lỗi trong giao diện', w.problems.length === 0, w.problems);
} catch (e) {
  check(e.stack, false);
} finally {
  await finish(w);
}
