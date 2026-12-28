/**
 * Kiểm vẽ tiếp Hình vẽ tay đã có trong Bài viết trên Edge chạy ẩn (US-51): vẽ, tẩy, Hoàn tác, lỗi, rời giữa chừng, cửa sổ hẹp.
 * Vẽ mới thì vẽ thẳng lên bài, xem thu-ve-khi-viet.mjs.
 * Chạy: npm run build, rồi node scripts/thu-ve-tay.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

const OTHER = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80"><rect width="300" height="80" fill="#1f5c4a"/></svg>';
/** Một Hình vẽ tay có sẵn trong bài, đúng dạng `src/edit/sketch.ts` ghi ra. */
const DRAWN = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="120" viewBox="0 0 10000 1500" data-bookstore="ve-tay">
<rect width="10000" height="1500" fill="#fff"/>
<path data-pen="black" data-points="1000 500 2000 700" d="M1000 500L2000 700" fill="none" stroke="#1f1b16" stroke-width="28" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
/** File .svg app gửi xuống, theo thứ tự như `images/N.svg` của command giả. */
const saved = [];
const app = await openApp({
  docs: [{ id: 1, title: 'Bài', kind: 'md', body: 'Trước\n\n![khác](co-san.svg)\n\n![Hình vẽ tay](ve.svg)\n\nSau\n' }],
  bookdoc: (url) => {
    const n = /images%2F(\d+)\.svg$/.exec(url.pathname)?.[1];
    if (url.pathname.startsWith('/draft/')) return { type: 'image/svg+xml', body: n ? saved[n - 1] : url.pathname.endsWith('ve.svg') ? DRAWN : OTHER };
    return { type: 'text/html; charset=utf-8', body: '<p data-sourcepos="0-5">Trước</p>' };
  },
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, key, mouse, calls } = app;

const press = (label) => js((l) => [...document.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === l).at(-1).click(), label);
const isOpen = () => js(() => !!document.querySelector('.sketch'));
const count = () => js(() => document.querySelectorAll('.sketch path').length);
const images = () => js(() => [...document.querySelectorAll('.ProseMirror .pad-img img')].map((i) => ({ src: decodeURIComponent(i.src).split('/').slice(4).join('/'), alt: i.alt, w: i.naturalWidth, h: i.naturalHeight })));
/** Kéo qua các điểm, tính theo phần của bề ngang khung vẽ. */
const draw = async (points) => {
  const b = await js(() => { const r = document.querySelector('.sketch').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; });
  const at = ([x, y]) => ({ x: b.x + x * b.w, y: b.y + y * b.w });
  await mouse('mouseMoved', at(points[0]));
  await mouse('mousePressed', at(points[0]), { button: 'left', clickCount: 1 });
  for (const p of points.slice(1)) await mouse('mouseMoved', at(p), { button: 'left', buttons: 1 });
  await mouse('mouseReleased', at(points.at(-1)), { button: 'left', clickCount: 1 });
  await sleep(60);
};
const openSketch = async () => {
  await dblclick(1);
  await until('khung vẽ', () => !!document.querySelector('.sketch'));
};
const dblclick = (n) => js((i) => document.querySelectorAll('.ProseMirror .pad-img img')[i].dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), n);
const circle = Array.from({ length: 41 }, (_, i) => [0.3 + 0.12 * Math.cos((i / 40) * 6.4), 0.16 + 0.1 * Math.sin((i / 40) * 6.4)]);

try {
  await until('Sách', () => !!document.querySelector('.book-card'));
  // Giữ lại file .svg app gửi xuống, để server giả trả lại khi mở ảnh.
  await js(() => {
    window.__svg = [];
    const { invoke } = window.__TAURI_INTERNALS__;
    window.__TAURI_INTERNALS__.invoke = async (command, args, options) => {
      if (command === 'edit_add_image' && window.__fail) throw { code: 'DISK_LOW', message: 'Ổ đĩa sắp đầy.', details: null };
      if (command === 'edit_add_image') {
        window.__svg.push(new TextDecoder().decode(args));
        await new Promise((r) => (window.__sent = r));
      }
      return invoke(command, args, options);
    };
    document.querySelector('.book-card').click();
  });
  /** Chờ app gửi hình thứ `n`, cất vào server giả, rồi mới cho command trả lời. */
  const take = async (n) => {
    saved[n - 1] = await until(`hình ${n}`, (i) => window.__svg[i - 1], n);
    await js(() => window.__sent());
    await until('chèn xong', (i) => [...document.querySelectorAll('.pad-img img')].some((x) => decodeURIComponent(x.src).endsWith(`images/${i}.svg`) && x.naturalWidth), n);
    return saved[n - 1];
  };
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  await press('Sửa');
  await until('khung soạn', () => [...document.querySelectorAll('.ProseMirror .pad-img img')].filter((i) => i.naturalWidth).length === 2);

  check('thanh công cụ nằm một hàng', await js(() => document.querySelector('.w-tools').offsetHeight < 60));
  await openSketch();
  check('mở ra có nét cũ', (await count()) === 1);
  await press('Tẩy');
  await draw([[0.15, 0.02], [0.15, 0.12]]);
  check('tẩy hết thì chưa Xong được', (await count()) === 0 && await js(() => [...document.querySelectorAll('.dlg button')].find((b) => b.textContent === 'Xong').disabled));
  await press('Bút đen');
  await draw(circle);
  await press('Bút đỏ');
  await draw([[0.45, 0.16], [0.7, 0.16], [0.66, 0.13]]);
  await press('Bút dạ vàng');
  await draw([[0.2, 0.3], [0.5, 0.3]]);
  await draw([[0.8, 0.1]]);
  check('vẽ được bốn nét', (await count()) === 4, await count());
  await shot('ve-tay');
  await key('z', 90, 2);
  check('Ctrl Z bỏ nét cuối, bài không đổi', (await count()) === 3 && (await images()).length === 2);
  await press('Tẩy');
  await draw([[0.35, 0.25], [0.35, 0.4]]);
  check('tẩy cả nét', (await count()) === 1 || (await count()) === 2, await count());
  await press('Hoàn tác');
  check('Hoàn tác lấy lại nét vừa tẩy', (await count()) === 3, await count());
  await key('Escape', 27);
  check('Esc thì hỏi lại, chưa bỏ', (await isOpen()) && await js(() => document.querySelector('.dlg footer').textContent.includes('Bỏ những gì vừa vẽ?')));
  await press('Vẽ tiếp');

  await js(() => (window.__fail = true));
  await press('Xong');
  await until('câu lỗi', () => document.querySelector('.dlg [role=alert]')?.textContent.includes('Ổ đĩa sắp đầy'));
  check('lỗi thì hộp vẽ ở lại, còn đủ nét', (await count()) === 3);
  await js(() => (window.__fail = false));
  await press('Xong');
  const first = await take(1);
  const put = (await images()).find((i) => i.src.includes('images/1.svg'));
  check('thay hình tại chỗ, cắt bớt phần trống ở dưới', !(await isOpen()) && put?.alt === 'Hình vẽ tay' && put.w === 800 && put.h > 220 && put.h < 320, put);
  await shot('ve-tay-trong-bai');

  const other = (await images()).findIndex((i) => i.src.includes('co-san'));
  await dblclick(other);
  await sleep(300);
  check('ảnh khác thì bấm đúp không mở khung vẽ', !(await isOpen()));
  await dblclick(1 - other);
  await until('mở lại hình', () => !!document.querySelector('.sketch'));
  check('mở lại đủ nét cũ', (await count()) === 3, await count());
  await draw([[0.1, 0.5], [0.9, 0.5]]);
  await press('Xong');
  const second = await take(2);
  check('vẽ tiếp thì giữ nét cũ, thêm nét mới', second.split('<path').length === 5 && first.split('<path').length === 4);
  check('thay hình tại chỗ, giữ lời mô tả', (await images()).length === 2 && (await images()).some((i) => i.src.includes('images/2.svg') && i.alt === 'Hình vẽ tay'), await images());
  await press('Lùi lại');
  check('Lùi lại trong bài thì về hình trước', (await images()).some((i) => i.src.includes('images/1.svg')), await images());

  await openSketch();
  await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 600, deviceScaleFactor: 1, mobile: false });
  await sleep(200);
  check('cửa sổ 900 × 600: thấy cả khung vẽ, không phải cuộn', await js(() => { const b = document.querySelector('.dlg-body'); if (b.scrollWidth > b.clientWidth || b.scrollHeight > b.clientHeight) return false; const r = document.querySelector('.dlg').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && [...document.querySelectorAll('.dlg button, .sketch')].every((b) => b.getBoundingClientRect().right <= r.right); }));
  await shot('ve-tay-hep');
  await draw([[0.2, 0.1], [0.6, 0.2]]);
  // Đang vẽ dở mà sang chỗ khác: coi như Xong cả hình lẫn bài.
  await js(() => document.querySelector('.crumb button, .side .bk').click());
  await take(3).catch(() => {});
  await until('Xong', () => JSON.parse(sessionStorage.st).calls.some((c) => c[0] === 'edit_finish'));
  const done = (await calls('edit_finish')).at(-1);
  check('rời giữa chừng thì hình đang vẽ vẫn vào bài', saved.length === 3 && done.body.includes('![Hình vẽ tay](images/3.svg)') && done.body.includes('![khác](co-san.svg)'), done.body);
  check('không xin gì ngoài app', outside.length === 0, outside);
  check('CSP không chặn gì, không có lỗi script', (await js(() => window.__blocked.length)) === 0 && problems.length === 0, problems);
} catch (e) {
  check(e.stack, false);
  await shot('ve-tay-loi');
} finally {
  await app.finish();
}
