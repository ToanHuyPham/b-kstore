/**
 * Kiểm Bút trên chữ trên Edge chạy ẩn (US-53): khoanh, gạch chân, vẽ lên ảnh, tẩy, Hoàn tác; đổi cỡ chữ và bề rộng cửa sổ
 * thì nét đi theo chữ; sửa file, mở lại, nền tối, file .html, file dài.
 * Chạy: npm run build, rồi node scripts/thu-but-chu.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

const P = (at, text) => `<p data-sourcepos="${at}-${at + 400}">${text}</p>`;
const FILL = 'Docker đóng gói app cùng mọi thứ nó cần, nên chạy ở máy nào cũng giống nhau. Câu này lặp lại ở mọi đoạn để thử chữ giống nhau.';
const TEXT = [
  '<h1 data-sourcepos="0-20">Ghi chú Docker</h1>',
  P(1000, `${FILL} Chỗ cần nhớ là <strong>volume</strong> giữ dữ liệu khi xóa container. ${FILL}`),
  P(2000, FILL),
  P(3000, 'Một câu ngắn có chữ gạchchân ở đây.'),
  '<p data-sourcepos="4000-4030"><img src="view:anh/1.svg" alt="Hình"></p>',
  ...Array.from({ length: 12 }, (_, i) => P(5000 + i * 1000, `${FILL} ${FILL}`)),
  P(20_000, `${FILL} Cuối bài có từkhóa.`),
].join('\n');
const HTML = `<html><head><style>body{margin:40px;font:15px Arial}p{width:600px}</style></head><body>${P(0, `${FILL} Trong trang có chữ mụctiêu ở đây. ${FILL}`)}</body></html>`;
const LONG = Array.from({ length: 6000 }, (_, i) => P(i * 500, `Dòng số ${i} ${FILL}`)).join('\n');
let text = TEXT;
const app = await openApp({
  docs: [
    { id: 1, title: 'Ghi chú', kind: 'md' },
    { id: 2, title: 'Trang web', kind: 'html' },
    { id: 3, title: 'Sách dài', kind: 'epub' },
  ],
  bookdoc: (url) =>
    url.pathname.endsWith('.svg')
      ? { type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="300"><rect width="700" height="300" fill="#dde"/></svg>' }
      : { type: 'text/html; charset=utf-8', body: url.pathname.includes('2') ? HTML : url.pathname.includes('3') ? LONG : text },
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, key, mouse, calls } = app;

const press = (label) => js((l) => [...document.querySelectorAll('.top button, .ink-bar button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === l).click(), label);
const ready = (title) => until(title, (t) => document.querySelector('.crumb')?.textContent.includes(t) && document.querySelector('iframe')?.style.visibility === 'visible', title);
const open = async (title) => {
  await js(() => document.querySelector('.crumb button').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js((t) => [...document.querySelectorAll('.doc-row')].find((r) => r.textContent.includes(t)).click(), title);
  await ready(title);
  await sleep(250);
};
/** Khung của một từ, hoặc của ảnh, theo cửa sổ. Cuộn tới nó nếu cần. */
const boxOf = (word) =>
  js((t) => {
    const frame = document.querySelector('iframe');
    const doc = frame.contentDocument;
    let r = t === 'img' ? doc.querySelector('img') : null;
    const w = doc.createTreeWalker(doc.body, 4);
    for (let n = w.nextNode(); n && !r; n = w.nextNode()) {
      const i = n.data.indexOf(t);
      if (i < 0) continue;
      r = doc.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + t.length);
    }
    const scroller = document.querySelector('.scroll.read');
    const at = () => frame.getBoundingClientRect().top + r.getBoundingClientRect().top;
    if (at() < 130 || at() > innerHeight - 330) scroller.scrollTop += at() - 200;
    const o = frame.getBoundingClientRect();
    const b = r.getBoundingClientRect();
    return { x: o.left + b.left, y: o.top + b.top, w: b.width, h: b.height };
  }, word);
const inks = () => js(() => [...document.querySelectorAll('.text-ink path')].map((p) => { const r = p.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, color: p.classList[0] }; }));
const draw = async (points) => {
  const at = ([x, y]) => ({ x, y });
  await mouse('mouseMoved', at(points[0]));
  await mouse('mousePressed', at(points[0]), { button: 'left', clickCount: 1 });
  for (const p of points.slice(1)) await mouse('mouseMoved', at(p), { button: 'left', buttons: 1 });
  await mouse('mouseReleased', at(points.at(-1)), { button: 'left', clickCount: 1 });
  await sleep(80);
};
const circle = ({ x, y, w, h }, pad = 6) => Array.from({ length: 41 }, (_, i) => [x + w / 2 + (w / 2 + pad) * Math.cos(i / 6.3), y + h / 2 + (h / 2 + pad) * Math.sin(i / 6.3)]);
/** Nét `i` lệch tâm của `box` mấy px, và rộng gấp mấy lần. */
const against = async (word, i) => {
  await boxOf(word);
  await sleep(60);
  const [b, all] = [await boxOf(word), await inks()];
  const s = all[i];
  return s && { dx: Math.round(s.x + s.w / 2 - b.x - b.w / 2), dy: Math.round(s.y + s.h / 2 - b.y - b.h / 2), wide: Math.round((s.w / b.w) * 100) / 100 };
};
const around = (a, wide) => a && Math.abs(a.dx) <= 3 && Math.abs(a.dy) <= 3 && Math.abs(a.wide - wide) < 0.06;
const size = async (label) => {
  await press('Cỡ chữ, sáng tối');
  await until('hộp cỡ chữ', () => !!document.querySelector('[role=dialog]'));
  await js((l) => [...document.querySelectorAll('[role=dialog] button, [role=dialog] [role=radio], [role=dialog] label')].find((b) => b.textContent.trim() === l || b.getAttribute('aria-label') === l).click(), label);
  await sleep(150);
  await key('Escape', 27);
  await until('đóng hộp', () => !document.querySelector('[role=dialog]'));
  await sleep(250);
};
const width = async (w) => {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 820, deviceScaleFactor: 1, mobile: false });
  await sleep(400);
};

try {
  await until('Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await ready('Ghi chú');
  await until('ảnh', () => document.querySelector('iframe').contentDocument.querySelector('img').naturalWidth > 0);
  await sleep(200);

  const still = await boxOf('volume');
  await press('Bút');
  await until('thanh bút', () => !!document.querySelector('.ink-bar'));
  check('bật bút thì chữ đứng yên', JSON.stringify(await boxOf('volume')) === JSON.stringify(still));
  await draw(circle(still));
  const first = (await calls('stroke_add'))[0];
  check('nét bám vào chữ ở giữa nó', first.page_no === null && first.anchor.quote.startsWith('volume giữ dữ liệu') && first.anchor.image_width === null, first.anchor);
  check('vị trí nằm trong đúng khối', first.anchor.char_offset >= 1000 && first.anchor.char_offset <= 1400, first.anchor);
  const round = await against('volume', 0);
  check('khoanh đúng quanh chữ', Math.abs(round.dx) <= 2 && Math.abs(round.dy) <= 2, round);
  check('vẽ lên chữ thì không bôi đen, không hiện hộp tô', await js(() => document.querySelector('iframe').contentDocument.getSelection().isCollapsed && !document.querySelector('.hl-popup')));

  await press('Bút xanh dương');
  const word = await boxOf('gạchchân');
  await draw([[word.x, word.y + word.h + 1], [word.x + word.w / 2, word.y + word.h + 2], [word.x + word.w, word.y + word.h + 1]]);
  const under = (await calls('stroke_add')).at(-1).anchor.quote;
  check('gạch dưới chữ nào thì bám vào chữ đó', under.startsWith('gạchchân'), under);
  await press('Bút xanh lá');
  const img = await boxOf('img');
  await draw(circle({ x: img.x + img.w / 4, y: img.y + img.h / 4, w: img.w / 2, h: img.h / 2 }, 0));
  const onImage = (await calls('stroke_add')).at(-1).anchor;
  check('vẽ lên ảnh thì bám vào ảnh', onImage.quote === 'anh/1.svg' && onImage.image_width > 1000, onImage);
  await boxOf('volume');
  await press('Bút dạ vàng');
  const h1 = await boxOf('Ghi chú Docker');
  await draw([[h1.x, h1.y + h1.h / 2], [h1.x + h1.w, h1.y + h1.h / 2]]);
  await press('Bút đen');
  const cau = await boxOf('gạchchân');
  await draw(Array.from({ length: 30 }, (_, i) => [cau.x + 260 + i * 4, cau.y + (i % 2 ? 18 : -4)]));
  check('có năm nét', (await inks()).length === 5, await inks());
  await shot('but-chu');

  const base = [await against('volume', 0), await against('gạchchân', 1), await against('img', 2)];
  for (const label of ['24', '14']) {
    await size(label);
    const [a, b, c] = [await against('volume', 0), await against('gạchchân', 1), await against('img', 2)];
    check(`cỡ chữ ${label}: khoanh vẫn quanh chữ`, around(a, base[0].wide), [a, base[0]]);
    check(`cỡ chữ ${label}: gạch chân vẫn dưới chữ`, b && Math.abs(b.dx) <= 3 && Math.abs(b.wide - 1) < 0.08 && b.dy > 5, b);
    check(`cỡ chữ ${label}: nét trên ảnh vẫn đúng chỗ, đúng cỡ`, around(c, base[2].wide), [c, base[2]]);
    await boxOf('volume');
    await shot(`but-chu-co-${label}`);
  }
  await size('18');
  for (const w of [900, 560]) {
    await width(w);
    const [a, c] = [await against('volume', 0), await against('img', 2)];
    check(`cửa sổ ${w} px: khoanh vẫn quanh chữ, nét trên ảnh co theo ảnh`, around(a, base[0].wide) && around(c, base[2].wide), [a, c]);
    const wide = await js(() => [...document.querySelectorAll('.top *, .ink-bar, .ink-bar *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < 0); }).map((e) => e.className || e.tagName));
    check(`cửa sổ ${w} px: thanh trên và thanh bút không tràn`, wide.length === 0, wide);
    await shot(`but-chu-${w}`);
  }
  await width(1280);

  // Tẩy, Hoàn tác
  await press('Tẩy');
  const v = await boxOf('volume');
  await draw([[v.x - 30, v.y + v.h / 2], [v.x + v.w + 40, v.y + v.h / 2]]);
  check('tẩy đúng nét khoanh', (await inks()).length === 4 && (await inks()).every((s) => s.color !== 'red'), await inks());
  await key('z', 90, 2);
  await sleep(100);
  check('Ctrl + Z lấy lại', (await inks()).length === 5 && Math.abs((await against('volume', 4)).dx) <= 2, await against('volume', 4));
  await mouse('mouseWheel', { x: 600, y: 500 }, { deltaX: 0, deltaY: 400 });
  await sleep(300);
  check('đang cầm bút vẫn cuộn được', await js(() => document.querySelector('.scroll.read').scrollTop > 200));
  await key('Escape', 27);
  await until('cất bút', () => !document.querySelector('.ink-bar'));
  const c = await boxOf('volume');
  await mouse('mousePressed', { x: c.x, y: c.y + 8 }, { button: 'left', clickCount: 1 });
  await mouse('mouseMoved', { x: c.x + c.w, y: c.y + 8 }, { button: 'left', buttons: 1 });
  await mouse('mouseReleased', { x: c.x + c.w, y: c.y + 8 }, { button: 'left', clickCount: 1 });
  await until('hộp tô', () => !!document.querySelector('.hl-popup'));
  check('cất bút thì lại bôi đen, tô chữ được', (await inks()).length === 5);
  await key('Escape', 27);

  // Nền tối
  await size('Tối');
  const black = await js(() => getComputedStyle(document.querySelector('.text-ink .black')).stroke);
  check('nền tối thì bút đen thành màu sáng', /237, 230, 220/.test(black), black);
  await boxOf('volume');
  await shot('but-chu-toi');
  await size('Sáng');

  // .html: phóng theo cỡ chữ
  await open('Trang web');
  await press('Bút');
  await press('Bút đỏ');
  await draw(circle(await boxOf('mụctiêu')));
  const html = await against('mụctiêu', 0);
  check('.html cũng vẽ được', Math.abs(html.dx) <= 2 && Math.abs(html.dy) <= 2, html);
  await size('24');
  check('.html phóng to thì nét phóng theo', around(await against('mụctiêu', 0), html.wide), [await against('mụctiêu', 0), html]);
  await shot('but-chu-html');
  await size('18');

  // File dài
  await open('Sách dài');
  await press('Bút');
  await js(() => (document.querySelector('.scroll.read').scrollTop = 200_000));
  await sleep(300);
  // Chỉ đo phần app làm lúc nhả bút. Edge ẩn thỉnh thoảng giữ sự kiện chuột lại 1 đến 2 giây dù trang đang rảnh.
  await js(() => window.addEventListener('pointerup', () => { const t = performance.now(); setTimeout(() => (window.__took = performance.now() - t)); }, { capture: true, once: true }));
  await draw([[500, 400], [560, 430], [620, 400]]);
  const took = await until('nhả bút', () => window.__took);
  check(`file 6.000 đoạn: vẽ xong nét trong ${Math.round(took)} ms`, took < 400 && (await inks()).length === 1, took);
  const deep = (await inks())[0];
  check('nét nằm đúng chỗ vừa vẽ', Math.abs(deep.x - 500) <= 2 && Math.abs(deep.y - 400) <= 2, deep);
  const quote = (await calls('stroke_add')).at(-1).anchor.quote;
  check('đoạn giống nhau thì lấy dài hơn để phân biệt', quote.length > 40, quote);

  // Mở lại, rồi sửa file
  await open('Ghi chú');
  check('mở lại thì đủ nét, đúng chỗ, bút đã cất', (await inks()).length === 5 && Math.abs((await against('volume', 4)).dx) <= 2 && (await js(() => !document.querySelector('.ink-bar'))), await inks());
  await open('Trang web');
  text = TEXT.replace('<h1', `${P(100, 'Đoạn mới chèn ở đầu. '.repeat(20))}\n<h1`).replace('khi xóa container', 'khi xoá đi').replace('Một câu ngắn có chữ gạchchân ở đây.', 'Câu khác hẳn.');
  await open('Ghi chú');
  await until('nét', () => document.querySelectorAll('.text-ink path').length > 0);
  const moved = await inks();
  const red = moved.findIndex((s) => s.color === 'red');
  check('chèn chữ ở trên, sửa gần đó thì nét vẫn quanh chữ', Math.abs((await against('volume', red)).dx) <= 2 && Math.abs((await against('volume', red)).dy) <= 2, moved);
  check('chữ không còn thì nét không hiện', !moved.some((s) => s.color === 'blue'), moved);
  await press('Bút');
  await until('câu báo', () => /nét không hiện vì chữ/.test(document.querySelector('.toast')?.textContent ?? ''));
  check('cầm bút thì nói có nét không hiện', true);

  check('không xin gì từ mạng', outside.length === 0, outside);
  check('CSP không chặn gì, không có lỗi trong trang', (await js(() => window.__blocked.length)) === 0 && problems.length === 0, [await js(() => window.__blocked), problems]);
} catch (e) {
  check(e.stack, false);
  await shot('but-chu-loi');
} finally {
  await app.finish();
}
