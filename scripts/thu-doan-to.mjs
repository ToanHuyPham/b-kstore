/**
 * Kiểm Đoạn tô trên Edge chạy ẩn (US-48): bôi đen bằng chuột, tô, ghi chú, đổi màu, bỏ tô, danh sách của Sách;
 * với file chữ, .html và PDF.
 * Chạy: npm run build, rồi node scripts/thu-doan-to.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';
import { samplePdf } from './mau-pdf.mjs';

const P = (at, text) => `<p data-sourcepos="${at}-${at + 200}">${text}</p>`;
const TEXT = Array.from({ length: 40 }, (_, i) => P(i * 1000, `Đoạn ${i + 1}. Docker <strong>đóng gói</strong> app cùng mọi thứ nó cần. <em>Câu giống nhau ở mọi đoạn.</em>`)).join('\n');
const HTML = `<html><head><style>p{font-size:20px}</style></head><body>${TEXT}</body></html>`;
const pdf = samplePdf();
const saved = [{ id: 70, position: { char_offset: 20_100 }, quote: 'Câu giống nhau ở mọi đoạn.', color: 'pink', note: 'Xem lại', is_lost: false }];

const app = await openApp({
  docs: [
    { id: 1, title: 'Tóm tắt', kind: 'md', highlights: saved },
    { id: 2, title: 'Trang web', kind: 'html' },
    { id: 3, title: 'Handbook', kind: 'pdf', page_count: 12 },
  ],
  bookdoc: (url, req) => {
    if (url.pathname.startsWith('/view/')) return { type: 'text/html; charset=utf-8', body: url.pathname.includes('2') ? HTML : TEXT };
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (!m) return { status: 416, body: '{}' };
    const begin = Number(m[1]);
    const end = Math.min(m[2] ? Number(m[2]) + 1 : Infinity, pdf.length, begin + 8 * 1024 * 1024);
    const headers = { 'Content-Range': `bytes ${begin}-${end - 1}/${pdf.length}`, 'Accept-Ranges': 'bytes', 'Access-Control-Expose-Headers': 'Content-Range' };
    return { status: 206, type: 'application/pdf', headers, body: pdf.subarray(begin, end) };
  },
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, key, click, mouse, calls } = app;

/** Chữ đang được tô, theo màu, trong Khung đọc hay lớp chữ PDF. */
const painted = () =>
  js(() => {
    const win = document.querySelector('iframe')?.contentWindow ?? window;
    return Object.fromEntries(['yellow', 'green', 'blue', 'pink', 'note'].map((c) => [c, [...(win.CSS.highlights.get(`hl-${c}`) ?? [])].map((r) => r.toString().replace(/\s+/g, ' ').trim())]).filter(([, l]) => l.length));
  });
/** Khung chữ của `text` trong đoạn thứ `n`, theo cửa sổ. */
const boxOf = (selector, text) =>
  js((s, t) => {
    const frame = document.querySelector('iframe');
    const doc = frame?.contentDocument ?? document;
    const o = frame?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const el = doc.querySelector(s);
    const w = doc.createTreeWalker(el, 4);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const i = n.data.indexOf(t);
      if (i < 0) continue;
      const r = doc.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + t.length);
      const b = r.getBoundingClientRect();
      return { left: o.left + b.left, right: o.left + b.right, y: o.top + b.top + b.height / 2 };
    }
    return null;
  }, selector, text);
/** Kéo chuột từ đầu `from` tới cuối `to`. */
const drag = async (selector, from, to) => {
  const a = await boxOf(selector, from);
  const b = await boxOf(selector, to);
  await mouse('mouseMoved', { x: a.left + 1, y: a.y });
  await mouse('mousePressed', { x: a.left + 1, y: a.y }, { button: 'left', clickCount: 1 });
  await mouse('mouseMoved', { x: (a.left + b.right) / 2, y: b.y }, { button: 'left', buttons: 1 });
  await mouse('mouseMoved', { x: b.right - 1, y: b.y }, { button: 'left', buttons: 1 });
  await mouse('mouseReleased', { x: b.right - 1, y: b.y }, { button: 'left', clickCount: 1 });
};
const popup = () => until('hộp tô', () => !!document.querySelector('.hl-popup'));
const closed = () => until('hộp đóng', () => !document.querySelector('.hl-popup'));
const press = (label) => js((l) => [...document.querySelectorAll('.hl-popup button, .hl-list button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent).startsWith(l)).click(), label);
const inside = () =>
  js(() => {
    const r = document.querySelector('.hl-popup').getBoundingClientRect();
    return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  });
const reader = () => until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  await until('Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await reader();
  await sleep(500);
  const at = await js(() => {
    const r = [...document.querySelector('iframe').contentWindow.CSS.highlights.get('hl-pink')][0];
    return r?.startContainer.parentElement.closest('p').textContent.slice(0, 8);
  });
  check('mở ra là vẽ lại, trong 40 chỗ giống nhau lấy đúng đoạn đã tô', at === 'Đoạn 21.', at);
  check('Đoạn tô có ghi chú thì gạch chân', (await painted()).note?.length === 1, await painted());

  await drag('p:nth-of-type(3)', 'Docker', 'app cùng');
  await popup();
  check('hộp nằm trong cửa sổ', await inside());
  await shot('to-hop');
  await press('Tô xanh lá');
  await until('đã tô', () => document.querySelectorAll('.hl-list li').length === 2);
  check('tô đúng chữ vừa bôi đen, qua cả chữ đậm', same((await painted()).green, ['Docker đóng gói app cùng']), await painted());
  const add = (await calls('highlight_add'))[0];
  check('gửi đúng chữ và vị trí trong đoạn', add.quote === 'Docker đóng gói app cùng' && add.position.char_offset > 2000 && add.position.char_offset < 2100 && add.color === 'green', add);
  check('tô xong thì hết bôi đen, hộp đóng', await js(() => document.querySelector('iframe').contentDocument.getSelection().isCollapsed && !document.querySelector('.hl-popup')));

  // Bấm vào Đoạn tô: ghi chú, đổi màu
  const word = await boxOf('p:nth-of-type(3)', 'Docker');
  await click({ x: word.left + 10, y: word.y });
  await until('ô ghi chú', () => !!document.querySelector('.hl-popup textarea'));
  await js(() => document.querySelector('.hl-popup textarea').focus());
  await send('Input.insertText', { text: 'Ý chính của bài' });
  await shot('to-ghi-chu');
  check('hộp ghi chú nằm trong cửa sổ', await inside());
  await key('Escape', 27);
  await closed();
  await until('ghi chú đã lưu', () => document.querySelector('.hl-list')?.innerText.includes('Ý chính của bài'));
  check('Esc thì đóng hộp và lưu ghi chú', same((await calls('highlight_update')).at(-1), { ...(await calls('highlight_update')).at(-1), color: null, note: 'Ý chính của bài' }));
  await click({ x: word.left + 10, y: word.y });
  await popup();
  await press('Tô xanh dương');
  await until('đổi màu', () => [...(document.querySelector('iframe').contentWindow.CSS.highlights.get('hl-blue') ?? [])].length === 1);
  check('đổi màu thì chỉ còn màu mới', !(await painted()).green, await painted());
  await click({ x: 700, y: 780 });
  await closed();
  check('bấm chữ không tô thì đóng hộp', true);

  // Qua hai đoạn, và nút Ghi chú khi chưa tô
  await drag('p:nth-of-type(5)', 'Câu giống', 'Câu giống');
  await popup();
  await press('Ghi chú');
  await until('ô ghi chú có bàn phím', () => document.activeElement?.matches('.hl-popup textarea'));
  check('bấm Ghi chú thì tô luôn bằng màu dùng gần nhất', (await calls('highlight_add')).at(-1).color === 'blue', (await calls('highlight_add')).at(-1));
  await press('Bỏ tô');
  await until('câu báo', () => document.querySelector('.toast')?.textContent.includes('Đã bỏ tô.'));
  check('bỏ tô thì hết vẽ', (await painted()).blue.length === 1, await painted());
  const top = await boxOf('p:nth-of-type(6)', 'Đoạn 6');
  const down = await boxOf('p:nth-of-type(7)', 'Đoạn 7');
  await mouse('mousePressed', { x: top.left + 1, y: top.y }, { button: 'left', clickCount: 1 });
  await mouse('mouseMoved', { x: down.right - 1, y: down.y }, { button: 'left', buttons: 1 });
  await mouse('mouseReleased', { x: down.right - 1, y: down.y }, { button: 'left', clickCount: 1 });
  await popup();
  await key('h', 72, 2);
  await closed();
  const two = (await calls('highlight_add')).at(-1).quote;
  check('tô qua hai đoạn: giữa hai đoạn có dấu cách', two.includes('mọi đoạn. Đoạn 7'), two);
  check('không lỗi khi phím tắt', (await painted()).blue.length === 2, await painted());

  // Đổi cỡ cửa sổ thì vẫn đúng chỗ (vẽ theo chữ)
  await js(() => document.querySelector('.hl-list .hl.pink').click());
  await sleep(300);
  const y = await js(() => {
    const f = document.querySelector('iframe');
    const r = [...f.contentWindow.CSS.highlights.get('hl-pink')][0].getBoundingClientRect();
    return Math.round(f.getBoundingClientRect().top + r.top - document.querySelector('.scroll.read').getBoundingClientRect().top);
  });
  check('bấm trong danh sách thì tới đúng đoạn', y > -40 && y < 300, y);
  await shot('to-danh-sach');

  // .html
  await key('ArrowRight', 39, 2);
  await until('html', () => document.querySelector('.crumb')?.textContent.includes('Trang web') && document.querySelector('iframe')?.style.visibility === 'visible');
  await sleep(400);
  await drag('p:nth-of-type(2)', 'Docker', 'app cùng');
  await popup();
  await press('Tô vàng');
  await until('đã tô', () => document.querySelectorAll('.hl-list li').length === 1);
  check('.html tô được', same((await painted()).yellow, ['Docker đóng gói app cùng']), await painted());
  await shot('to-html');

  // PDF
  await key('ArrowRight', 39, 2);
  await until('PDF', () => document.querySelector('.crumb')?.textContent.includes('Handbook') && !!document.querySelector('.pdf-page .textLayer span'));
  await sleep(500);
  await drag('.pdf-page .textLayer', 'Trang so 1', 'Trang so 1');
  await popup();
  await shot('to-pdf-hop');
  await press('Tô vàng');
  await until('đã tô', () => document.querySelectorAll('.hl-list li').length === 1);
  const onPage = (await calls('highlight_add')).at(-1);
  check('PDF: gửi Trang và độ cao', onPage.position.page_no === 1 && onPage.position.ratio > 0 && onPage.position.ratio < 0.2 && onPage.quote.startsWith('Trang so'), onPage);
  check('PDF: vẽ trên lớp chữ', (await painted()).yellow?.[0]?.startsWith('Trang so'), await painted());
  await shot('to-pdf');
  await js(() => (document.querySelector('.scroll.read').scrollTop = 6000));
  await until('bỏ hình Trang 1', () => !document.querySelector('.pdf-page:first-child .textLayer'));
  check('cuộn xa thì thôi vẽ', !(await painted()).yellow, await painted());
  await js(() => document.querySelector('.hl-list .mark').click());
  await until('vẽ lại', () => [...(CSS.highlights.get('hl-yellow') ?? [])].length === 1);
  check('bấm trong danh sách thì về đúng Trang và vẽ lại', (await js(() => document.querySelector('.page-box input').value)) === '1');

  // Cả Sách
  await js(() => [...document.querySelectorAll('.info button')].find((b) => b.textContent === 'Đoạn tô của cả Sách').click());
  await until('danh sách', () => document.querySelectorAll('.part .hl-list').length === 3);
  await sleep(200);
  await shot('to-ca-sach');
  await js(() => document.querySelector('.hl-list .hl.pink').click());
  await reader();
  await sleep(500);
  const seen = await js(() => {
    const f = document.querySelector('iframe');
    const r = [...f.contentWindow.CSS.highlights.get('hl-pink')][0].getBoundingClientRect();
    return Math.round(f.getBoundingClientRect().top + r.top);
  });
  check('mở từ danh sách của Sách thì Đoạn tô nằm trong màn hình', seen > 60 && seen < 700, seen);

  // Cửa sổ hẹp, nền tối: danh sách nằm trong hộp Bookmark, hộp tô không tràn
  await send('Emulation.setDeviceMetricsOverride', { width: 480, height: 700, deviceScaleFactor: 1, mobile: false });
  await js(() => (document.documentElement.dataset.theme = 'dark'));
  await sleep(400);
  await js(() => (document.querySelector('.scroll.read').scrollTop = 0));
  await sleep(200);
  await drag('p:nth-of-type(2)', 'Docker', 'Docker');
  await popup();
  await press('Ghi chú');
  await until('ô ghi chú', () => !!document.querySelector('.hl-popup textarea'));
  check('480 px: hộp nằm trong cửa sổ', await inside());
  await shot('to-hep');
  await key('Escape', 27);
  await js(() => document.querySelector('.top [aria-label="Bookmark"]').click());
  await until('danh sách trong hộp', () => !!document.querySelector('.dlg .hl-list'));
  const wide = await js(() => [...document.querySelectorAll('.dlg *')].filter((e) => e.getBoundingClientRect().right > innerWidth).length);
  check('480 px: danh sách trong hộp không tràn', wide === 0, wide);
  await shot('to-hep-hop');

  check('không xin gì từ mạng', outside.length === 0, outside);
  check('không có lỗi trong trang', problems.length === 0, problems);
} catch (e) {
  check(e.stack, false);
  await shot('to-loi');
} finally {
  await app.finish();
}
