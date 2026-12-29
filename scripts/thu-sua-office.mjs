/**
 * Kiểm Sửa bằng Office trên trình duyệt thật: Edge chạy ẩn, với đúng CSP của bản phát hành. Office và Rust là giả,
 * file .docx vừa "lưu" là file mẫu thật, do mammoth.js đọc. Office thật: `cargo test office -- --ignored`.
 * Chạy: npm run build, rồi node scripts/thu-sua-office.mjs [thư mục lưu ảnh chụp]
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openApp } from './edge-an.mjs';

const DOCX = readFileSync(join(import.meta.dirname, '../src-tauri/tests/mau-office/word.docx'));
const text = (name) => Array.from({ length: 60 }, (_, i) => `<p data-sourcepos="${i * 100}-${i * 100 + 90}">${name}, đoạn ${i + 1}. Docker đóng gói app cùng mọi thứ nó cần thành một image.</p>`).join('\n');
const PASSWORD = { code: 'FILE_PASSWORD', message: 'File này có password. Hãy bỏ password rồi thêm lại.', details: null };

const app = await openApp({
  docs: [
    { id: 1, title: 'Báo cáo', kind: 'word', modes: ['flow', 'layout'], office_app: 'word' },
    { id: 2, title: 'Bài giảng', kind: 'word', modes: ['flow'], office_app: 'powerpoint' },
    { id: 3, title: 'Chi tiêu', kind: 'word', modes: ['flow'], office_app: 'excel' },
  ],
  bookdoc: (url) =>
    url.pathname.startsWith('/import/')
      ? { status: 206, headers: { 'Content-Range': `bytes 0-${DOCX.length - 1}/${DOCX.length}`, 'Access-Control-Expose-Headers': 'Content-Range' }, body: DOCX }
      : { type: 'text/html; charset=utf-8', body: text(url.pathname.split('/')[2] === '600' ? 'Bản vừa lưu' : 'Bản đầu') },
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, calls, key } = app;

const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const press = (name) =>
  js((n) => {
    const b = [...document.querySelectorAll('main button, aside button')].find((x) => x.textContent.trim() === n);
    if (!b || b.disabled) throw new Error(`không bấm được nút ${n}`);
    b.click();
  }, name);
const showing = (name) =>
  until(`đang hiện ${name}`, (n) => {
    const f = document.querySelector('iframe');
    return f?.style.visibility === 'visible' && !!f.contentDocument?.body?.textContent.includes(`${n}, đoạn 1.`);
  }, name);
const bar = (words) => until(`dải báo "${words}"`, (w) => !!document.querySelector('.old-bar')?.textContent.includes(w), words);
const emit = (change) => js((c) => void window.__emit('document:changed', { document_id: 1, app: 'word', change: c, kept_dir: null }), change);
/** Không gì tràn ngang, và dải báo không bị vùng cuộn đè. */
const fits = () =>
  js(() => {
    const wide = ['.top', '.old-bar', '.info', '.info .write-acts', '.info .write-acts button'].flatMap((s) =>
      [...document.querySelectorAll(s)].filter((el) => el.scrollWidth > el.clientWidth).map((el) => `${s} ${el.textContent} ${el.scrollWidth}/${el.clientWidth}`),
    );
    const out = [...document.querySelectorAll('.top button')].filter((e) => e.getBoundingClientRect().right > innerWidth).map((e) => e.title);
    const b = document.querySelector('.old-bar');
    const under = b && document.querySelector('.scroll.read').getBoundingClientRect().top < b.getBoundingClientRect().bottom - 1;
    return [...wide, ...out, ...(under ? ['vùng cuộn đè lên dải báo'] : [])];
  });
const allFit = async (name) => check(`${name}: không tràn`, (await fits()).length === 0, await fits());

try {
  await size(1280, 800);
  await until('Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await showing('Bản đầu');
  await allFit('cột phải có nút Sửa bằng Word');
  await shot('office-nut');

  await press('Sửa bằng Word');
  await bar('Đang sửa bằng Word.');
  await js(() => document.querySelector('.info .more button').click());
  check('đang sửa thì nút Thay file tắt', await js(() => [...document.querySelectorAll('.info button')].find((b) => b.textContent === 'Thay file…').disabled));
  await js(() => document.querySelector('.info .more button').click());
  await allFit('dải đang sửa');
  await shot('office-dang-sua');

  // Edge chạy ẩn có lúc vẽ khung hình rất thưa, mà chưa vẽ thì trang chưa biết mình vừa cuộn.
  await js(() => {
    document.querySelector('.scroll.read').scrollTop = 900;
    return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))));
  });
  await emit('saved');
  await emit('saved');
  await showing('Bản vừa lưu');
  const commits = await calls('import_commit');
  check('một lần lưu chỉ lấy một bản, mammoth đọc được file', commits.length === 1 && commits[0].converted?.html?.length > 0 && commits[0].failure === null, commits);
  const order = await js(() => JSON.parse(sessionStorage.st).calls.map((c) => c[0]).filter((c) => ['reading_save', 'import_commit'].includes(c)));
  check('ghi Chỗ đang đọc trước rồi mới thay bản', order.indexOf('reading_save') >= 0 && order.indexOf('reading_save') < order.indexOf('import_commit'), order);
  await sleep(300);
  check('bản mới mở ra đúng chỗ đang đọc', (await js(() => document.querySelector('.scroll.read').scrollTop)) > 500);
  await bar('Đang sửa bằng Word.');
  await shot('office-da-lay');

  await js((e) => void (window.__take = e), PASSWORD);
  await emit('saved');
  await bar('Không lấy được bản mới.');
  await allFit('dải báo lỗi');
  await shot('office-loi');
  await size(480, 700);
  await js(() => (document.documentElement.dataset.theme = 'dark'));
  await sleep(300);
  await allFit('480 px, dải báo lỗi');
  await shot('office-loi-hep-toi');
  await press('Mở lại bằng Word');
  await until('gọi edit_begin lần nữa', () => JSON.parse(sessionStorage.st).calls.filter((c) => c[0] === 'edit_begin').length === 2);

  await js(() => void (window.__take = null));
  await emit('closed');
  await until('hết dải báo', () => !document.querySelector('.old-bar'));
  await size(900, 800);
  await sleep(300);
  await allFit('900 px');

  await js(() => delete document.documentElement.dataset.theme);
  await size(1280, 800);
  await key('ArrowRight', 39, 2);
  await until('nút PowerPoint', () => !!document.querySelector('.info')?.textContent.includes('Sửa bằng PowerPoint'));
  await allFit('nút Sửa bằng PowerPoint');
  await shot('office-powerpoint');
  await js(() => void (window.__noExcel = true));
  await key('ArrowRight', 39, 2);
  await until('lời giải thích', () => !!document.querySelector('.info')?.textContent.includes('Máy này không có Excel'));
  check('máy không có Excel thì nút tắt', await js(() => [...document.querySelectorAll('.info button')].find((b) => b.textContent === 'Sửa bằng Excel').disabled));
  await shot('office-khong-co-excel');

  check('CSP không chặn gì của app', (await js(() => window.__blocked)).length === 0, await js(() => window.__blocked));
  check('không xin gì ra mạng', outside.length === 0, outside);
  check('không lỗi JavaScript', problems.length === 0, problems);
} catch (e) {
  check(e.message, false);
  await shot('loi');
} finally {
  await app.finish();
}
