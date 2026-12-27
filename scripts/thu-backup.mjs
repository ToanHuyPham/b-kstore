/**
 * Kiểm Backup và Khôi phục từ backup trên Edge chạy ẩn (US-33, US-34, US-35): dải vàng, mục Backup trong Cài đặt,
 * hộp Khôi phục và kết quả, với đường dẫn dài, cửa sổ rộng và hẹp, sáng và tối.
 * Chạy: npm run build, rồi node scripts/thu-backup.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

const app = await openApp({
  docs: [{ id: 1, title: 'Cài đặt', kind: 'md' }],
  bookdoc: () => ({ body: '<p>Đoạn một.</p>', type: 'text/html' }),
  shots: process.argv[2],
  fake: () => {
    const deep = `E:\\${'Thu_muc_backup_rat_dai_khong_co_dau_cach_'.repeat(4)}`;
    const line = (x) => ({ folder: deep, status: 'ok', started_at: '2026-12-25T08:30:00', finished_at: '2026-12-25T08:31:00', files_missing: 0, error_code: null, ...x });
    const failed = line({ status: 'failed', error_code: 'BACKUP_FOLDER_MISSING' });
    let status = { folder: deep, same_drive: true, last: failed, last_ok: line({ finished_at: '2026-12-16T07:05:00' }), warn_days: 9 };
    window.__done = () => {
      status = { ...status, last: line({}), last_ok: line({}), warn_days: null };
      window.__emit('backup:done', null);
    };
    const snapshot = (i) => ({ path: `${deep}\\${i}`, created_at: `2026-12-${25 - i}T08:31:00`, library_path: i % 2 ? 'C:\\BokStorage' : `D:\\${deep.slice(3)}`, book_count: 12, document_count: 340, size_bytes: 5e8 });
    return {
      folder_pick: () => `D:\\${'Thu_muc_trong_cho_Thu_vien_moi_'.repeat(4)}`,
      library_check_path: () => ({ onedrive: true, error: null }),
      backup_status: () => status,
      backup_run: () => void (status = { ...status, last: line({ status: 'running', finished_at: null }) }),
      backup_snapshots: () => Array.from({ length: 14 }, (_, i) => snapshot(i)),
      // Khôi phục xong khi script gọi `__restored()`.
      backup_restore: () =>
        new Promise((done) => {
          window.__restored = () =>
            done({
              state: { screen: 'home', library_path: `D:\\${'Thu_muc_trong_cho_Thu_vien_moi_'.repeat(4)}` },
              damaged: Array.from({ length: 40 }, (_, i) => `Tài liệu bị mất số ${i + 1} ${i ? '' : 'ten_dai_khong_dau_cach_'.repeat(8)}`),
              covers: ['Học Docker'],
              missing_backup_folder: deep,
            });
        }),
    };
  },
});
const { outside, problems, send, js, sleep, until, check, shot } = app;

const size = (width, height = 800) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const press = (text, root = 'body') =>
  js((t, r) => {
    const b = [...document.querySelectorAll(`${r} button`)].find((x) => x.textContent.trim() === t);
    if (!b) throw new Error(`không có nút ${t}`);
    if (b.disabled) throw new Error(`nút ${t} đang tắt`);
    b.click();
  }, text, root);
/** Khung nằm trọn trong cửa sổ, không gì trong đó tràn ngang. */
const fits = (selector) =>
  js((s) => {
    const box = document.querySelector(s);
    const r = box.getBoundingClientRect();
    const wide = [box, ...box.querySelectorAll('*')].filter((e) => !e.matches('input, select, option') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline');
    return r.left >= 0 && r.right <= innerWidth && wide.length === 0 && document.documentElement.scrollWidth <= innerWidth;
  }, selector);
/** Chân hộp thoại luôn thấy được, dù nội dung dài. */
const footerSeen = () => js(() => document.querySelector('.dlg footer').getBoundingClientRect().bottom <= innerHeight);
const both = async (name, selector) => {
  for (const [w, h] of [[1280, 800], [480, 640]]) {
    await size(w, h);
    await sleep(200);
    check(`${w} px: ${name} nằm gọn`, await fits(selector));
    if (selector === '.dlg') check(`${w} px: ${name} thấy đủ nút`, await footerSeen());
    await shot(`${name.replaceAll(' ', '-')}-${w}`);
  }
  await size(1280);
};

try {
  await size(1280);
  await until('dải vàng', () => document.querySelector('.notice p')?.textContent.startsWith('Đã 9 ngày chưa backup được. Lý do: không thấy thư mục E:\\'));
  check('cột trái có giờ backup gần nhất', await js(() => document.querySelector('.side-backup')?.textContent === 'Backup: 16/12/2026 07:05'));
  await both('dải vàng', '.notice');

  await press('Cài đặt', '.side-foot');
  await until('mục Backup', () => !!document.querySelector('.backup'));
  await js(() => document.querySelector('.backup').scrollIntoView({ block: 'end' }));
  await both('cài đặt', '.dlg');
  await press('Backup ngay', '.backup');
  await js(() => window.__emit('job:progress', { job: 'backup', done: 3, total: 12 }));
  await until('tiến độ', () => document.querySelector('.backup [role=status]')?.textContent === 'Đang backup: 3/12 file');
  await js(() => window.__done());
  await until('kết quả', () => [...document.querySelectorAll('.backup p')].some((p) => p.textContent === 'Lần cuối: 25/12/2026 08:31, thành công'));
  check('backup xong thì mất dải vàng', await js(() => !document.querySelector('.notice')));

  await press('Khôi phục từ backup…', '.backup');
  await until('các bản', () => document.querySelectorAll('.snapshots input').length === 14);
  await press('Chọn thư mục', '.restore');
  await until('cảnh báo OneDrive', () => !!document.querySelector('.restore .warning'));
  await both('chọn bản', '.dlg');
  await press('Vẫn dùng thư mục này', '.restore');
  await until('nút Khôi phục', () => !document.querySelector('.dlg footer .primary').disabled);
  await press('Khôi phục', '.dlg footer');
  await js(() => window.__emit('job:progress', { job: 'restore', done: 30, total: 340 }));
  await until('tiến độ', () => document.querySelector('.dlg [role=status]')?.textContent === 'Đang khôi phục: 30/340 file');
  await js(() => window.__emit('tauri://close-requested', null));
  await until('hỏi khi đóng cửa sổ', () => document.querySelector('.dlg .danger')?.textContent === 'Vẫn đóng app');
  await js(() => (document.documentElement.dataset.theme = 'dark'));
  await both('đang khôi phục tối', '.dlg');
  await js(() => window.__restored());
  await until('kết quả khôi phục', () => document.querySelector('.dlg .lead')?.textContent === 'Đã khôi phục, 40 Tài liệu mất File gốc.');
  await sleep(300); // Thư viện mới đặt lại sáng tối theo Cài đặt của nó
  await js(() => (document.documentElement.dataset.theme = 'dark'));
  await both('kết quả tối', '.dlg');
  await press('Đóng', '.dlg footer');
  check('đóng kết quả thì ở màn hình chính', await js(() => !document.querySelector('.dlg') && document.querySelector('h1').textContent === 'Thư viện'));

  check('CSP không chặn gì của app', (await js(() => window.__blocked)).length === 0, await js(() => window.__blocked));
  check('không xin gì ra mạng', outside.length === 0, outside);
  check('không lỗi JavaScript', problems.length === 0, problems);
} catch (e) {
  check(e.stack, false);
} finally {
  await app.finish();
}
