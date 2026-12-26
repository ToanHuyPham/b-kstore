/**
 * Kiểm Sơ đồ trên Edge chạy ẩn (US-52): khối, nhánh ý, dây, kéo, lùi, phóng to, file .svg gửi đi, sửa lại, Sơ đồ trong Bài viết, cửa sổ hẹp.
 * Chạy: npm run build, rồi node scripts/thu-so-do.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

/** File .svg app gửi xuống gần nhất, server giả trả lại khi xem ảnh. */
let file = '';
const app = await openApp({
  docs: [{ id: 1, title: 'Bài', kind: 'md', body: 'Trước\n' }],
  bookdoc: (url) =>
    /^\/(original|draft)\//.test(url.pathname) ? { type: 'image/svg+xml', body: file } : { type: 'text/html; charset=utf-8', body: '<p data-sourcepos="0-5">Trước</p>' },
  shots: process.argv[2],
});
const { served, outside, problems, send, js, sleep, until, check, shot, key, mouse, calls } = app;

const SHIFT = 8;
const CTRL = 2;
const type = (text) => send('Input.insertText', { text });
const press = async (label) => {
  await until(`nút ${label}`, (l) => [...document.querySelectorAll('button')].some((b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === l), label);
  await js((l) => [...document.querySelectorAll('button')].findLast((b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === l).click(), label);
  await sleep(60);
};
/** Tên và khung của từng khối trên màn hình. */
const blocks = () =>
  js(() => [...document.querySelectorAll('.dg-paper [data-node]')].map((g) => {
    const r = g.querySelector('rect').getBoundingClientRect();
    return { id: +g.dataset.node, text: g.querySelector('text').textContent, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  }));
const block = async (text) => (await blocks()).find((b) => b.text === text);
const wires = () => js(() => new Set([...document.querySelectorAll('.dg-paper [data-wire]')].map((g) => g.dataset.wire)).size);
const overlap = (all) => all.some((a, i) => all.slice(i + 1).some((b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 1));
const drag = async (from, to) => {
  await mouse('mouseMoved', { x: from.x, y: from.y });
  await mouse('mousePressed', { x: from.x, y: from.y }, { button: 'left', clickCount: 1 });
  for (const t of [0.3, 0.7, 1]) await mouse('mouseMoved', { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }, { button: 'left', buttons: 1 });
  await mouse('mouseReleased', { x: to.x, y: to.y }, { button: 'left', clickCount: 1 });
  await sleep(80);
};
const panel = () => js(() => document.querySelector('.dg-panel input, .dg-panel textarea')?.value ?? null);
const parsed = (svg) => js((s) => {
  const x = new DOMParser().parseFromString(s, 'image/svg+xml');
  return { ok: !x.querySelector('parsererror'), data: JSON.parse(x.querySelector('metadata').textContent), live: x.querySelectorAll('[data-node], [data-wire]').length, picked: s.includes('stroke="#9a3412"') };
}, svg);

try {
  await until('Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  check('chưa vẽ thì chưa nạp khung vẽ', !served.some((p) => /Diagram/.test(p)), served);
  await press('Sơ đồ mới trong Mục Cơ bản');
  await until('khung vẽ', () => !!document.querySelector('.dg-paper'));
  check('gửi đúng loại', (await calls('note_create'))[0].diagram === true);

  // Sơ đồ tư duy, chỉ bằng bàn phím sau khi thêm ô đầu.
  await press('Thêm Ô ý');
  check('thêm khối thì gõ đè được tên ngay', await js(() => document.activeElement?.closest('.dg-panel') !== null && getSelection().toString() === 'Ý mới'));
  await type('Mạng nhà');
  await key('Tab', 9);
  await type('Thiết bị');
  await key('Enter', 13);
  await key('Tab', 9);
  await type('Camera <cổng>');
  await js((x) => document.querySelector('.dg-paper').focus(), 0);
  const root = await block('Mạng nhà');
  await mouse('mousePressed', { x: root.x, y: root.y }, { button: 'left', clickCount: 1 });
  await mouse('mouseReleased', { x: root.x, y: root.y }, { button: 'left', clickCount: 1 });
  await sleep(60);
  await key('Tab', 9);
  await type('Dịch vụ');
  await js(() => document.querySelector('.dg-paper').focus());
  await mouse('mousePressed', { x: root.x, y: root.y }, { button: 'left', clickCount: 1 });
  await mouse('mouseReleased', { x: root.x, y: root.y }, { button: 'left', clickCount: 1 });
  await sleep(60);
  await key('Tab', 9, SHIFT);
  await type('Chi phí');
  let all = await blocks();
  check('đủ năm ô, bốn dây, không ô nào chồng nhau', all.length === 5 && (await wires()) === 4 && !overlap(all), all);
  check('nhánh trái nằm bên trái, nhánh phải nằm bên phải', (await block('Chi phí')).x < root.x && (await block('Dịch vụ')).x > root.x);
  check('tên có dấu < hiện đúng chữ', !!(await block('Camera <cổng>')));

  // Kéo nhánh sang trái thì đổi bên.
  await drag(await block('Dịch vụ'), { x: root.x - 260, y: root.y - 120 });
  all = await blocks();
  check('kéo nhánh sang trái thì nhánh đổi bên, tự xếp lại', (await block('Dịch vụ')).x < root.x && !overlap(all), all);
  await key('z', 90, CTRL);
  check('Ctrl Z lùi một lần là hết lần kéo', (await block('Dịch vụ')).x > root.x);

  // Thiết bị và dây.
  await press('Vừa khung');
  await press('Thêm Router');
  await type('Router tổng');
  let r = await block('Router tổng');
  await key('Escape', 27);
  const paper = await js(() => { const b = document.querySelector('.dg-paper').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
  await drag(r, { x: paper.x + 130, y: paper.y + 60 });
  await press('Thêm Server');
  await type('NAS');
  await key('Escape', 27);
  await drag(await block('NAS'), { x: paper.x + 130, y: paper.y + paper.h - 90 });
  await press('Nối dây');
  await drag(await block('Router tổng'), await block('NAS'));
  check('nối được dây, dây đang chọn', (await wires()) === 5 && (await js(() => !!document.querySelector('[aria-label="Dây đang chọn"]'))));
  await js(() => document.querySelector('.dg-panel input').focus());
  await type('VLAN 10');
  await js(() => document.querySelectorAll('.dg-panel input[type=checkbox]')[1].click());
  await press('Chọn');
  r = await block('Router tổng');
  await mouse('mousePressed', { x: r.x, y: r.y }, { button: 'left', clickCount: 1 });
  await mouse('mouseReleased', { x: r.x, y: r.y }, { button: 'left', clickCount: 1 });
  await until('ô khối', () => !!document.querySelector('[aria-label="Khối đang chọn"]'));
  await js(() => document.querySelectorAll('.dg-panel input')[1].focus());
  await type('10.0.0.1');
  await shot('so-do');
  await js(() => document.querySelector('.dg-paper').focus());
  await key('Delete', 46);
  check('xóa khối thì mất cả dây', (await wires()) === 4 && !(await block('Router tổng')));
  await key('z', 90, CTRL);
  check('Lùi lại thì khối và dây về đủ', (await wires()) === 5 && !!(await block('Router tổng')));

  // Phóng to, kéo trang.
  const zoom = () => js(() => document.querySelector('.dg-zoom').textContent.trim());
  await press('Về 100%').catch(() => js(() => document.querySelector('.dg-zoom').click()));
  await sleep(60);
  const before = await block('NAS');
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: before.x, y: before.y, deltaX: 0, deltaY: -300, modifiers: CTRL });
  await sleep(150);
  const after = await block('NAS');
  check('Ctrl + lăn chuột phóng to quanh con trỏ', after.w > before.w * 1.3 && Math.abs(after.x - before.x) < 2 && Math.abs(after.y - before.y) < 2, [before, after, await zoom()]);
  await key('0', 48, CTRL);

  // Tự lưu, Xong.
  await js(() => document.querySelector('.dg-title').focus());
  await type('Mạng');
  await until('tự lưu', () => JSON.parse(sessionStorage.st).calls.some((c) => c[0] === 'edit_save_draft' && c[1].title === 'Mạng') && /^Đã lưu lúc/.test(document.querySelector('.saved').textContent));
  const draft = (await calls('edit_save_draft')).at(-1);
  check('bản nháp có cả hình', draft.body?.startsWith('<svg'));
  file = draft.body;
  await press('Xong');
  await until('Xong', () => JSON.parse(sessionStorage.st).calls.some((c) => c[0] === 'edit_finish'));
  const done = (await calls('edit_finish')).at(-1);
  const info = await parsed(done.body);
  check('file .svg đúng cú pháp, đủ dữ liệu, không lẫn khung đang chọn', info.ok && info.live === 0 && !info.picked && info.data.nodes.length === 7 && info.data.edges.length === 5, info);
  check('dữ liệu có nhãn dây và dòng phụ', info.data.edges.at(-1).label === 'VLAN 10' && info.data.edges.at(-1).arrow && info.data.nodes.some((n) => n.note === '10.0.0.1'), info.data);
  check('không gửi Chỗ đang đọc', done.char_offset === null);
  await until('xem Sơ đồ', () => document.querySelector('.image-pane img')?.naturalWidth > 300);
  await sleep(100);
  await shot('so-do-doc');

  // Trong Bài viết.
  await js(() => document.querySelector('.crumb button').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  await press('Sửa');
  await until('khung soạn', () => !!document.querySelector('.ProseMirror'));
  check('thanh công cụ vẫn một hàng', await js(() => document.querySelector('.w-tools').offsetHeight < 60));
  await js(() => {
    const { invoke } = window.__TAURI_INTERNALS__;
    window.__TAURI_INTERNALS__.invoke = async (c, a, o) => {
      if (c === 'edit_add_image') {
        window.__svg = new TextDecoder().decode(a);
        await new Promise((ok) => (window.__sent = ok));
      }
      return invoke(c, a, o);
    };
  });
  await press('Sơ đồ');
  await until('hộp vẽ', () => !!document.querySelector('.diagram-dlg .dg-paper'));
  await press('Thêm Ô ý');
  await type('Trong bài');
  await key('Escape', 27);
  await shot('so-do-trong-bai');
  await key('Escape', 27);
  check('Esc bỏ chọn trước, chưa đóng hộp', await js(() => !!document.querySelector('.diagram-dlg') && !document.querySelector('.dlg footer [role=alert]')));
  await key('Escape', 27);
  check('Esc lần nữa thì hỏi trước khi bỏ', await js(() => !!document.querySelector('.dlg footer [role=alert]')));
  await press('Vẽ tiếp');
  await press('Chèn vào bài');
  file = await until('gửi hình', () => window.__svg);
  await js(() => window.__sent());
  await until('Sơ đồ trong bài', () => document.querySelector('.pad-img img')?.alt === 'Sơ đồ' && document.querySelector('.pad-img img').naturalWidth > 0);
  await js(() => document.querySelector('.pad-img img').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  await until('mở lại', () => document.querySelector('.diagram-dlg [data-node] text')?.textContent === 'Trong bài');
  check('chèn vào bài, bấm đúp thì sửa tiếp được', true);
  await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 600, deviceScaleFactor: 1, mobile: false });
  await sleep(200);
  await press('Vừa khung');
  check('cửa sổ 900 × 600: không tràn, còn chỗ vẽ', await js(() => {
    const r = document.querySelector('.dlg').getBoundingClientRect();
    const p = document.querySelector('.dg-paper').getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && p.width > 500 && p.height > 250 && [...document.querySelectorAll('.dlg button')].every((b) => b.getBoundingClientRect().right <= r.right);
  }));
  await shot('so-do-hep');
  await press('Hủy');
  check('mở ra rồi Hủy thì đóng luôn', await js(() => !document.querySelector('.dlg')));

  check('không xin gì ngoài app', outside.length === 0, outside);
  check('CSP không chặn gì, không có lỗi script', (await js(() => window.__blocked.length)) === 0 && problems.length === 0, [await js(() => window.__blocked), problems]);
} catch (e) {
  check(e.stack, false);
  await shot('so-do-loi');
} finally {
  await app.finish();
}
