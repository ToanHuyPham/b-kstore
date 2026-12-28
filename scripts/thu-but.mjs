/**
 * Kiểm Bút khi đọc trên Edge chạy ẩn (US-49): vẽ, tẩy, Hoàn tác, phóng to, cuộn đi rồi về, mở lại, cửa sổ hẹp.
 * Chạy: npm run build, rồi node scripts/thu-but.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';
import { samplePdf } from './mau-pdf.mjs';

const pdf = samplePdf();
const app = await openApp({
  docs: [
    { id: 3, title: 'Handbook', kind: 'pdf', page_count: 12 },
    { id: 4, title: 'Báo cáo', kind: 'word', page_count: 12, modes: ['flow', 'layout'], office_app: 'word' },
  ],
  bookdoc: (url, req) => {
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (!m) return { type: 'text/html; charset=utf-8', body: '<p data-sourcepos="0-3">Chữ</p>' };
    const begin = Number(m[1]);
    const end = Math.min(m[2] ? Number(m[2]) + 1 : Infinity, pdf.length, begin + 8 * 1024 * 1024);
    const headers = { 'Content-Range': `bytes ${begin}-${end - 1}/${pdf.length}`, 'Accept-Ranges': 'bytes', 'Access-Control-Expose-Headers': 'Content-Range' };
    return { status: 206, type: 'application/pdf', headers, body: pdf.subarray(begin, end) };
  },
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, key, mouse, calls } = app;

const box = (n = 1) =>
  js((i) => {
    const r = document.querySelectorAll('.pdf-page')[i - 1].getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }, n);
/** Kéo qua các điểm [x, y], tính theo phần của Trang 1. */
const draw = async (points, n = 1) => {
  const b = await box(n);
  const at = ([x, y]) => ({ x: b.x + x * b.w, y: b.y + y * b.w });
  await mouse('mouseMoved', at(points[0]));
  await mouse('mousePressed', at(points[0]), { button: 'left', clickCount: 1 });
  for (const p of points.slice(1)) await mouse('mouseMoved', at(p), { button: 'left', buttons: 1 });
  await mouse('mouseReleased', at(points.at(-1)), { button: 'left', clickCount: 1 });
  await sleep(60);
};
const circle = Array.from({ length: 41 }, (_, i) => [0.3 + 0.18 * Math.cos((i / 40) * 6.4), 0.13 + 0.06 * Math.sin((i / 40) * 6.4)]);
const count = (n = 1) => js((i) => document.querySelectorAll('.pdf-page')[i - 1].querySelectorAll('.ink path').length, n);
const press = (label) => js((l) => [...document.querySelectorAll('.top button, .ink-bar button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === l).click(), label);
const ready = (title) => until(title, (t) => document.querySelector('.crumb')?.textContent.includes(t) && !!document.querySelector('.pdf-page .textLayer span'), title);
const fits = () => js(() => [...document.querySelectorAll('.top *, .ink-bar, .ink-bar *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < 0); }).map((e) => e.className || e.tagName));
/** Khung của nét đầu trên Trang 1, theo phần của Trang. */
const place = () =>
  js(() => {
    const p = document.querySelector('.pdf-page').getBoundingClientRect();
    const r = document.querySelector('.pdf-page .ink path').getBoundingClientRect();
    return [(r.left - p.left) / p.width, (r.top - p.top) / p.width, r.width / p.width].map((v) => Math.round(v * 100) / 100);
  });

try {
  await until('Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await ready('Handbook');
  await sleep(300);

  const before = await box();
  await press('Bút');
  await until('thanh bút', () => !!document.querySelector('.ink-bar'));
  check('bật bút thì Trang đứng yên', JSON.stringify(await box()) === JSON.stringify(before));
  await draw(circle);
  check('khoanh được một nét', (await count()) === 1, await count());
  const sent = (await calls('stroke_add'))[0];
  check('gửi đúng Trang, màu, số nguyên trong Trang', sent.page_no === 1 && sent.color === 'red' && sent.points.every((v) => Number.isInteger(v) && v >= 0 && v <= 10_000), sent);
  check('đã bỏ bớt điểm thừa', sent.points.length <= 84, sent.points.length);
  const at = await place();
  check('nét nằm đúng chỗ vừa kéo', Math.abs(at[0] - 0.12) < 0.02 && Math.abs(at[1] - 0.07) < 0.02 && Math.abs(at[2] - 0.36) < 0.02, at);
  check('vẽ lên chữ thì không bôi đen, không hiện hộp tô', await js(() => getSelection().isCollapsed && !document.querySelector('.hl-popup')));

  await press('Bút dạ vàng');
  await draw([[0.1, 0.24], [0.5, 0.24]]);
  await press('Bút xanh dương');
  await draw([[0.1, 0.3], [0.45, 0.3], [0.42, 0.28]]);
  await draw([[0.7, 0.5]]);
  await draw([[0.9, 0.5], [1.4, 0.5]]);
  const over = await js(() => { const [b, p] = [document.querySelector('.scroll.read'), document.querySelector('.pdf-page').getBoundingClientRect()]; return ((b.getBoundingClientRect().left + b.clientWidth - p.left) / p.width) * 10_000; });
  check('nét kéo ra khỏi Trang thì vẽ tiếp tới mép vùng đọc', over > 10_000 && Math.abs(Math.max(...(await calls('stroke_add')).at(-1).points) - over) <= 1, [over, (await calls('stroke_add')).at(-1)]);
  check('có năm nét, chấm một cái cũng được', (await count()) === 5, await count());
  await shot('but-ve');

  await press('Tẩy');
  await draw([[0.7, 0.42], [0.7, 0.58], [0.95, 0.58], [0.95, 0.42]]);
  await sleep(100);
  const left = await count();
  check('kéo tẩy qua nét nào thì xóa nét đó', left === 3, left);
  await key('z', 90, 2);
  await sleep(100);
  check('Ctrl + Z lấy lại cả hai nét vừa tẩy', (await count()) === 5, await count());
  await key('z', 90, 2);
  await sleep(100);
  check('Ctrl + Z nữa thì bỏ nét vẽ sau cùng', (await count()) === 4, await count());

  // Đang cầm bút vẫn cuộn được bằng con lăn
  await mouse('mouseWheel', { x: 600, y: 500 }, { deltaX: 0, deltaY: 9000 });
  await until('cuộn xa', () => document.querySelector('.pdf-page .ink') === null);
  check('cuộn xa thì bỏ hình cả nét', (await count()) === 0);
  check('thanh bút vẫn ở trên đầu', await js(() => document.querySelector('.ink-bar').getBoundingClientRect().top < 140));
  await js(() => (document.querySelector('.scroll.read').scrollTop = 0));
  await until('vẽ lại', () => document.querySelectorAll('.pdf-page .ink path').length === 4);
  check('cuộn về thì nét còn đó', true);

  await key('Escape', 27);
  await until('cất bút', () => !document.querySelector('.ink-bar'));
  await js(() => [...document.querySelectorAll('.top button')].find((b) => b.getAttribute('aria-label') === 'Phóng to').click());
  await sleep(700);
  const zoomed = await place();
  check('phóng to thì nét đi theo Trang', zoomed.every((v, i) => Math.abs(v - at[i]) <= 0.01), [at, zoomed]);
  await shot('but-phong-to');
  await js(() => document.querySelector('.fit').click());
  await sleep(500);
  const b = await box();
  await mouse('mousePressed', { x: b.x + 0.12 * b.w, y: b.y + 0.15 * b.w }, { button: 'left', clickCount: 1 });
  await mouse('mouseReleased', { x: b.x + 0.12 * b.w, y: b.y + 0.15 * b.w }, { button: 'left', clickCount: 1 });
  check('cất bút rồi thì bấm không vẽ nữa', (await count()) === 4);

  // Mở lại
  await key('ArrowRight', 39, 2);
  await until('Dễ đọc', () => document.querySelector('.crumb')?.textContent.includes('Báo cáo') && document.querySelector('iframe')?.style.visibility === 'visible');
  await press('Bút');
  const flow = await js(() => { const r = document.querySelector('iframe').getBoundingClientRect(); return { x: r.left + 60, y: r.top + 40 }; });
  await mouse('mousePressed', flow, { button: 'left', clickCount: 1 });
  await mouse('mouseMoved', { x: flow.x + 50, y: flow.y + 10 }, { button: 'left', buttons: 1 });
  await mouse('mouseReleased', { x: flow.x + 50, y: flow.y + 10 }, { button: 'left', clickCount: 1 });
  await sleep(100);
  check('Word ở Dễ đọc thì vẽ lên chữ', (await calls('stroke_add')).at(-1).anchor?.quote === 'Chữ' && (await js(() => document.querySelectorAll('.text-ink path').length)) === 1, (await calls('stroke_add')).at(-1));
  await js(() => [...document.querySelectorAll('.modes button')].find((b) => b.textContent === 'Đúng bố cục').click());
  await ready('Báo cáo');
  await sleep(300);
  check('Đúng bố cục không có nét vẽ ở Dễ đọc hay ở Tài liệu khác', (await count()) === 0);
  for (const width of [900, 480]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 700, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
    await press('Bút');
    await until('thanh bút', () => !!document.querySelector('.ink-bar'));
    check(`Word ${width} px: thanh trên và thanh bút không tràn`, (await fits()).length === 0, await fits());
    await shot(`but-${width}`);
    await press('Xong');
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
  await press('Bút');
  await draw([[0.2, 0.2], [0.6, 0.2]]);
  check('Word ở Đúng bố cục cũng vẽ được', (await calls('stroke_add')).at(-1).document_id === 4);
  await key('ArrowLeft', 37, 2);
  await ready('Handbook');
  await until('nét đã lưu', () => document.querySelectorAll('.pdf-page .ink path').length === 4);
  check('mở lại thì đủ nét, bút đã cất', await js(() => !document.querySelector('.ink-bar')));
  await shot('but-mo-lai');

  check('không xin gì từ mạng', outside.length === 0, outside);
  check('không có lỗi trong trang', problems.length === 0, problems);
} catch (e) {
  check(e.stack, false);
  await shot('but-loi');
} finally {
  await app.finish();
}
