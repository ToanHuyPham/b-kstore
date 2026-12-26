/**
 * Kiểm Đọc bảng tính (US-42), Word (US-16) và EPUB (US-44) trên Edge chạy ẩn, với CSP thật. Không mở cửa sổ, không cần Rust.
 * Chạy: npm run build, rồi node scripts/thu-bang-tinh-epub.mjs [thư mục lưu ảnh chụp]
 *
 * Word đổi bằng đúng Web Worker của bản build, trên file mẫu do Word tạo. Việc lọc và lưu của Rust có test riêng.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { openApp } from './edge-an.mjs';

const ROOT = join(import.meta.dirname, '..');
const DOCX = readFileSync(join(ROOT, 'src-tauri/mau/mau.docx'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');
const worker = readdirSync(join(ROOT, 'dist/assets')).find((f) => /^word\.worker-.*\.js$/.test(f));

let at = 0;
const p = (text) => {
  const html = `<p data-sourcepos="${at}-${at + text.length}">${text}</p>`;
  at += text.length;
  return html;
};
const TOC = JSON.stringify([
  { text: 'Chương 1: Mở & "đầu"', level: 1, href: '#c2' },
  { text: 'Chương 2', level: 1, href: '#c3' },
]).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
const chapter = (n, body) => `<section id="c${n}">${body}</section>`;
const EPUB = `<html><head></head><body data-toc="${TOC}">
${chapter(1, '<svg viewBox="0 0 600 900" width="100%" height="100%"><image id="bia" width="600" height="900" href="view:a.png"></image></svg>')}
${chapter(2, `<h1>Mở đầu</h1>${Array.from({ length: 50 }, (_, i) => p(`Đoạn ${i + 1}. ${'Docker đóng gói app. '.repeat(15)}`)).join('')}`)}
${chapter(3, `<h1>Chương hai</h1><p><img src="unshown:hinh.emf"></p>${p('Hết. '.repeat(400))}`)}</body></html>`;

const app = await openApp({
  docs: [
    {
      id: 1,
      title: 'Chi tiêu',
      kind: 'sheet',
      page_count: 3,
      sheets: [
        { name: 'Lớn', rows: 50_000, widths: [14, 40, ...Array(60).fill(10)], truncated: true },
        { name: 'Nhỏ', rows: 5, widths: [8, 8, 8], truncated: false },
        { name: 'Trống', rows: 0, widths: [], truncated: false },
      ],
    },
    { id: 2, title: 'Truyện', kind: 'epub' },
  ],
  bookdoc: (url) => {
    if (url.pathname.endsWith('.docx')) return { type: 'application/octet-stream', body: DOCX };
    if (url.pathname.endsWith('index.html')) return { type: 'text/html; charset=utf-8', body: EPUB };
    return { type: 'image/png', body: PNG };
  },
  shots: process.argv[2],
});
const { APP, served, outside, problems, js, sleep, until, check, shot, calls } = app;
const scrollTo = async (top, left = 0) => {
  await js((t, l) => void Object.assign(document.querySelector('.scroll.read'), { scrollTop: t, scrollLeft: l }), top, left);
  await sleep(400);
};
/** Những gì đang nằm đúng chỗ: phần tử ở góc trên trái của vùng ô, và ô dòng đầu, cột đầu của nó. */
const grid = () =>
  js(() => {
    const box = document.querySelector('.scroll.read').getBoundingClientRect();
    const top = document.querySelector('.sheet-top').getBoundingClientRect();
    const text = (x, y) => document.elementFromPoint(x, y)?.closest('.sheet-row > div')?.textContent ?? null;
    const head = document.querySelector('.sheet-row').getBoundingClientRect();
    return {
      corner: text(box.left + 40, head.top + 15),
      column: text(box.left + 500, head.top + 15),
      row: text(box.left + 40, head.top + 60),
      cell: text(box.left + 500, head.top + 60),
      gap: Math.round(head.top - top.bottom),
      topAt: Math.round(top.top - box.top),
      drawn: document.querySelectorAll('.sheet-row > div').length,
    };
  });

try {
  await until('lưới Sách', () => !!document.querySelector('.book-card'));

  // Word: chạy worker của bản build ngay trong trang app, dưới CSP thật.
  check('bản build có worker đổi Word', !!worker);
  const word = await js(async (file) => {
    const bytes = await (await fetch('http://bookdoc.localhost/a.docx')).arrayBuffer();
    const w = new Worker(`/assets/${file}`, { type: 'module' });
    const run = (data) =>
      new Promise((r) => {
        w.onmessage = (e) => r(e.data);
        w.onerror = (e) => r({ error: `worker: ${e.message}` });
        w.postMessage(data);
      });
    const good = await run(bytes);
    const bad = await run(new TextEncoder().encode('không phải zip').buffer);
    w.terminate();
    return { good, bad };
  }, worker);
  const html = word.good.html ?? '';
  check('đổi .docx: có tiêu đề, bảng, danh sách', ['<h1', '<h2', '<table', '<ul', '<ol'].every((t) => html.includes(t)), word.good);
  const image = /src="crc:([0-9a-f]{8})-(\d+)"/.exec(html);
  const known = image && DOCX.includes(Buffer.from(Uint32Array.of(parseInt(image[1], 16)).buffer));
  check('ảnh ghi bằng CRC-32 có thật trong .docx', !!known, image);
  check('.docx hỏng thì worker báo lỗi', 'error' in word.bad, word.bad);

  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  check('Mục lục ghi "Bảng tính, 3 sheet"', await js(() => document.querySelector('.doc-row').textContent.includes('Bảng tính, 3 sheet')));
  check('chưa đọc Word thì không nạp mammoth.js', !served.some((s) => /word-|wordHtml/.test(s) && !s.includes('worker')), served);
  await js(() => document.querySelector('.doc-row').click());
  await until('bảng', () => document.querySelectorAll('.sheet-row').length > 10 && document.querySelector('.sheet').textContent.includes('S1 dòng 2'));
  await sleep(300);
  await shot('bang-tinh');
  const start = await grid();
  check('mở bảng: dòng đầu, cột đầu, ô đúng chỗ', start.corner === 'Cột 1' && start.row === 'S1 dòng 3' && start.gap === 0, start);
  check('báo chỉ hiện 50.000 dòng đầu', await js(() => document.querySelector('.sheet-top').textContent.includes('Chỉ hiện 50.000 dòng đầu. Lưu file gốc để xem đủ.')));

  await scrollTo(30 * 30_000, 3000);
  await until('dòng ở giữa', () => /S1 dòng 300\d\d/.test(document.querySelector('.sheet').textContent));
  await sleep(200);
  await shot('bang-tinh-giua');
  const middle = await grid();
  const row = /S1 dòng (\d+)/.exec(middle.row)?.[1];
  const column = /Cột (\d+)/.exec(middle.column)?.[1];
  check('cuộn dọc và ngang: dòng đầu, cột đầu đứng yên', middle.corner === 'Cột 1' && Number(row) > 29_000 && Number(column) > 10 && middle.topAt === 0 && middle.gap === 0, middle);
  check('ô khớp với tên dòng và tên cột của nó', middle.cell === `${row}.${column}`, middle);
  check('chỉ vẽ các ô đang thấy', middle.drawn < 1500, middle.drawn);
  check('số căn phải', await js(() => getComputedStyle(document.querySelector('.sheet-row > .number')).textAlign === 'right'));

  await js(() => [...document.querySelectorAll('.sheet-row > div.number')].at(-1).click());
  await sleep(200);
  check('bấm ô thì hiện chữ của ô trong vùng đang thấy', await js(() => {
    const r = document.querySelector('.sheet-cell').getBoundingClientRect();
    return /^\d+\.\d+$/.test(document.querySelector('.sheet-cell').textContent) && r.bottom <= innerHeight && r.left >= 0 && r.height > 20;
  }));

  const tab = async (name) => {
    await js((n) => [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === n).click(), name);
    await sleep(400);
  };
  await tab('Nhỏ');
  await until('sheet Nhỏ', () => document.querySelector('.sheet').textContent.includes('S2 dòng 5'));
  await shot('bang-tinh-nho');
  check('đổi sheet: về đầu, không báo thiếu dòng', await js(() => document.querySelector('.scroll.read').scrollTop === 0 && !document.querySelector('.sheet-top').textContent.includes('Chỉ hiện')));
  await tab('Trống');
  check('sheet trống thì nói trống', await js(() => document.querySelector('.sheet').textContent.includes('Sheet này trống.')));
  await tab('Lớn');
  await until('sheet Lớn', () => /S1 dòng 300\d\d/.test(document.querySelector('.sheet').textContent));
  await sleep(200);
  check('quay lại sheet Lớn thì về dòng cũ', (await grid()).row === middle.row, [await grid(), middle]);
  await sleep(1500);

  await js(() => document.querySelector('.crumb button:last-of-type').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await sleep(300);
  const saved = (await calls('reading_save')).filter((c) => c.document_id === 1 && c.position).at(-1)?.position;
  check('nhớ sheet và chỗ trong sheet', saved?.page_no === 1 && Math.abs(saved.ratio - 0.6) < 0.01, saved);
  await js(() => document.querySelector('.doc-row').click());
  await until('dòng cũ', () => /S1 dòng 300\d\d/.test(document.querySelector('.sheet')?.textContent ?? ''));
  await sleep(300);
  check('mở lại bảng tính thì về dòng cũ', Math.abs(Number(/S1 dòng (\d+)/.exec((await grid()).row)?.[1]) - row) <= 1, [await grid(), row]);

  await js(() => [...document.querySelectorAll('.doc-ends button')].at(-1).click());
  await until('EPUB', () => document.querySelector('iframe')?.style.visibility === 'visible');
  await sleep(500);
  await shot('epub');
  const cover = await js(() => {
    const f = document.querySelector('iframe');
    const r = f.contentDocument.querySelector('svg').getBoundingClientRect();
    return { width: r.width, height: r.height, frame: f.clientWidth, href: f.contentDocument.querySelector('#bia').getAttribute('href') };
  });
  check('bìa SVG vừa bề ngang, trỏ tới ảnh trong EPUB', cover.width > 100 && cover.width <= cover.frame && Math.abs(cover.height / cover.width - 1.5) < 0.1 && cover.href.endsWith('/view/2/a.png'), cover);
  check('ảnh không vẽ được thì là khung trống có tên', await js(() => document.querySelector('iframe').contentDocument.querySelector('.no-image').textContent === 'Loại ảnh này không hiện được: hinh.emf'));
  const list = await js(() => [...document.querySelectorAll('.toc button')].map((b) => b.textContent));
  check('cột phải là danh sách chương của EPUB', list.join('|') === 'Chương 1: Mở & "đầu"|Chương 2', list);
  await js(() => [...document.querySelectorAll('.toc button')].at(-1).click());
  await sleep(500);
  await shot('epub-chuong-2');
  const top = await js(() => {
    const f = document.querySelector('iframe');
    return f.getBoundingClientRect().top + f.contentDocument.querySelector('#c3').getBoundingClientRect().top - document.querySelector('.scroll.read').getBoundingClientRect().top;
  });
  check('bấm tên chương thì tới chương đó', Math.abs(top) < 80, top);
  check('không xin gì từ mạng', outside.length === 0, [outside, APP]);
  check('không có lỗi script nào của app', problems.length === 0, problems);
} catch (e) {
  check(`chạy hết: ${e.stack}`, false);
}
await app.finish();
