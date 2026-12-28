/**
 * Kiểm vẽ ra ngoài lề trên Edge chạy ẩn (US-49, US-53): hai bên bài đang đọc, đang viết, và hai bên Trang PDF. Một hình nhiều nét
 * phải giữ nguyên hình khi đổi cỡ chữ hay cỡ cửa sổ; cửa sổ hẹp thì kéo ngang thấy được, chữ đứng yên.
 * Chạy: npm run build, rồi node scripts/thu-ve-ra-le.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';
import { samplePdf } from './mau-pdf.mjs';

const FILL = 'Docker đóng gói app cùng mọi thứ nó cần, nên chạy ở máy nào cũng giống nhau. Câu này đủ dài để xuống dòng khác khi cột chữ hẹp lại.';
const BLOCKS = ['# Mạng máy tính', 'Internet', `Giao thức ${FILL}`, `Địa chỉ ${FILL} ${FILL}`, 'Modem', ...Array.from({ length: 14 }, (_, i) => `Đoạn ${i} ${FILL}`), 'Hết.'];
let at = 0;
const VIEW = BLOCKS.map((b) => {
  const pos = `data-sourcepos="${at}-${at + b.length}"`;
  at += b.length + 2;
  return b.startsWith('# ') ? `<h1 ${pos}>${b.slice(2)}</h1>` : `<p ${pos}>${b}</p>`;
}).join('\n');
const pdf = samplePdf();
const app = await openApp({
  docs: [
    { id: 1, title: 'Ghi chú', kind: 'md', body: `${BLOCKS.join('\n\n')}\n` },
    { id: 3, title: 'Handbook', kind: 'pdf', page_count: 12 },
  ],
  bookdoc: (url, req) => {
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

const press = (label) => js((l) => [...document.querySelectorAll('.top button, .info button, .ink-bar button, .w-tools button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === l).click(), label);
const size = async (width, height = 1000) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(350);
};
const draw = async (points) => {
  const p = ([x, y]) => ({ x, y });
  await mouse('mouseMoved', p(points[0]));
  await mouse('mousePressed', p(points[0]), { button: 'left', clickCount: 1 });
  for (const q of points.slice(1)) await mouse('mouseMoved', p(q), { button: 'left', buttons: 1 });
  await mouse('mouseReleased', p(points.at(-1)), { button: 'left', clickCount: 1 });
  await sleep(60);
};
const inks = () => js(() => [...document.querySelectorAll('.ink path')].map((p) => { const r = p.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }));
const rect = (selector) => js((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom }; }, selector);
/** Vùng cuộn: mép, độ kéo ngang. */
const area = () => js(() => { const b = document.querySelector('.scroll'); const r = b.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.left + b.clientWidth, b: r.top + b.clientHeight, at: b.scrollLeft, wide: b.scrollWidth - b.clientWidth }; });
/** Ngôi nhà: thân, mái, cửa, ba nét rời. */
const house = (x, y) => [
  [[x, y + 50], [x, y + 110], [x + 80, y + 110], [x + 80, y + 50], [x, y + 50]],
  [[x - 10, y + 50], [x + 40, y], [x + 90, y + 50]],
  [[x + 30, y + 110], [x + 30, y + 75], [x + 50, y + 75], [x + 50, y + 110]],
];
/** Chỗ của các nét so với nét đầu, theo bề ngang nét đầu. */
const form = (list) => list.map((s) => [(s.x - list[0].x) / list[0].w, (s.y - list[0].y) / list[0].w]);
const sameForm = (a, b) => a.length === b.length && a.every((p, i) => p.every((v, k) => Math.abs(v - b[i][k]) < 0.04));
const near = (a, b, px = 2) => Math.abs(a - b) <= px;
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
  await size(1800);
  await open(0);
  const paper = await rect('.paper');
  let box = await area();
  check('cửa sổ rộng có lề hai bên, không kéo ngang', paper.x - box.l > 150 && box.r - paper.r > 150 && box.wide === 0, [paper, box]);
  await press('Bút');
  await until('cầm bút', () => !!document.querySelector('.text-ink.inking'));
  check('cầm bút thì tờ giấy đứng yên, chưa phải kéo ngang', near((await rect('.paper')).x, paper.x, 0) && (await area()).wide === 0, await area());
  const [hx, hy] = [paper.r + 60, paper.y + 150];
  for (const line of house(hx, hy)) await draw(line);
  let list = await inks();
  check('vẽ được ở lề phải, đúng chỗ vừa kéo', list.length === 3 && near(list[0].x, hx) && near(list[0].y, hy + 50) && near(list[1].y + list[1].h, hy + 50), list);
  const sent = await calls('stroke_add');
  check('ba nét của một hình bám chung một chỗ, ở đầu đoạn', new Set(sent.map((s) => JSON.stringify(s.anchor))).size === 1 && BLOCKS.some((b) => b.replace('# ', '').replace(/\s/g, '').startsWith(sent[0].anchor.quote.replace(/\s/g, '').slice(0, 5))), sent.map((s) => s.anchor));
  await draw([[box.r - 60, paper.y + 420], [box.r + 200, paper.y + 420]]);
  list = await inks();
  check('kéo quá mép vùng đọc thì dừng ở mép, không sinh thanh kéo ngang', near(list[3].x + list[3].w, box.r, 3) && (await area()).wide === 0, [list[3], await area()]);
  await press('Bút xanh dương');
  await draw([[box.l + 30, paper.y + 200], [box.l + 90, paper.y + 260], [box.l + 30, paper.y + 300]]);
  list = await inks();
  check('vẽ được ở lề trái', list.length === 5 && near(list[4].x, box.l + 30), list[4]);
  await draw([[paper.r - 40, paper.y + 500], [paper.r + 80, paper.y + 540]]);
  list = await inks();
  check('một nét đi từ trong bài ra lề không bị cắt', near(list[5].x + list[5].w, paper.r + 80, 3), list[5]);
  await shot('le-doc');
  await press('Tẩy');
  await draw([[paper.r + 60, paper.y + 490], [paper.r + 60, paper.y + 560]]);
  check('tẩy được nét ở lề', (await inks()).length === 5);
  await key('z', 90, 2);
  await sleep(80);
  check('Ctrl + Z lấy lại', (await inks()).length === 6);
  await key('Escape', 27);
  const shape = form((await inks()).slice(0, 3));

  for (const label of ['24', '14']) {
    await font(label);
    const now = (await inks()).slice(0, 3);
    check(`cỡ chữ ${label}: hình vẫn nguyên hình`, sameForm(form(now), shape), [form(now), shape]);
    const text = await js(() => { const f = document.querySelector('iframe'); const r = f.contentDocument.body.getBoundingClientRect(); return f.getBoundingClientRect().left + r.right - 32; });
    check(`cỡ chữ ${label}: hình không đè lên chữ`, now[0].x > text, [now[0].x, text]);
  }
  await font('18');
  const back = await inks();
  check('về cỡ cũ thì hình về đúng chỗ', near(back[0].x, hx) && near(back[0].y, hy + 50), back[0]);

  const wordAt = () => js(() => { const f = document.querySelector('iframe'); return f.getBoundingClientRect().left + f.contentDocument.querySelector('p').getBoundingClientRect().left; });
  await size(1300);
  box = await area();
  const centered = await js(() => { const [f, b] = [document.querySelector('.paper').getBoundingClientRect(), document.querySelector('.scroll')]; const r = b.getBoundingClientRect(); return [f.left - r.left, r.left + b.clientWidth - f.right]; });
  check('cửa sổ hẹp: chữ vẫn nằm giữa, không bị đẩy lệch', near(centered[0], centered[1], 2), centered);
  check('cửa sổ hẹp: kéo ngang được cả hai phía', box.at > 0 && box.wide - box.at > 0, box);
  check('cửa sổ hẹp: hình vẫn nguyên hình', sameForm(form((await inks()).slice(0, 3)), shape), await inks());
  await shot('le-hep');
  await js(() => (document.querySelector('.scroll').scrollLeft = 0));
  await sleep(60);
  let left = (await inks())[4];
  check('kéo hết sang trái thì thấy đủ nét ở lề trái', left.x >= box.l && left.x + left.w < box.r, [left, box]);
  await js(() => (document.querySelector('.scroll').scrollLeft = 1e5));
  await sleep(60);
  const right = await inks();
  check('kéo hết sang phải thì thấy đủ nét ở lề phải', right.every((s) => s.x + s.w <= box.r + 1), [right, box]);
  await size(1800);
  box = await area();
  check('mở rộng lại thì hết kéo ngang, mọi thứ về chỗ cũ', box.wide === 0 && near((await inks())[0].x, hx) && near((await rect('.paper')).x, paper.x), [box, await inks()]);
  const calm = await wordAt();
  await open(0);
  await until('sáu nét', () => document.querySelectorAll('.text-ink path').length === 6);
  check('mở lại thì đủ nét, đúng chỗ', near((await inks())[0].x, hx) && near((await inks())[4].x, back[4].x) && near(await wordAt(), calm, 0), await inks());

  // ---------- Viết ----------
  await press('Sửa');
  await until('khung soạn', () => document.querySelectorAll('.text-ink path').length === 6 && !!document.querySelector('.ProseMirror'));
  await sleep(250);
  const same = await inks();
  check('sửa bài: hình ở lề hiện nguyên hình', sameForm(form(same.slice(0, 3)), shape), form(same.slice(0, 3)));
  await press('Bút');
  await press('Bút đỏ');
  const pad = await rect('.sheet-paper');
  for (const line of house(pad.r + 50, pad.y + 420)) await draw(line);
  list = await inks();
  check('đang viết cũng vẽ được ở lề', list.length === 9 && near(list[6].x, pad.r + 50) && near(list[6].y, pad.y + 470), list.slice(6));
  await shot('le-viet');
  await key('Escape', 27);
  const drawn = form(list.slice(6));
  await js(() => {
    const { editor } = document.querySelector('.ProseMirror');
    editor.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent.startsWith('Đoạn 0')) window.__first = pos + 1; });
    // Gõ ở đầu mọi đoạn: nét ở lề phải đứng yên theo chiều ngang.
    const starts = [];
    editor.state.doc.descendants((n, pos) => void (n.type.name === 'paragraph' && starts.push(pos + 1)));
    for (const p of starts.reverse()) editor.view.dispatch(editor.state.tr.insertText('Mới ', p));
  });
  await sleep(150);
  const typed = await inks();
  check('gõ ở đầu đoạn: hình ở lề không chạy ngang, không rời ra', near(typed[6].x, list[6].x) && near(typed[0].x, list[0].x) && sameForm(form(typed.slice(6)), drawn), [typed[6], list[6]]);
  await js(() => document.querySelector('.ProseMirror').editor.commands.undo());
  await press('Xong');
  await until('Xong', () => JSON.parse(sessionStorage.st).calls.some((c) => c[0] === 'edit_finish'));
  const done = (await calls('edit_finish')).at(-1);
  check('Xong gửi đủ nét, hình mới bám chung một chỗ', done.strokes?.length === 9 && new Set(done.strokes.slice(6).map((s) => JSON.stringify(s.anchor))).size === 1, done.strokes?.map((s) => s.anchor));

  // ---------- PDF ----------
  await open(1);
  await press('Bút');
  await press('Bút đen');
  const page = await rect('.pdf-page');
  box = await area();
  check('PDF có lề hai bên', page.x - box.l > 40 && box.r - page.r > 40, [page, box]);
  const before = await js(() => document.querySelectorAll('.pdf-page .ink path').length);
  await draw([[page.r + 12, page.y + 100], [page.r + 40, page.y + 150], [page.r + 12, page.y + 200]]);
  await draw([[box.l + 8, page.y + 100], [box.l + 30, page.y + 150]]);
  await draw([[page.r - 50, page.y + 250], [page.r + 30, page.y + 260]]);
  list = await inks();
  check('PDF: vẽ được ở hai lề, và từ Trang ra lề', before === 0 && list.length === 3 && near(list[0].x, page.r + 12) && near(list[1].x, box.l + 8) && near(list[2].x + list[2].w, page.r + 30, 3), list);
  check('PDF: vẽ ở lề không sinh thanh kéo ngang', (await area()).wide === 0, await area());
  await js(() => (document.documentElement.dataset.theme = 'dark'));
  await sleep(100);
  // Chụp màn hình rồi đọc điểm ảnh sáng nhất và tối nhất quanh một chỗ trên nét.
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const shades = await js(async (png, spots) => {
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
    const c = new OffscreenCanvas(innerWidth, innerHeight).getContext('2d');
    c.drawImage(await createImageBitmap(new Blob([bytes], { type: 'image/png' })), 0, 0);
    return spots.map(([x, y]) => { const d = c.getImageData(x - 1, y - 6, 3, 13).data; const g = [...d].filter((_, i) => i % 4 === 0); return [Math.min(...g), Math.max(...g)]; });
  }, data, [[page.r - 25, page.y + 253], [page.r + 15, page.y + 258]].map((p) => p.map(Math.round)));
  check('PDF nền tối: nét qua mép Trang vẫn thấy ở cả hai bên', shades[0][0] < 80 && shades[0][1] > 230 && shades[1][1] > 180 && shades[1][0] < 60, shades);
  await shot('le-pdf');
  await press('Thu nhỏ');
  await sleep(600);
  const small = await rect('.pdf-page');
  list = await inks();
  check('PDF thu nhỏ: nét ở lề đi theo Trang', near((list[0].x - small.r) / small.w, 12 / page.w, 0.01), [list[0], small]);
  await press('Tẩy');
  await draw([[list[0].x - 4, list[0].y + list[0].h / 2], [list[0].x + list[0].w + 6, list[0].y + list[0].h / 2]]);
  check('PDF: tẩy được nét ở lề', (await inks()).length === 2, await inks());
  await press('Bút đỏ');
  await js(() => { const b = document.querySelector('.scroll'); b.scrollTop += document.querySelector('.pdf-page').getBoundingClientRect().bottom - b.getBoundingClientRect().top - 400; });
  await sleep(500);
  const end = await rect('.pdf-page');
  await draw([[end.r + 20, end.b - 60], [end.r + 30, end.b + 60]]);
  const last = (await inks()).at(-1);
  check('PDF: nét ở lề đi qua chỗ hết Trang không bị cắt', near(last.y, end.b - 60, 3) && near(last.y + last.h, end.b + 60, 3), [last, end]);
  await press('Tẩy');
  const n = (await inks()).length;
  await draw([[end.r + 5, end.b + 40], [end.r + 50, end.b + 40]]);
  check('PDF: tẩy từ ngang Trang sau cũng trúng', (await inks()).length === n - 1, [n, await inks()]);

  check('không xin gì từ mạng', outside.length === 0, outside);
  check('CSP không chặn gì, không có lỗi trong trang', (await js(() => window.__blocked.length)) === 0 && problems.length === 0, [await js(() => window.__blocked), problems]);
} catch (e) {
  check(e.stack, false);
  await shot('le-loi');
} finally {
  await app.finish();
}
