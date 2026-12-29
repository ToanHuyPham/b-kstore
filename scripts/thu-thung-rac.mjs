/**
 * Kiểm Thùng rác trên Edge chạy ẩn (US-28, US-29, US-30): xóa ở màn hình Đọc, Sắp xếp Mục lục và màn hình Sách, câu báo có
 * Hoàn tác, Mở; dòng vừa xóa mờ dần, dòng trở lại có vệt màu, Ctrl + Z, Windows tắt hiệu ứng thì không có gì chạy; danh sách Bản cũ; hỏi trước khi xóa hẳn; cửa sổ rộng và hẹp, sáng và tối.
 * Chạy: npm run build, rồi node scripts/thu-thung-rac.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

const app = await openApp({
  docs: [{ id: 1, title: 'Cài đặt', kind: 'md' }, { id: 2, title: 'Volume', kind: 'md' }],
  bookdoc: () => ({ body: '<p>Đoạn một.</p><p>Đoạn hai.</p>', type: 'text/html' }),
  shots: process.argv[2],
  // Thùng rác giả nằm trong `st`, như Rust giữ trong database.
  fake: () => {
    const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
    const version = (n) => ({ revision_id: n, trash_id: n, kind: 'md', file_name: `Cai dat ban ${n}.md`, size_bytes: 20480 * n, reason: 'edited', replaced_at: day(-n), expires_at: day(30 - n) });
    const all = [{ id: 1, title: 'Cài đặt' }, { id: 2, title: 'Volume' }];
    const line = (o) => ({ place: '', document_count: 1, partial: false, versions: [], deleted_at: day(0), expires_at: day(30), ...o });
    const trash = (st) =>
      (st.trash ??= [
        line({ trash_ids: [40], kind: 'book', label: 'Giấy tờ nhà', document_count: 12, deleted_at: day(-2), expires_at: day(28) }),
        line({ trash_ids: [41], kind: 'section', label: 'Nâng cao', place: 'Học Docker', document_count: 3, partial: true, deleted_at: day(-3), expires_at: day(27) }),
        line({ trash_ids: [5, 9], kind: 'revision', label: 'Một Tài liệu có tên rất dài để xem dòng này xuống hàng ra sao khi cửa sổ hẹp', place: 'Học Docker › Nội dung', versions: [version(5), version(9)], deleted_at: day(-5), expires_at: day(21) }),
      ]);
    const live = (st) => (st.gone ? [] : all.filter((d) => !(st.out ?? []).includes(d.id)));
    const book = (st) => ({
      id: 1, title: 'Học Docker', description: '', cover_hash: null, cover_color: '#1F4E79', tags: [], document_count: live(st).length, done_count: 0, created_at: '', last_read_at: null, last_document_id: null,
      sections: [{ id: 1, title: 'Nội dung', documents: live(st).map((d) => ({ ...d, status: 'unread', kind: 'md', page_count: null, has_text: true })) }],
    });
    const purged = (st, ids) => {
      const lines = trash(st).filter((l) => l.trash_ids.some((i) => ids.includes(i)));
      const old = lines.flatMap((l) => l.versions).length;
      return { document_count: lines.filter((l) => l.kind !== 'revision').reduce((n, l) => n + l.document_count, 0), old_version_count: old, size_bytes: lines.length * 113e6 };
    };
    return {
      books_list: (st) => (st.gone ? [] : [book(st)]),
      book_get: book,
      documents_delete: (st, a) => {
        const d = all.find((x) => x.id === a.document_ids[0]);
        st.out = [...(st.out ?? []), ...a.document_ids];
        st.trash = [line({ trash_ids: [100 + d.id], kind: 'document', label: d.title, place: 'Học Docker › Nội dung' }), ...trash(st)];
        return 100 + d.id;
      },
      book_delete: (st) => {
        st.trash = [line({ trash_ids: [200], kind: 'book', label: 'Học Docker', document_count: live(st).length }), ...trash(st)];
        st.gone = true;
        return 200;
      },
      trash_list: trash,
      trash_restore: (st, a) => {
        st.trash = trash(st).filter((l) => !l.trash_ids.includes(a.trash_id));
        if (a.trash_id === 200) {
          st.gone = false;
          return { book_id: 1, section_id: null, document_id: null, place: 'Học Docker', lost_bookmarks: 0 };
        }
        st.out = (st.out ?? []).filter((id) => id !== a.trash_id - 100);
        return { book_id: 1, section_id: 1, document_id: a.trash_id > 100 ? a.trash_id - 100 : 1, place: 'Học Docker › Nội dung', lost_bookmarks: 0 };
      },
      trash_purge_preview: (st, a) => purged(st, a.trash_ids),
      trash_purge: (st, a) => {
        const gone = purged(st, a.trash_ids);
        st.trash = trash(st).filter((l) => !l.trash_ids.some((i) => a.trash_ids.includes(i)));
        return gone;
      },
    };
  },
});
const { outside, problems, send, js, sleep, until, check, shot, key } = app;

const size = (width, height = 800) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const press = (text, root = 'body') =>
  js((t, r) => {
    const b = [...document.querySelectorAll(`${r} button`)].find((x) => (x.getAttribute('aria-label') ?? x.textContent).trim().startsWith(t));
    if (!b) throw new Error(`không có nút ${t}`);
    b.click();
  }, text, root);
const toast = (text) => until(`câu báo "${text}"`, (t) => document.querySelector('.toast span')?.textContent === t, text);
const lines = () => js(() => [...document.querySelectorAll('.trash > li:not(.leaving) b')].map((b) => b.textContent));

try {
  await size(1280);
  await until('Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await until('bài đọc', () => document.querySelector('iframe')?.contentDocument?.querySelectorAll('p').length === 2);
  await sleep(300);
  await shot('nut-xoa');
  // Cửa sổ hẹp: Xóa nằm trong nút ⋯, danh sách không bị che.
  await size(900);
  await until('nút ⋯', () => !!document.querySelector('.top .more button'));
  await js(() => document.querySelector('.top .more button').click());
  const menu = await js(() => [...document.querySelectorAll('.top .menu button')].map((b) => {
    const r = b.getBoundingClientRect();
    return `${b.textContent} ${document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === b}`;
  }));
  check('cửa sổ 900 px: nút ⋯ có Bản cũ, Thay file, Lưu file gốc, Xóa, bấm được', menu.join() === 'Bản cũ true,Thay file… true,Lưu file gốc… true,Xóa true', menu);
  await shot('rong-900-doc');
  await js(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
  await size(1280);
  await until('cột phải', () => !!document.querySelector('.info .write-acts'));
  await js(() => document.querySelector('.info .more button').click());
  await press('Xóa', '.info .menu');
  await toast('Đã chuyển vào Thùng rác.');
  check('xóa ở màn hình Đọc thì về Sách, Mục lục còn một', (await js(() => document.querySelectorAll('.doc-row:not(.leaving)').length)) === 1);
  await shot('vua-xoa');
  await press('Hoàn tác', '.toast');
  await toast('Đã khôi phục vào Học Docker › Nội dung.');
  await press('Mở', '.toast');
  await until('mở lại bài vừa khôi phục', () => document.querySelector('iframe')?.contentDocument?.querySelectorAll('p').length === 2);
  check('Hoàn tác rồi Mở thì đọc được ngay', await js(() => !document.querySelector('.toast')));

  await js(() => [...document.querySelectorAll('.crumb button')].at(-1).click());
  await until('màn hình Sách', () => !!document.querySelector('.book-head .more button'));

  // Hiệu ứng khi xóa và khi hoàn tác ở Sắp xếp Mục lục.
  await js(() => document.querySelector('.book-head .more button').click());
  await press('Sắp xếp Mục lục', '.menu');
  await until('Sắp xếp Mục lục', () => document.querySelectorAll('.arr-docs > li').length === 2);
  await sleep(300);
  /** Làm một việc rồi ghi lại từng khung hình trong nửa giây: mấy dòng, có bóng không, dòng thứ `n` lệch bao nhiêu, có vệt màu không. */
  const film = (does) =>
    js(async (d) => {
      if (d === 'xóa') document.querySelector('.arr-docs [aria-label="Xóa Cài đặt"]').click();
      else dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true }));
      const seen = { ghost: false, slid: false, flash: false };
      for (const end = performance.now() + 500; performance.now() < end; await new Promise(requestAnimationFrame)) {
        const rows = [...document.querySelectorAll('.arr-docs > li:not(.leaving)')];
        const ghost = document.querySelector('.leaving');
        seen.ghost ||= !!ghost && Number(getComputedStyle(ghost).opacity) < 1 && ghost.inert;
        seen.slid ||= rows.some((r) => !['none', '0px'].includes(getComputedStyle(r).translate));
        seen.flash ||= rows.some((r) => getComputedStyle(r).backgroundColor !== 'rgba(0, 0, 0, 0)');
      }
      return { ...seen, left: document.querySelectorAll('.leaving').length, rows: document.querySelectorAll('.arr-docs > li').length };
    }, does);
  const gone = await film('xóa');
  check('xóa: dòng đó mờ dần, dòng dưới trượt lên, không sót bóng', gone.ghost && gone.slid && !gone.flash && gone.left === 0 && gone.rows === 1, gone);
  await toast('Đã chuyển vào Thùng rác.');
  const bar = await js(() => new DOMMatrix(getComputedStyle(document.querySelector('.toast-time')).transform).a);
  check('câu báo có vạch thời gian đang cạn dần', bar > 0.85 && bar < 1, bar);
  await shot('vua-xoa-trong-sap-xep');
  const back = await film('hoàn tác');
  check('Ctrl + Z: dòng trở lại đúng chỗ, có vệt màu', back.flash && back.slid && !back.ghost && back.rows === 2 && (await js(() => document.querySelector('.arr-docs > li input.inline').value)) === 'Cài đặt', back);
  await shot('vua-hoan-tac');
  await toast('Đã khôi phục vào Học Docker › Nội dung.');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await sleep(1500);
  const still = [await film('xóa'), await film('hoàn tác')];
  check('Windows tắt hiệu ứng: xóa và hoàn tác vẫn được, không có gì chuyển động', still.every((s) => !s.ghost && !s.slid && !s.flash) && still.map((s) => s.rows).join() === '1,2', still);
  await send('Emulation.setEmulatedMedia', { features: [] });
  await press('Xong');
  await until('màn hình Sách', () => !!document.querySelector('.book-head .more button'));

  await js(() => document.querySelector('.book-head .more button').click());
  await press('Xóa Sách', '.menu');
  await until('hộp hỏi', () => !!document.querySelector('.dlg'));
  check('hỏi trước khi xóa Sách', (await js(() => document.querySelector('.dlg h2').textContent)) === 'Xóa Sách Học Docker và 2 Tài liệu?');
  await shot('hoi-xoa-sach');
  await press('Xóa', '.dlg footer');
  await toast('Đã chuyển vào Thùng rác.');

  await press('Thùng rác', '.side');
  check('sang màn hình khác thì vẫn còn nút Hoàn tác', await js(() => [...document.querySelectorAll('.toast button')].some((b) => b.textContent === 'Hoàn tác')));
  await until('Thùng rác', () => document.querySelectorAll('.trash > li').length === 4);
  check('mỗi lượt xóa một dòng', (await lines())[0] === 'Sách Học Docker, 2 Tài liệu', await lines());
  await press('Xem các bản', '.trash');
  await until('các Bản cũ', () => document.querySelectorAll('.trash ul li').length === 2);
  await shot('thung-rac');
  for (const width of [900, 480]) {
    await size(width);
    await sleep(150);
    const wide = await js(() => ['.center .scroll', '.trash', '.trash-line'].flatMap((s) => [...document.querySelectorAll(s)].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${s} ${e.scrollWidth}/${e.clientWidth}`)));
    check(`rộng ${width} px không tràn ngang`, wide.length === 0, wide);
    await shot(`rong-${width}`);
  }
  await size(1280);
  await press('Dọn sạch Thùng rác');
  await until('hộp hỏi', () => !!document.querySelector('.dlg'));
  check('Dọn sạch hỏi lại, ghi số Tài liệu và dung lượng', (await js(() => document.querySelector('.dlg h2').textContent)) === 'Xóa hẳn 17 Tài liệu và 2 Bản cũ, 431,1 MB?', await js(() => document.querySelector('.dlg h2').textContent));
  await js(() => (document.documentElement.dataset.theme = 'dark'));
  await shot('hoi-xoa-han-toi');
  await js(() => delete document.documentElement.dataset.theme);
  await key('Escape', 27);
  check('Esc thì chưa xóa gì', (await app.calls('trash_purge')).length === 0 && (await lines()).length === 4);
  await press('Khôi phục Sách Học Docker', '.trash');
  await toast('Đã khôi phục Sách Học Docker.');
  await press('Dọn sạch Thùng rác');
  await until('hộp hỏi', () => !!document.querySelector('.dlg'));
  await press('Xóa hẳn', '.dlg footer');
  await until('Thùng rác trống', () => document.querySelector('.lead').textContent.startsWith('Thùng rác đang trống'));
  check('Dọn sạch xong thì trống', (await lines()).length === 0);
  await shot('trong');

  const blocked = await js(() => window.__blocked);
  check('không có lỗi, không gọi ra ngoài, CSP không chặn gì', !problems.length && !outside.length && !blocked.length, { problems, outside, blocked });
} catch (e) {
  await shot('loi');
  check(e.message, false);
}
await app.finish();
