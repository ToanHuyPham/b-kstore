/**
 * Kiểm Ảnh dán trên Edge chạy ẩn (US-54): kéo file ảnh vào chỗ trống, Ctrl + V, nút Dán ảnh, rồi dời, đổi cỡ, xóa, hoàn tác, vẽ đè, ở bài
 * đang đọc, bài đang viết và PDF.
 * Chạy: npm run build, rồi node scripts/thu-dan-anh.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';
import { samplePdf } from './mau-pdf.mjs';

const LONG = 'Docker đóng gói app cùng mọi thứ nó cần, nên chạy ở máy nào cũng giống nhau. Câu này đủ dài để xuống dòng khác khi cột chữ hẹp lại.';
const BLOCKS = ['# Mạng máy tính', '- Internet', '- Giao thức', '- Địa chỉ IP', LONG, 'Đoạn ngắn.', 'Modem.', ...Array.from({ length: 10 }, (_, i) => `Đoạn ${i} ${LONG}`)];
const BODY = `${BLOCKS.join('\n\n').replace(/(- .*)\n\n(?=- )/g, '$1\n')}\n`;
const at = (text) => BODY.indexOf(text);
const pos = (b) => `data-sourcepos="${at(b)}-${at(b) + b.length}"`;
const VIEW = BLOCKS.map((b) => (b.startsWith('# ') ? `<h1 ${pos(b)}>${b.slice(2)}</h1>` : b.startsWith('- ') ? `<ul><li ${pos(b)}>${b.slice(2)}</li></ul>` : `<p ${pos(b)}>${b}</p>`)).join('\n').replaceAll('</ul>\n<ul>', '\n');
/** Ảnh cỡ 400 × 200, màu theo số thứ tự. */
const picture = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="${['#8cf', '#fc8', '#9d9', '#f9c'][n % 4]}"/><circle cx="200" cy="100" r="80" fill="#fff"/></svg>`;
const pdf = samplePdf();
const app = await openApp({
  docs: [
    { id: 1, title: 'Ghi chú', kind: 'md', body: BODY },
    { id: 3, title: 'Handbook', kind: 'pdf', page_count: 12 },
  ],
  bookdoc: (url, req) => {
    if (url.pathname.startsWith('/picture/')) return { type: 'image/svg+xml', body: picture(Number(url.pathname.slice(9))) };
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (!m) return { type: 'text/html; charset=utf-8', body: VIEW };
    const begin = Number(m[1]);
    const end = Math.min(m[2] ? Number(m[2]) + 1 : Infinity, pdf.length);
    const headers = { 'Content-Range': `bytes ${begin}-${end - 1}/${pdf.length}`, 'Accept-Ranges': 'bytes', 'Access-Control-Expose-Headers': 'Content-Range' };
    return { status: 206, type: 'application/pdf', headers, body: pdf.subarray(begin, end) };
  },
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, key, mouse, calls } = app;

const press = (label) => js((l) => [...document.querySelectorAll('.top button, .info button, .ink-bar button, .w-tools button, .w-pen button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === l).click(), label);
const size = async (width, height = 1000) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(350);
};
const drag = async (points) => {
  const p = ([x, y]) => ({ x, y });
  await mouse('mouseMoved', p(points[0]));
  await mouse('mousePressed', p(points[0]), { button: 'left', clickCount: 1 });
  for (const q of points.slice(1)) await mouse('mouseMoved', p(q), { button: 'left', buttons: 1 });
  await mouse('mouseReleased', p(points.at(-1)), { button: 'left', clickCount: 1 });
  await sleep(80);
};
const boxes = (selector) => js((s) => [...document.querySelectorAll(s)].map((p) => { const r = p.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }), selector);
const images = () => boxes('.ink image');
const inks = () => boxes('.ink path');
const frame = async () => (await boxes('.picture-frame'))[0] ?? null;
const rect = async (s) => (await boxes(s))[0];
const near = (a, b, px = 2) => Math.abs(a - b) <= px;
const same = (a, b, px = 2) => !!a && !!b && ['x', 'y', 'w', 'h'].every((k) => near(a[k], b[k], px));
const drop = async (x, y, count) => {
  await js((px, py) => window.__emit('tauri://drag-drop', { paths: ['C:\\hinh.png'], position: { x: px, y: py } }), x, y);
  await until('ảnh vừa thả', (n) => document.querySelectorAll('.ink image').length === n, count);
  await sleep(120);
};
const paste = (count, frameToo = false) =>
  js((inner) => {
    const target = inner ? document.querySelector('iframe').contentDocument.body : document.body;
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([1, 2, 3])], 'chup.png', { type: 'image/png' }));
    target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, frameToo).then(() => until('ảnh vừa dán', (n) => document.querySelectorAll('.ink image').length === n, count)).then(() => sleep(120));
/** Khung của chữ `text`, theo cửa sổ. */
const words = (text) =>
  js((t) => {
    const f = document.querySelector('iframe');
    const root = f ? f.contentDocument.body : document.querySelector('.ProseMirror');
    const o = f ? f.getBoundingClientRect() : { left: 0, top: 0 };
    const walk = root.ownerDocument.createTreeWalker(root, 4);
    while (walk.nextNode()) {
      const i = walk.currentNode.data.indexOf(t);
      if (i < 0) continue;
      const range = root.ownerDocument.createRange();
      range.setStart(walk.currentNode, i);
      range.setEnd(walk.currentNode, i + t.length);
      const r = range.getBoundingClientRect();
      return { x: r.left + o.left, y: r.top + o.top, r: r.right + o.left, b: r.bottom + o.top };
    }
  }, text);
const font = async (label) => {
  await press('Cỡ chữ, sáng tối');
  await until('hộp cỡ chữ', () => !!document.querySelector('[role=dialog]'));
  await js((l) => [...document.querySelectorAll('[role=dialog] button, [role=dialog] [role=radio], [role=dialog] label')].find((b) => b.textContent.trim() === l || b.getAttribute('aria-label') === l).click(), label);
  await sleep(120);
  await key('Escape', 27);
  await until('đóng hộp', () => !document.querySelector('[role=dialog]'));
  await sleep(200);
};
const open = async (n) => {
  await until('cột trái', () => !!document.querySelector('.side .bk'));
  await js(() => document.querySelector('.side .bk').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js((i) => document.querySelectorAll('.doc-row')[i].click(), n);
  await until('nội dung', () => document.querySelector('iframe')?.style.visibility === 'visible' || !!document.querySelector('.pdf-page .textLayer span'));
  await sleep(250);
};

try {
  // ---------- Đọc ----------
  await size(1500);
  await open(0);
  const paper = await rect('.paper');
  const word = await words('Giao thức');
  const [bx, by] = [paper.r - 220, word.y + 10];
  await drop(bx, by, 1);
  let [img] = await images();
  check('thả ảnh vào chỗ trống bên phải danh sách: giữa ảnh ở đúng chỗ thả, đúng tỉ lệ', near(img.cx, bx) && near(img.cy, by) && near(img.w, img.h * 2) && img.w <= 262, [img, bx, by]);
  check('ảnh vừa thả được chọn sẵn, khung khớp ảnh', same(await frame(), img), [await frame(), img]);
  check('chữ không bị đẩy', same({ ...(await words('Giao thức')), w: 0, h: 0 }, { ...word, w: 0, h: 0 }, 0));
  const first = (await calls('stroke_add')).at(-1);
  check('ghi chỗ ảnh theo đầu đoạn văn ở cạnh', first.picture.length === 64 && first.points.length === 4 && /^(Internet|Giaothức|ĐịachỉIP)/.test(first.anchor.quote.replace(/\s/g, '')), first);
  check('gửi đường dẫn cho Rust tự đọc', (await calls('picture_add'))[0].path === 'C:\\hinh.png');
  await shot('dan-doc');

  await drag([[img.cx, img.cy], [img.cx - 60, img.cy + 30], [img.cx - 100, img.cy + 60]]);
  let [moved] = await images();
  check('kéo ảnh đi chỗ khác', same(moved, { ...img, x: img.x - 100, y: img.y + 60 }), [img, moved]);
  check('khung đi theo ảnh', same(await frame(), moved));
  check('Thư viện còn đúng một ảnh', (await js(() => JSON.parse(sessionStorage.st).strokes.length)) === 1);
  await drag([[moved.r + 1, moved.b + 1], [moved.r + 30, moved.b + 10], [moved.r + 61, moved.b + 31]]);
  const [big] = await images();
  check('kéo góc: to ra, giữ tỉ lệ, góc đối diện đứng yên', near(big.x, moved.x) && near(big.y, moved.y) && near(big.w, moved.w + 60, 3) && near(big.w, big.h * 2, 3), [moved, big]);
  await key('z', 90, 2);
  await sleep(80);
  check('Ctrl + Z: về cỡ trước', same((await images())[0], moved), await images());
  await key('z', 90, 2);
  await sleep(80);
  [img] = await images();
  check('Ctrl + Z nữa: về chỗ trước', near(img.cx, bx) && near(img.cy, by), img);

  await mouse('mouseMoved', { x: img.cx, y: img.cy });
  await drag([[img.cx, img.cy]]);
  check('bấm vào ảnh thì chọn', !!(await frame()));
  await drag([[word.x + 5, word.y + 8]]);
  check('bấm vào chữ thì thôi chọn', (await frame()) === null);
  await drag([[img.cx, img.cy]]);
  await key('Delete', 46);
  await sleep(80);
  check('phím Delete xóa ảnh', (await images()).length === 0 && (await frame()) === null, [await images(), await frame(), await calls('stroke_delete')]);
  await key('z', 90, 2);
  await sleep(80);
  check('Ctrl + Z: ảnh về lại', same((await images())[0], img), await images());

  await mouse('mouseMoved', { x: paper.r - 160, y: (await words('Modem.')).y });
  await paste(2, true);
  const second = (await images())[1];
  check('Ctrl + V dán vào chỗ con trỏ', near(second.cx, paper.r - 160) && near(second.cy, (await words('Modem.')).y), second);
  await js(() => document.querySelector('.picture-frame button').click());
  await sleep(80);
  check('nút xóa trên khung', (await images()).length === 1);

  // Vẽ đè lên ảnh, rồi dời ảnh
  await press('Bút');
  await until('cầm bút', () => !!document.querySelector('.text-ink.inking'));
  check('nút Dán ảnh trong thanh bút mở chỗ chọn file', await js(() => { const opened = []; const { click } = HTMLInputElement.prototype; HTMLInputElement.prototype.click = function () { opened.push(this.accept); }; document.querySelector('.ink-bar [aria-label="Dán ảnh"]').click(); HTMLInputElement.prototype.click = click; return opened.length === 1 && opened[0].includes('.png'); }));
  await drag([[img.cx - 40, img.cy - 20], [img.cx, img.cy + 20], [img.cx + 40, img.cy - 20]]);
  let [line] = await inks();
  check('vẽ được đè lên ảnh, nét nằm trên', !!line && near(line.x, img.cx - 40, 4) && (await js(() => document.querySelector('.ink').lastElementChild.localName)) === 'path', line);
  await press('Tẩy');
  await drag([[img.x + 10, img.y + 10], [img.x + 30, img.y + 12]]);
  check('Tẩy không xóa ảnh', (await images()).length === 1);
  await key('Escape', 27);
  await drag([[img.x + 15, img.b - 12], [img.x - 25, img.b + 28]]);
  const [img2] = await images();
  const [line2] = await inks();
  check('dời ảnh thì nét vẽ trên ảnh đi theo', near(img2.x, img.x - 40) && near(line2.x, line.x - 40) && near(line2.y, line.y + 40), [line, line2]);
  await key('z', 90, 2);
  await sleep(80);
  check('một lần Ctrl + Z đưa cả hai về', same((await images())[0], img) && same((await inks())[0], line), [await images(), await inks()]);

  // Đổi cỡ chữ, cỡ cửa sổ, mở lại
  const gap = async () => { const w = await words('Giao thức'); const [i] = await images(); return { x: i.x - w.x, y: i.y - w.y, w: i.w }; };
  const before = await gap();
  await size(1000);
  const narrow = await gap();
  check('cửa sổ hẹp lại: ảnh vẫn ở cạnh đúng dòng chữ', near(narrow.x, before.x) && near(narrow.y, before.y) && near(narrow.w, before.w), [before, narrow]);
  await size(1500);
  await font('20');
  const large = await gap();
  check('chữ to ra: ảnh to theo, vẫn cạnh dòng đó', large.w > before.w * 1.05 && near(large.y / large.w, before.y / before.w, 0.06), [before, large]);
  await font('18');
  await open(0);
  await until('ảnh sau khi mở lại', () => document.querySelectorAll('.ink image').length === 1);
  check('mở lại Tài liệu: ảnh còn đúng chỗ', near((await gap()).x, before.x) && near((await gap()).y, before.y), [before, await gap()]);

  // ---------- Viết ----------
  await press('Sửa');
  await until('khung soạn', () => !!document.querySelector('.ProseMirror') && document.querySelectorAll('.text-ink image').length === 1);
  await sleep(300);
  const wgap = await gap();
  check('lúc viết: ảnh ở cạnh đúng dòng chữ', near(wgap.y, before.y, 4), [before, wgap]);
  const sheet = await rect('.sheet-paper');
  const modem = await words('Modem.');
  await drop(sheet.r - 200, modem.y + 8, 2);
  check('thả vào chỗ trống ngang với chữ thì dán tự do, không chèn vào bài', near((await images())[1].cx, sheet.r - 200) && (await js(() => document.querySelectorAll('.ProseMirror img').length)) === 0, await images());
  await shot('dan-viet');
  await js(() => { const s = getSelection(); const p = [...document.querySelectorAll('.ProseMirror p')].find((x) => x.textContent === 'Đoạn ngắn.'); document.querySelector('.ProseMirror').focus(); s.collapse(p.firstChild, 3); });
  await sleep(60);
  const was = [await images(), await words('Modem.')];
  await key('Enter', 13);
  await sleep(150);
  const now = [await images(), await words('Modem.')];
  check('xuống dòng ở trên: ảnh đi theo đoạn của nó', now[1].y > was[1].y + 10 && near(now[0][1].y - now[1].y, was[0][1].y - was[1].y) && near(now[0][0].y, was[0][0].y), [was, now]);
  await js((x, y) => window.__emit('tauri://drag-drop', { paths: ['C:\\trong.png'], position: { x, y } }), now[1].x + 3, now[1].y + 8);
  await until('ảnh chèn vào bài', () => document.querySelectorAll('.ProseMirror img').length === 1);
  check('thả đúng vào chữ thì ảnh nằm trong bài như trước', (await images()).length === 2 && (await calls('edit_add_image')).at(-1).path === 'C:\\trong.png');
  await press('Xong');
  await until('về Đọc', () => !!document.querySelector('iframe'));
  const done = (await calls('edit_finish')).at(-1);
  check('Xong ghi cả hai ảnh, bám vào đúng đoạn', done.strokes.length === 3 && done.strokes.filter((s) => s.picture).length === 2 && done.strokes.some((s) => s.picture && s.anchor.quote.replace(/\s/g, '').startsWith('Modem.')), done.strokes);

  // ---------- PDF ----------
  await open(1);
  await sleep(400);
  const page = await rect('.pdf-page');
  const count = (await images()).length;
  await drop(page.r - 150, page.y + 300, count + 1);
  let [pic] = await images();
  check('PDF: thả ảnh vào đúng chỗ trên Trang', near(pic.cx, page.r - 150) && near(pic.cy, page.y + 300) && same(await frame(), pic), [pic, await frame()]);
  check('PDF: ghi theo số Trang', (await calls('stroke_add')).at(-1).page_no === 1);
  await drag([[pic.cx, pic.cy], [pic.cx - 100, pic.cy + 50], [pic.cx - 180, pic.cy + 90]]);
  [moved] = await images();
  check('PDF: kéo được ảnh, kể cả khi nằm trên lớp chữ', same(moved, { ...pic, x: pic.x - 180, y: pic.y + 90 }), [pic, moved]);
  await drag([[moved.x - 1, moved.y - 1], [moved.x + 39, moved.y + 19]]);
  const [less] = await images();
  check('PDF: kéo góc trên trái thì nhỏ lại', near(less.r, moved.r) && near(less.b, moved.b) && near(less.w, moved.w - 40, 3), [moved, less]);
  await shot('dan-pdf');
  await press('Thu nhỏ');
  await sleep(600);
  const small = await rect('.pdf-page');
  const [shrunk] = await images();
  check('PDF: thu nhỏ thì ảnh và khung đi theo Trang', near((shrunk.x - small.x) / small.w, (less.x - page.x) / page.w, 0.01) && near(shrunk.w / small.w, less.w / page.w, 0.01) && same(await frame(), shrunk), [shrunk, small, await frame()]);
  await key('Escape', 27);
  check('Esc thôi chọn, Trang cuối không bị xô', (await frame()) === null);
  // Từ Trang 1 sang Trang 2
  await size(1500, 1700);
  await js(() => (document.querySelector('.scroll').scrollTop = 0));
  await sleep(700);
  const [p1, p2] = await boxes('.pdf-page');
  const [on1] = await images();
  await drag([[on1.cx, on1.cy], [on1.cx, p2.y + 100], [on1.cx, p2.y + 200]]);
  const over = (await calls('stroke_add')).at(-1);
  check('PDF: kéo sang Trang sau thì thuộc về Trang sau', over.page_no === 2 && near((await images())[0].cy, p2.y + 200, 3), [over, p1, p2, on1, await images()]);
  await key('Delete', 46);
  await sleep(80);
  check('PDF: Delete rồi Ctrl + Z', (await images()).length === 0);
  await key('z', 90, 2);
  await sleep(80);
  check('PDF: ảnh về lại Trang 2', (await images()).length === 1);

  check('không xin gì từ mạng', outside.length === 0, outside);
  check('CSP không chặn gì, không có lỗi trong trang', (await js(() => window.__blocked.length)) === 0 && problems.length === 0, [await js(() => window.__blocked), problems]);
} catch (e) {
  check(e.stack, false);
  await shot('dan-loi');
} finally {
  await app.finish();
}
