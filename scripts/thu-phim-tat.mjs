/**
 * Kiểm Phím tắt (US-55) trên trình duyệt thật: Edge chạy ẩn, phím bấm trong Khung đọc và trong khung soạn.
 * Chạy: npm run build, rồi node scripts/thu-phim-tat.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

const words = 'Docker đóng gói app cùng mọi thứ nó cần thành một image. '.repeat(4).trim();
const BODY = Array.from({ length: 60 }, (_, i) => `Đoạn ${i + 1}. ${words}`);
let at = 0;
const VIEW = BODY.map((b) => {
  const html = `<p data-sourcepos="${at}-${at + b.length}">${b}</p>`;
  at += b.length + 2;
  return html;
}).join('\n');

const app = await openApp({
  docs: [
    { id: 1, title: 'Bài dài', kind: 'md', body: `${BODY.join('\n\n')}\n` },
    { id: 2, title: 'Bài hai', kind: 'md', body: 'hai\n' },
  ],
  bookdoc: () => ({ type: 'text/html; charset=utf-8', body: VIEW }),
  shots: process.argv[2],
});
const { problems, js, send, sleep, until, check, shot, click, key, calls } = app;
const CTRL = 2;
const dialog = () => js(() => document.querySelector('[role=dialog] h2')?.textContent ?? null);
const reading = async () => {
  await until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  await sleep(200);
};
const fontInFrame = () => js(() => getComputedStyle(document.querySelector('iframe').contentDocument.documentElement).fontSize);

try {
  await until('lưới Sách', () => !!document.querySelector('.book-card'));
  await js(() => (window.__alive = true));
  await key('/', 191, CTRL);
  check('Ctrl + / mở bảng Phím tắt', (await dialog()) === 'Phím tắt', await dialog());
  await shot('phim-tat');
  const fits = () => js(() => {
    const [box, body] = ['.dlg', '.dlg-body'].map((s) => document.querySelector(s));
    const r = box.getBoundingClientRect();
    return body.scrollWidth <= body.clientWidth && r.top >= 0 && r.bottom <= innerHeight;
  });
  check('bảng vừa cửa sổ, không tràn ngang', await fits());
  await send('Emulation.setDeviceMetricsOverride', { width: 480, height: 500, deviceScaleFactor: 1, mobile: false });
  check('cửa sổ nhỏ cũng vậy', await fits());
  await shot('phim-tat-hep');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
  await key('Escape', 27);
  check('Esc đóng bảng', (await dialog()) === null);

  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await reading();

  // Con trỏ nằm trong Khung đọc: phím không tự tới được cửa sổ của app.
  await click({ x: 640, y: 400 });
  check('đang ở trong Khung đọc', await js(() => document.activeElement?.tagName === 'IFRAME'));
  await key('=', 187, CTRL);
  await sleep(300);
  check('Ctrl + = trong Khung đọc: chữ to hơn đúng một nấc', (await fontInFrame()) === '20px', await fontInFrame());
  await key('0', 48, CTRL);
  await sleep(300);
  check('Ctrl + 0 về 18', (await fontInFrame()) === '18px', await fontInFrame());
  await key('F5', 116);
  await key('r', 82, CTRL);
  await sleep(500);
  check('F5, Ctrl + R không nạp lại app', await js(() => window.__alive === true));
  await key('k', 75, CTRL);
  await until('hộp Tìm', () => !!document.querySelector('[role=dialog]'));
  check('Ctrl + K trong Khung đọc vẫn mở ô Tìm', true);
  await key('Escape', 27);

  await click({ x: 640, y: 400 });
  await key('e', 69, CTRL);
  await until('khung soạn', () => !!document.querySelector('.ProseMirror'));
  await sleep(200);
  await send('Input.insertText', { text: 'MỚI ' });
  await key('s', 83, CTRL);
  await until('Đã lưu', () => /^Đã lưu lúc/.test(document.querySelector('.saved').textContent));
  const drafts = await calls('edit_save_draft');
  check('Ctrl + S ghi ngay, vẫn ở màn hình Viết', drafts.length === 1 && drafts[0].body.includes('MỚI') && (await js(() => !!document.querySelector('.ProseMirror'))), drafts.length);
  await key('Enter', 13, CTRL);
  await reading();
  const done = (await calls('edit_finish')).at(-1);
  check('Ctrl + Enter là Xong, không thêm dòng nào vào bài', done.body.replace('MỚI ', '') === `${BODY.join('\n\n')}\n`, done.body.slice(0, 200));

  await click({ x: 640, y: 400 });
  await key('n', 78, CTRL);
  await until('Bài viết mới', () => document.activeElement?.classList.contains('w-title'));
  check('Ctrl + N khi đọc: viết mới sau Tài liệu này', (await calls('note_create')).at(-1)?.target.after_document_id === 1, await calls('note_create'));
  check('không lỗi JavaScript', problems.length === 0, problems);
} catch (e) {
  check(e.message, false);
  await shot('loi');
} finally {
  await app.finish();
}
