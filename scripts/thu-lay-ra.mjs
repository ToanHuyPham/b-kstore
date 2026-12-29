/**
 * Kiểm Lưu file gốc và Xuất sách trên Edge chạy ẩn (US-31, US-32): nút ở màn hình Đọc và menu của Sách, tiến độ,
 * câu báo có đường dẫn dài, cửa sổ rộng và hẹp, sáng và tối.
 * Chạy: npm run build, rồi node scripts/thu-lay-ra.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

const app = await openApp({
  docs: [{ id: 1, title: 'Cài đặt', kind: 'md' }, { id: 2, title: 'Volume', kind: 'md' }],
  bookdoc: () => ({ body: '<p>Đoạn một.</p><p>Đoạn hai.</p>', type: 'text/html' }),
  shots: process.argv[2],
  fake: () => {
    const deep = `E:\\${'Tai_lieu_rat_dai_khong_co_dau_cach_'.repeat(4)}`;
    return {
      document_save_pick: () => `${deep}\\Cài đặt.md`,
      document_save_original: () => null,
      folder_pick: () => deep,
      // Chép xong khi script gọi `__exported()`.
      book_export: () => new Promise((done) => (window.__exported = () => done({ folder: `${deep}\\Học Docker (2)`, document_count: 1, damaged: ['Volume'] }))),
    };
  },
});
const { outside, problems, send, js, sleep, until, check, shot } = app;

const size = (width, height = 800) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const press = (text, root = 'body') =>
  js((t, r) => {
    const b = [...document.querySelectorAll(`${r} button`)].find((x) => x.textContent.trim().startsWith(t));
    if (!b) throw new Error(`không có nút ${t}`);
    b.click();
  }, text, root);
const toastStarts = (text) => until(`câu báo "${text}"`, (t) => document.querySelector('.toast span')?.textContent.startsWith(t), text);
/** Câu báo nằm gọn trong cột giữa, chữ không tràn ra ngoài khung. */
const toastFits = () =>
  js(() => {
    const t = document.querySelector('.toast');
    const [r, m] = [t.getBoundingClientRect(), document.querySelector('main').getBoundingClientRect()];
    return r.left >= m.left && r.right <= m.right && r.top >= m.top && t.scrollWidth <= t.clientWidth && document.documentElement.scrollWidth <= innerWidth;
  });

try {
  await size(1280);
  await until('Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await until('bài đọc', () => document.querySelector('iframe')?.contentDocument?.querySelectorAll('p').length === 2);
  await js(() => document.querySelector('.info .more button').click());
  await press('Lưu file gốc', '.info .menu');
  await toastStarts('Đã lưu vào E:\\');
  check('1280 px: câu báo đã lưu nằm gọn', await toastFits());
  await shot('da-luu');
  await size(480, 700);
  await sleep(300);
  check('480 px: câu báo đã lưu nằm gọn', await toastFits());
  await shot('da-luu-hep');
  await js(() => document.querySelector('.toast .ib').click());
  await js(() => document.querySelector('.top .more button').click());
  await until('nút trong ⋯', () => [...document.querySelectorAll('.top .menu button')].some((b) => b.textContent === 'Lưu file gốc…'));
  await shot('menu-hep');
  await size(1280);
  await js(() => document.querySelector('.crumb button').click());
  await until('về Sách', () => !!document.querySelector('.doc-row'));

  await js(() => document.querySelector('.book-head .more button').click());
  await shot('menu-sach');
  await press('Xuất sách…', '.menu');
  await toastStarts('Đang xuất Học Docker: 0/2 file');
  await js(() => window.__emit('job:progress', { job: 'export', done: 1, total: 2 }));
  await toastStarts('Đang xuất Học Docker: 1/2 file');
  await shot('dang-xuat');
  await js(() => window.__emit('tauri://close-requested', null));
  await until('hỏi khi đóng cửa sổ', () => document.querySelector('.dlg h2')?.textContent === 'Đang xuất Sách. Vẫn đóng?');
  await shot('hoi-dong');
  await js(() => (document.documentElement.dataset.theme = 'dark'));
  await js(() => window.__exported());
  await toastStarts('Đã xuất 1 Tài liệu vào E:\\');
  check('xuất xong thì thôi hỏi đóng', await js(() => !document.querySelector('.dlg')));
  check('câu báo có tên Tài liệu bị thiếu', await js(() => document.querySelector('.toast').textContent.includes('Thiếu Volume, vì File gốc bị hỏng.')));
  check('1280 px: câu báo đã xuất nằm gọn', await toastFits());
  await shot('da-xuat-toi');
  await size(480, 700);
  await sleep(300);
  check('480 px: câu báo đã xuất nằm gọn', await toastFits());
  await shot('da-xuat-hep-toi');

  check('CSP không chặn gì của app', (await js(() => window.__blocked)).length === 0, await js(() => window.__blocked));
  check('không xin gì ra mạng', outside.length === 0, outside);
  check('không lỗi JavaScript', problems.length === 0, problems);
} catch (e) {
  check(e.stack, false);
} finally {
  await app.finish();
}
