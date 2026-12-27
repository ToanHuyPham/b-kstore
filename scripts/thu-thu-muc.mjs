/**
 * Thêm cả thư mục (US-47) trên app thật, trong thư mục tạm. Cửa sổ app có hiện lên, đóng BokStorage trước.
 * Hộp chọn thư mục của Windows không bấm được bằng máy nên trả lời thay cho nó, phần còn lại đều thật.
 *
 *   node scripts/thu-thu-muc.mjs <bokstorage.exe> [thư mục để lưu ảnh chụp]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { check, files, finish, library, open, sleep } from './app-that.mjs';
import { samplePdf } from './mau-pdf.mjs';

const SHOTS = process.argv[3];
const PDF = samplePdf();
const root = join(files, 'Học Kubernetes');
const put = (name, body) => {
  mkdirSync(dirname(join(root, name)), { recursive: true });
  writeFileSync(join(root, name), body);
};
put('Mở đầu.md', '# Mở đầu\n\nXin chào');
put('Bài 10/Kết.txt', 'Hết');
put('Bài 2/10 Mạng.md', '# Mạng');
put('Bài 2/9 Pod.pdf', PDF);
put('Bài 2/Thêm/Ảnh.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><rect width="30" height="20" fill="green"/></svg>');
put('Công cụ/cai.exe', 'x');
put('.git/config.md', 'x');

let w;
try {
  w = await open();
  await w.invoke('library_create', { path: library });
  check('file lẻ không phải thư mục', (await w.invoke('folder_scan', { path: join(root, 'Mở đầu.md') })).value === null);
  check('không lấy gì trong Thư viện', (await w.invoke('folder_scan', { path: library })).value.sections.length === 0);

  await w.send('Page.enable');
  await w.send('Page.reload');
  await sleep(500);
  await w.until('màn hình chính', () => !!document.querySelector('.empty-hero'));
  const shot = async (name) => {
    if (!SHOTS) return;
    const { result } = await w.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(SHOTS, name), Buffer.from(result.data, 'base64'));
  };
  await shot('trong.png');
  const click = (text, within = 'body') =>
    w.js((t, sel) => [...document.querySelector(sel).querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t)).click(), text, within);
  await w.js((path) => {
    const real = window.fetch;
    const reply = () => new Response(JSON.stringify(path), { headers: { 'Content-Type': 'application/json', 'Tauri-Response': 'ok' } });
    window.fetch = (url, ...rest) => (String(url).endsWith('/folder_pick') ? Promise.resolve(reply()) : real(url, ...rest));
  }, root);
  await click('Thêm cả thư mục');
  await w.until('hộp xem trước', () => !!document.querySelector('[role=dialog] .folder-list'));
  const rows = await w.js(() => [...document.querySelectorAll('.folder-list li')].map((li) => li.innerText.replace(/\s+/g, ' ').trim()));
  check('xem trước đúng Mục và số file', rows.join('|') === 'Nội dung 1 file|Bài 2 2 file|Bài 2 / Thêm 1 file|Bài 10 1 file', rows);
  check('nói loại bị bỏ qua', await w.js(() => document.querySelector('[role=dialog]').textContent.includes('.exe (1)')));
  await shot('xem-truoc.png');
  await click('Thêm 5 file', '[role=dialog]');
  await w.until('thêm xong', () => document.querySelector('.tray header b')?.textContent.startsWith('Đã thêm'));
  const summary = await w.js(() => document.querySelector('.tray').innerText);
  check('thêm đủ 5 file', summary.startsWith('Đã thêm 5 file.'), summary);
  await sleep(500);
  await shot('xong.png');
  const books = (await w.invoke('books_list', { tag_id: null })).value;
  const book = (await w.invoke('book_get', { book_id: books[0].id })).value;
  const got = book.sections.map((s) => `${s.title}: ${s.documents.map((d) => d.title).join(', ')}`);
  check('đúng thứ tự', got.join('|') === 'Nội dung: Mở đầu|Bài 2: 9 Pod, 10 Mạng|Bài 2 / Thêm: Ảnh|Bài 10: Kết', got);
  check('tên Sách là tên thư mục', book.title === 'Học Kubernetes', book.title);
  check('không có lỗi trong giao diện', w.problems.length === 0, w.problems);
} catch (e) {
  check(e.stack, false);
} finally {
  await finish(w);
}
