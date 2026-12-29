/**
 * Kiểm Bản cũ và Thay file trên trình duyệt thật: Edge chạy ẩn, với đúng CSP của bản phát hành.
 * Chạy: npm run build, rồi node scripts/thu-ban-cu.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

const text = (name) => Array.from({ length: 60 }, (_, i) => `<p data-sourcepos="${i * 100}-${i * 100 + 90}">${name}, đoạn ${i + 1}. Docker đóng gói app cùng mọi thứ nó cần thành một image.</p>`).join('\n');
const NAMES = { 1: 'Đang dùng', 70: 'Bản cũ', 800: 'Bản thay' };
const old = (revision_id, reason, file_name, days) => ({
  revision_id, trash_id: revision_id + 1000, kind: 'md', file_name, size_bytes: 52_000, reason,
  replaced_at: new Date(2026, 11, 20, 14, 3).toISOString(), expires_at: new Date(Date.now() + days * 86_400_000).toISOString(),
});

const app = await openApp({
  docs: [
    {
      id: 1, title: 'Tóm tắt', kind: 'md',
      olds: [old(70, 'edited', 'Tom tat.md', 24.5), old(60, 'replaced', 'Một tên file rất dài để xem dòng này có bị tràn ra ngoài hộp hay không, bản cuối cùng.docx', 3)],
    },
    { id: 2, title: 'Sau', kind: 'md' },
  ],
  bookdoc: (url) => ({ type: 'text/html; charset=utf-8', body: text(NAMES[url.pathname.split('/')[2]] ?? 'Khác') }),
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, calls } = app;

const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const press = (name) =>
  js((n) => {
    const b = [...document.querySelectorAll('main button, aside button')].find((x) => x.textContent.trim() === n);
    if (!b) throw new Error(`không thấy nút ${n}`);
    b.click();
  }, name);
/** Việc ít dùng nằm trong nút ⋯. */
const rare = async (name) => {
  await js(() => document.querySelector('.write-acts .more button').click());
  await press(name);
};
const showing = (name) =>
  until(`đang hiện ${name}`, (n) => {
    const f = document.querySelector('iframe');
    return f?.style.visibility === 'visible' && !!f.contentDocument?.body?.textContent.includes(`${n}, đoạn 1.`);
  }, name);
/** Không gì tràn ngang ở thanh trên, dòng báo Bản cũ, hộp Bản cũ và cột phải. */
const fits = () => js(() => ['.top', '.old-bar', '.dlg', '.dlg-body', '.info'].flatMap((s) => {
  const el = document.querySelector(s);
  return el && el.scrollWidth > el.clientWidth ? [`${s} ${el.scrollWidth}/${el.clientWidth}`] : [];
}).concat((() => {
  const bar = document.querySelector('.old-bar');
  const under = bar && document.querySelector('.scroll.read').getBoundingClientRect().top < bar.getBoundingClientRect().bottom - 1;
  return under ? ['vùng cuộn đè lên dòng báo'] : [];
})()));

try {
  await size(1280, 800);
  await until('Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await showing('Đang dùng');
  check('cột phải có Sửa, Viết mới và nút ⋯, không tràn', (await js(() => document.querySelectorAll('.info .write-acts button').length)) === 3 && (await fits()).length === 0, await fits());
  await shot('ban-cu-nut');

  await rare('Bản cũ');
  await until('hai Bản cũ', () => document.querySelectorAll('.olds button').length === 2);
  check('hộp Bản cũ không tràn', (await fits()).length === 0, await fits());
  await shot('ban-cu-hop');

  await js(() => document.querySelector('.olds button').click());
  await showing('Bản cũ');
  await until('dòng báo', () => document.querySelector('.old-bar')?.textContent.includes('Bạn đang xem Bản cũ'));
  await js(() => (document.querySelector('.scroll.read').scrollTop = 1500));
  await sleep(1800);
  await shot('ban-cu-doc-thu');
  check('cuộn Bản cũ thì dòng báo vẫn còn, không ghi Chỗ đang đọc', (await calls('reading_save')).length === 0 && (await js(() => document.querySelector('.old-bar').getBoundingClientRect().top >= 0)));

  await size(480, 700);
  await js(() => (document.documentElement.dataset.theme = 'dark'));
  await sleep(300);
  check('cửa sổ 480 px: dòng báo không tràn', (await fits()).length === 0, await fits());
  await shot('ban-cu-hep-toi');

  await press('Dùng lại bản này');
  await until('bản được dùng lại', () => !document.querySelector('.old-bar') && !!document.querySelector('.toast'));
  await showing('Bản cũ');
  await js(() => document.querySelector('.top .more button').click());
  check('480 px: nút ⋯ trên thanh trên có Bản cũ, không tràn', (await js(() => !!document.querySelector('.top button[title^="Xem và lấy lại"]'))) && (await fits()).length === 0, await fits());
  await js(() => document.querySelector('.top button[title^="Xem và lấy lại"]').click());
  await until('danh sách', () => document.querySelector('.olds')?.textContent.includes('khi dùng lại bản khác'));
  check('480 px: hộp Bản cũ không tràn', (await fits()).length === 0, await fits());
  await shot('ban-cu-hop-hep');

  // Thay file từ hộp Bản cũ, đang cuộn dở bản trước.
  await js(() => (document.querySelector('.scroll.read').scrollTop = 900));
  await press('Thay file…');
  await showing('Bản thay');
  await until('khung tiến độ', () => document.querySelector('.tray header')?.textContent.includes('Đã thay file.'));
  await sleep(1500);
  const saves = (await calls('reading_save')).filter((c) => c.revision_id === 800);
  check('vị trí của bản trước không ghi vào bản mới', saves.length === 0, saves);
  check('mở bản mới ở đầu', (await js(() => document.querySelector('.scroll.read').scrollTop)) < 50);
  await shot('thay-file-hep');

  check('CSP không chặn gì của app', (await js(() => window.__blocked)).length === 0, await js(() => window.__blocked));
  check('không xin gì ra mạng', outside.length === 0, outside);
  check('không lỗi JavaScript', problems.length === 0, problems);
} catch (e) {
  check(e.message, false);
  await shot('loi');
} finally {
  await app.finish();
}
