/**
 * Kiểm vẽ thẳng lên bài đang viết (US-53) và gõ, Enter, Tab không làm lệch bài, trên Edge chạy ẩn.
 * Nét phải đi theo chữ khi gõ thêm, xóa, Lùi lại; Xong rồi đọc, sửa lại, thì vẫn nằm đúng chữ đó.
 * Chạy: npm run build, rồi node scripts/thu-ve-khi-viet.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

const FILL = 'Docker đóng gói app cùng mọi thứ nó cần, nên chạy ở máy nào cũng giống nhau. Câu này lặp lại ở mọi đoạn.';
const BODY = ['# Ghi chú', FILL, `${FILL} Cần nhớ chữ volume ở đây.`, FILL, '![hình](co-san.svg)', 'Đoạn có chữ gạchchân nằm gần cuối.', '- một\n- hai\n- ba', '| Cột | Số  |\n| --- | --- |\n| ô   | 1   |', 'Hết.'].join('\n\n') + '\n';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80"><rect width="300" height="80" fill="#1f5c4a"/></svg>';
let body = BODY;
/** Bản đọc giả: đủ cho các đoạn văn, tiêu đề và ảnh. */
const view = (text) => {
  let at = 0;
  return text.trimEnd().split('\n\n').map((b) => {
    const pos = `data-sourcepos="${at}-${at + [...b].length}"`;
    at += [...b].length + 2;
    if (b.startsWith('# ')) return `<h1 ${pos}>${b.slice(2)}</h1>`;
    if (b.startsWith('![')) return `<p ${pos}><img src="view:co-san.svg"></p>`;
    if (b.startsWith('- ')) return `<ul ${pos}>${b.split('\n').map((l) => `<li>${l.slice(2)}</li>`).join('')}</ul>`;
    if (b.startsWith('|')) return `<table ${pos}><tr><th>Cột</th><th>Số</th></tr><tr><td>ô</td><td>1</td></tr></table>`;
    return `<p ${pos}>${b}</p>`;
  }).join('\n');
};
const app = await openApp({
  docs: [
    { id: 1, title: 'Ghi chú', kind: 'md', body: BODY },
    { id: 2, title: 'Nhật ký', kind: 'txt', body: 'dòng một\ndòng hai\n' },
    { id: 3, title: 'Bài ngắn', kind: 'md', body: 'Chữ mới viết ![](cham.svg)\n' },
  ],
  bookdoc: (url) => (url.pathname.endsWith('cham.svg') ? { type: 'image/svg+xml', headers: { 'Cache-Control': 'no-store' }, body: SVG, delay: 700 } : url.pathname.endsWith('.svg') ? { type: 'image/svg+xml', body: SVG } : { type: 'text/html; charset=utf-8', body: url.pathname.includes('/view/2') ? '<p>dòng một</p>' : view(body) }),
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, key, mouse, click, calls } = app;

const CTRL = 2;
const SHIFT = 8;
const press = async (label) => {
  await js((l) => [...document.querySelectorAll('main button, aside button')].filter((b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === l && getComputedStyle(b).visibility !== 'hidden').at(-1).click(), label);
  await sleep(60);
};
/** Xong của cả bài, không phải của thanh bút. */
const finish = async (n) => {
  await js(() => document.querySelector('.write .top button.primary').click());
  await until('Xong', (c) => JSON.parse(sessionStorage.st).calls.filter((x) => x[0] === 'edit_finish').length >= c, n);
  await until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  return (await calls('edit_finish')).at(-1);
};
const type = (text) => send('Input.insertText', { text });
const inks = () => js(() => [...document.querySelectorAll('.text-ink path')].map((p) => { const r = p.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, color: p.classList[0] }; }));
/** Khung của một từ, hoặc của ảnh, trong khung soạn hay Khung đọc. */
const boxOf = (word) =>
  js((t) => {
    const frame = document.querySelector('iframe');
    const root = document.querySelector('.ProseMirror') ?? frame.contentDocument.body;
    const doc = root.ownerDocument;
    let r = t === 'img' ? root.querySelector('img:not(.ProseMirror-separator)') : null;
    const w = doc.createTreeWalker(root, 4);
    for (let n = w.nextNode(); n && !r; n = w.nextNode()) {
      const i = n.data.indexOf(t);
      if (i < 0) continue;
      r = doc.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + t.length);
    }
    const o = doc === document ? { left: 0, top: 0 } : frame.getBoundingClientRect();
    const b = r.getBoundingClientRect();
    return { x: o.left + b.left, y: o.top + b.top, w: b.width, h: b.height };
  }, word);
/** Nét màu `color` lệch góc của `word` mấy px. */
const away = async (word, color) => {
  const [b, all] = [await boxOf(word), await inks()];
  const s = all.find((i) => i.color === color);
  return s && { x: Math.round(s.x - b.x), y: Math.round(s.y - b.y) };
};
const near = (a, b, px = 2) => !!a && !!b && Math.abs(a.x - b.x) <= px && Math.abs(a.y - b.y) <= px;
const draw = async (points) => {
  const at = ([x, y]) => ({ x, y });
  await mouse('mouseMoved', at(points[0]));
  await mouse('mousePressed', at(points[0]), { button: 'left', clickCount: 1 });
  for (const p of points.slice(1)) await mouse('mouseMoved', at(p), { button: 'left', buttons: 1 });
  await mouse('mouseReleased', at(points.at(-1)), { button: 'left', clickCount: 1 });
  await sleep(60);
};
const circle = ({ x, y, w, h }, pad = 5) => Array.from({ length: 41 }, (_, i) => [x + w / 2 + (w / 2 + pad) * Math.cos(i / 6.3), y + h / 2 + (h / 2 + pad) * Math.sin(i / 6.3)]);
/** Bấm chuột vào cuối một từ. */
const caretAfter = async (word) => {
  const b = await boxOf(word);
  await click({ x: b.x + b.w - 1, y: b.y + b.h / 2 });
  await sleep(60);
};
const open = async (n) => {
  await until('cột trái', () => !!document.querySelector('.side .bk'));
  await js(() => document.querySelector('.side .bk').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js((i) => document.querySelectorAll('.doc-row')[i].click(), n);
  await until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  await sleep(200);
};
const edit = async (selector = '.ProseMirror') => {
  await press('Sửa');
  await until('khung soạn', (s) => !!document.querySelector(s), selector);
  await sleep(250);
};
const focused = () => js(() => document.activeElement?.classList.contains('ProseMirror') ?? false);

try {
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1100, deviceScaleFactor: 1, mobile: false });
  await open(0);
  await edit();

  // Gõ, Tab, Enter, bảng: chỗ khác trong bài đứng yên
  const spots = () => js(() => [...document.querySelectorAll('.ProseMirror > *')].map((e) => Math.round(e.getBoundingClientRect().top)));
  check('không gạch đỏ chữ tiếng Việt', await js(() => document.querySelector('.ProseMirror').spellcheck === false && document.querySelector('.w-title').spellcheck === false));
  const before = await spots();
  await caretAfter('hai');
  await key('Tab', 9);
  check('Tab trong danh sách: thụt vào, các dòng dưới đứng yên', (await js(() => !!document.querySelector('.ProseMirror li li'))) && String(await spots()) === String(before), { before, after: await spots() });
  await key('Tab', 9, SHIFT);
  check('Shift + Tab thụt ra', !(await js(() => !!document.querySelector('.ProseMirror li li'))) && String(await spots()) === String(before));
  await caretAfter('ô');
  check('bấm vào bảng: có nút của bảng, bài đứng yên', (await js(() => !!document.querySelector('.table-tools'))) && String(await spots()) === String(before), { before, after: await spots() });
  await shot('viet-bang-khong-lech');
  await js(() => { const e = document.querySelector('.ProseMirror').editor; e.commands.focus(12); });
  await key('Tab', 9);
  check('Tab trong đoạn: con trỏ vẫn ở trong bài, dòng đầu lùi vào', (await focused()) && await js(() => document.querySelector('.ProseMirror > p').textContent.startsWith('\u2003\u2003') || document.querySelector('.ProseMirror > p').textContent.includes('\u2003\u2003')));
  for (let i = 0; i < 4; i++) await key('z', 90, CTRL);
  check('Lùi lại thì bài như cũ', String(await spots()) === String(before));

  // Vẽ
  const still = await spots();
  await press('Bút');
  check('cầm bút: thanh bút thay thanh định dạng, bài đứng yên', (await js(() => !!document.querySelector('.w-pen') && !!document.querySelector('.text-ink.inking') && !document.querySelector('.dlg'))) && String(await spots()) === String(still));
  await press('Bút đỏ');
  await draw(circle(await boxOf('volume')));
  const line = await boxOf('gạchchân');
  await press('Bút xanh dương');
  await draw([[line.x, line.y + line.h + 2], [line.x + line.w / 2, line.y + line.h + 3], [line.x + line.w, line.y + line.h + 2]]);
  const pic = await boxOf('img');
  await press('Bút xanh lá');
  await draw([[pic.x + 40, pic.y + 20], [pic.x + 120, pic.y + 60]]);
  const drawn = { volume: await away('volume', 'red'), line: await away('gạchchân', 'blue'), img: await away('img', 'green') };
  check('vẽ được ba nét ngay trên bài', (await inks()).length === 3 && near(drawn.volume, { x: -5, y: -5 }, 4), drawn);
  await shot('ve-khi-viet');
  const same = async (what) => {
    await sleep(60);
    const now = { volume: await away('volume', 'red'), line: await away('gạchchân', 'blue'), img: await away('img', 'green') };
    check(what, near(now.volume, drawn.volume) && near(now.line, drawn.line) && near(now.img, drawn.img), { drawn, now });
  };

  await key('z', 90, CTRL);
  check('Ctrl Z khi cầm bút bỏ nét cuối, không đụng tới chữ', (await inks()).length === 2 && String(await spots()) === String(still));
  await draw([[pic.x + 40, pic.y + 20], [pic.x + 120, pic.y + 60]]);
  await press('Tẩy');
  await draw([[line.x + 10, line.y + line.h - 12], [line.x + 10, line.y + line.h + 14]]);
  check('tẩy cả nét', (await inks()).length === 2);
  await press('Hoàn tác');
  check('Hoàn tác lấy lại nét', (await inks()).length === 3);
  await same('Hoàn tác thì nét về đúng chỗ');

  await key('Escape', 27);
  check('Esc cất bút, gõ tiếp được ngay', (await focused()) && !(await js(() => !!document.querySelector('.w-pen'))));
  await js(() => document.querySelector('.ProseMirror').editor.commands.focus(12));
  await type('Chữ mới thêm vào. ');
  await key('Enter', 13);
  await type('Một dòng nữa.');
  await key('Enter', 13);
  await same('gõ và Enter ở trên: nét đi theo chữ');
  await caretAfter('Cần nhớ');
  await type(' thật kỹ');
  await same('gõ ngay trước chữ trong cùng đoạn');
  await key('z', 90, CTRL);
  await same('Lùi lại');

  // Xóa cả đoạn rồi Lùi lại
  await js(() => {
    const { editor } = document.querySelector('.ProseMirror');
    let at = null;
    editor.state.doc.forEach((n, pos) => { if (n.textContent.includes('volume')) at = { from: pos, to: pos + n.nodeSize }; });
    editor.commands.deleteRange(at);
  });
  check('xóa đoạn có nét: nét không mất', (await inks()).length === 3);
  await key('z', 90, CTRL);
  await same('Lùi lại đoạn vừa xóa: nét về đúng chữ');

  // Cỡ cửa sổ
  await send('Emulation.setDeviceMetricsOverride', { width: 820, height: 1100, deviceScaleFactor: 1, mobile: false });
  await sleep(200);
  await same('cửa sổ hẹp lại: nét đi theo chữ');
  await shot('ve-khi-viet-hep');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1100, deviceScaleFactor: 1, mobile: false });
  await sleep(200);

  await until('tự lưu', () => /^Đã lưu lúc/.test(document.querySelector('.saved').textContent));
  await sleep(2300);
  const draft = (await calls('edit_save_draft')).at(-1);
  check('bản nháp có cả nét', draft.strokes?.length === 3 && draft.strokes[0].anchor.quote.startsWith('volume'), draft.strokes?.map((s) => s.anchor));
  const done = await finish(1);
  check('Xong gửi nét kèm chỗ bám', done.strokes?.length === 3 && done.strokes.some(({ color, anchor }) => color === 'green' && anchor.quote === 'co-san.svg' && anchor.image_width > 0), done.strokes?.map((s) => s.anchor));
  check('bài không có hình nào thêm vào', done.body.split('![').length === 2 && !done.body.includes('.svg)\n\n!['), done.body);
  body = done.body;
  await open(0);
  await until('nét khi đọc', () => document.querySelectorAll('.text-ink path').length === 3);
  await same('đọc: ba nét nằm đúng chỗ đã vẽ');
  await shot('ve-khi-viet-doc');

  // Sửa lại: nét cũ hiện, không đổi gì thì không ghi
  await js((b) => (window.__body = b), body);
  await edit();
  // Khung soạn giả vẫn mở chữ cũ, chỉ cần nét bám đúng chữ.
  await same('sửa lại: nét cũ hiện đúng chỗ');
  const again = await finish(2);
  check('không vẽ gì thêm thì không gửi nét', again.strokes === undefined && again.body === null, again);

  // Vẽ dưới dòng cuối, rời giữa chừng
  await edit();
  await press('Bút');
  await press('Bút đen');
  const last = await boxOf('Hết.');
  await draw([[last.x + 20, last.y + 120], [last.x + 200, last.y + 150], [last.x + 260, last.y + 100]]);
  check('vẽ vào chỗ trống dưới bài', (await inks()).length === 4);
  const blank = await away('Hết.', 'black');
  check('Bỏ thay đổi thì hỏi lại', await js(() => { [...document.querySelectorAll('.write .top button')].find((b) => b.textContent === 'Bỏ thay đổi').click(); return true; }) && (await until('hộp hỏi', () => document.querySelector('.dlg')?.textContent.includes('Bỏ mọi thay đổi'))) !== null);
  await js(() => [...document.querySelectorAll('.dlg button')].find((b) => b.textContent === 'Hủy' || b.textContent === 'Không').click());
  await js(() => document.querySelector('.side .bk').click());
  await until('rời đi là Xong', () => JSON.parse(sessionStorage.st).calls.filter((x) => x[0] === 'edit_finish').length === 3);
  check('rời giữa chừng thì nét vẫn được ghi', (await calls('edit_finish')).at(-1).strokes?.length === 4 && (await calls('edit_finish')).at(-1).body === null);
  body = BODY;
  await open(0);
  await until('bốn nét', () => document.querySelectorAll('.text-ink path').length === 4);
  const readBlank = await away('Hết.', 'black');
  check('đọc: nét dưới bài nằm đúng chỗ, tờ giấy đủ dài', near(readBlank, blank, 3) && await js(() => document.querySelector('.paper').getBoundingClientRect().bottom >= [...document.querySelectorAll('.text-ink path')].at(-1).getBoundingClientRect().bottom), { blank, readBlank });
  await shot('ve-khi-viet-duoi-bai');

  // Nền tối
  await edit();
  await js(() => (document.documentElement.dataset.theme = 'dark'));
  await press('Bút');
  await until('nét đen', () => !!document.querySelector('.text-ink .black'));
  await sleep(100);
  await shot('ve-khi-viet-toi');
  check('nền tối: nét đen thành sáng', await js(() => { const [, r] = /rgb\((\d+)/.exec(getComputedStyle(document.querySelector('.text-ink .black')).stroke) ?? []; return Number(r) > 180; }));
  await js(() => document.querySelector('.w-title').focus());
  await sleep(60);
  check('bấm vào ô tên thì cất bút, con trỏ ở ô tên', await js(() => !document.querySelector('.w-pen') && document.activeElement.classList.contains('w-title')));
  await finish(4);

  // Bài ngắn có ảnh nạp chậm: ảnh hiện ra đẩy chữ xuống thì nét cũng xuống theo
  await open(2);
  await edit();
  const loaded = () => until('ảnh chậm', () => document.querySelector('.ProseMirror .pad-img img')?.naturalWidth === 300);
  await loaded();
  await press('Bút');
  await press('Bút đỏ');
  await draw(circle(await boxOf('mới')));
  const early = await away('mới', 'red');
  await finish(5);
  // Nạp lại trang để ảnh không còn sẵn trong bộ nhớ, như app thật: mỗi lần sửa là một địa chỉ ảnh mới.
  await send('Page.reload');
  await sleep(500);
  await open(2);
  await edit();
  const low = (await boxOf('mới')).y;
  await loaded();
  await sleep(150);
  check('ảnh nạp chậm đẩy chữ xuống thì nét đi theo', (await boxOf('mới')).y > low + 20 && near(await away('mới', 'red'), early), { early, now: await away('mới', 'red'), low });
  await finish(6);

  // .txt: không có bút, Tab chèn dấu tab
  await open(1);
  await edit('.plain-pad');
  check('.txt không có nút Bút khi viết', !(await js(() => !!document.querySelector('.write [aria-label="Bút"]'))));
  await js(() => { const t = document.querySelector('.plain-pad'); t.focus(); t.setSelectionRange(0, 0); });
  await key('Tab', 9);
  const tabbed = await js(() => [document.querySelector('.plain-pad').value, document.activeElement.className]);
  await key('Tab', 9, SHIFT);
  check('.txt: Tab thụt vào, Shift + Tab thụt ra', tabbed[0].startsWith('\tdòng một') && tabbed[1].includes('plain-pad') && (await js(() => document.querySelector('.plain-pad').value)).startsWith('dòng một'), tabbed);

  check('không xin gì ngoài app', outside.length === 0, outside);
  check('CSP không chặn gì, không có lỗi script', (await js(() => window.__blocked.length)) === 0 && problems.length === 0, problems);
} catch (e) {
  check(e.stack, false);
  await shot('ve-khi-viet-loi');
} finally {
  await app.finish();
}
