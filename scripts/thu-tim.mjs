/**
 * Kiểm hộp Tìm trên Edge chạy ẩn (US-24): Ctrl + K kể cả khi đang ở trong Khung đọc, mở đúng chỗ và tô từ khóa trong
 * file chữ, .html, PDF, Word hai chế độ xem và bảng tính; Chỗ đang đọc không đổi khi chỉ mở xem.
 * Chạy: npm run build, rồi node scripts/thu-tim.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';
import { samplePdf } from './mau-pdf.mjs';

const SENTENCE = 'Docker đóng gói app cùng mọi thứ nó cần thành một image, chạy ở máy nào cũng như nhau. ';
const LONG = Array.from({ length: 60 }, (_, i) => {
  const at = i * 1000;
  const extra = i === 40 ? `${SENTENCE.repeat(12)} Phần này nói về <b>Cấu</b> hình reverse proxy. ` : i === 12 ? 'Có hình nhưng không có từ kia. ' : '';
  return `<p data-sourcepos="${at}-${at + 900}">Đoạn ${i + 1}. ${extra}${SENTENCE.repeat(4)}</p>`;
}).join('\n');
const HTML = `<!doctype html><html><head><style>body{background:#fff;font:16px sans-serif}</style></head><body>${LONG}</body></html>`;
const pdf = samplePdf();

const app = await openApp({
  docs: [
    { id: 1, title: 'Tóm tắt', kind: 'md' },
    { id: 2, title: 'Báo cáo', kind: 'word', modes: ['flow', 'layout'], office_app: 'word' },
    { id: 3, title: 'Handbook', kind: 'pdf', page_count: 12 },
    { id: 4, title: 'Trang web', kind: 'html' },
    { id: 5, title: 'Kho', kind: 'sheet', page_count: 2, sheets: [{ name: 'Quý 1', rows: 40, widths: [12, 10], truncated: false }, { name: 'Quý 2', rows: 5000, widths: [14, 10, 10], truncated: false }] },
  ],
  bookdoc: (url, req) => {
    if (url.pathname.startsWith('/view/')) return { type: 'text/html; charset=utf-8', body: url.pathname.includes('/4') ? HTML : LONG };
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (!m) return { status: 416, body: '{}' };
    const begin = Number(m[1]);
    const end = Math.min(m[2] ? Number(m[2]) + 1 : Infinity, pdf.length, begin + 8 * 1024 * 1024);
    const headers = { 'Content-Range': `bytes ${begin}-${end - 1}/${pdf.length}`, 'Accept-Ranges': 'bytes', 'Access-Control-Expose-Headers': 'Content-Range' };
    return { status: 206, type: 'application/pdf', headers, body: pdf.subarray(begin, end) };
  },
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, key, click, calls } = app;

const size = (width, height = 800) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const found = (more) => ({
  type: 'document', book_id: 1, section_id: 5, document_id: 1, kind: 'md', title: 'Tóm tắt', place: 'Học Docker › Cơ bản',
  page_no: null, sheet: null, row: null, char_offset: null, snippet: [['Phần này nói về ', false], ['Cấu hình', true], [' reverse proxy…', false]], ...more,
});
const answer = (q, results) => js((q, r) => void ((window.__found ??= {})[q] = r), q, results);
const openBox = async () => {
  await key('k', 75, 2);
  await until('hộp Tìm', () => document.activeElement?.getAttribute('aria-label') === 'Từ khóa');
};
/** Gõ từ khóa rồi Enter ở kết quả đầu tiên. */
const find = async (q, result) => {
  await answer(q, [found(result)]);
  await openBox();
  await send('Input.insertText', { text: q });
  await until(`kết quả của ${q}`, (q) => document.querySelectorAll('.find-row').length === 1 && document.querySelector('.find-box input').value === q, q);
  await sleep(200);
  await key('Enter', 13);
  await until('hộp Tìm đóng', () => !document.querySelector('.find-dlg'));
};
/** Các chỗ đang tô, và chỗ đầu tiên của `word` cách mép trên vùng cuộn bao nhiêu. */
const painted = (word) =>
  js((word) => {
    const frame = document.querySelector('iframe');
    const marks = (frame?.contentWindow ?? window).CSS.highlights.get('find');
    const box = document.querySelector('.scroll.read').getBoundingClientRect();
    const off = frame ? frame.getBoundingClientRect().top : 0;
    const all = [...(marks ?? [])].map((r) => ({ text: r.toString(), top: Math.round(r.getBoundingClientRect().top + off - box.top) }));
    return { texts: all.map((r) => r.text), at: all.find((r) => r.text === word)?.top ?? null, height: Math.round(box.height) };
  }, word);
const shownWord = async (word) => {
  const p = await painted(word);
  return { ...p, ok: p.at !== null && p.at >= 0 && p.at < p.height - 20 };
};
const frameReady = () => until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');

try {
  await size(1280);
  await until('màn hình chính', () => !!document.querySelector('.find'));

  // Nhiều kết quả: cuộn để xem thêm, phím mũi tên, cửa sổ hẹp.
  await answer('docker', Array.from({ length: 120 }, (_, i) => found({ document_id: 1000 + i, title: `Bài số ${i + 1} có tên dài để xem dòng này có bị cắt gọn trong một dòng hay không, kể cả ở cửa sổ hẹp` })));
  await openBox();
  await send('Input.insertText', { text: 'docker' });
  await until('50 kết quả', () => document.querySelectorAll('.find-row').length === 50);
  await shot('tim');
  await js(() => void (document.querySelector('.find-list').scrollTop = 1e6));
  check('cuộn xuống thì hiện thêm', (await until('100 kết quả', () => document.querySelectorAll('.find-row').length >= 100)) === true);
  await key('ArrowDown', 40);
  await key('ArrowDown', 40);
  check('phím mũi tên đưa dòng đang chọn vào màn hình', await js(() => {
    const row = document.querySelector('.find-row[aria-selected="true"]');
    const [r, l] = [row, document.querySelector('.find-list')].map((e) => e.getBoundingClientRect());
    return row.id === 'find-2' && r.top >= l.top - 1 && r.bottom <= l.bottom + 1;
  }));
  await size(480);
  await sleep(150);
  check('cửa sổ hẹp không tràn ngang', await js(() => ['.find-dlg', '.find-list', '.find-box'].every((s) => { const e = document.querySelector(s); return e.scrollWidth <= e.clientWidth; })));
  await shot('tim-hep');
  await size(1280);
  await key('Escape', 27);
  check('Esc đóng hộp', await js(() => !document.querySelector('.find-dlg')));

  // File chữ: từ khóa nằm giữa một đoạn dài.
  await find('cau hinh', { char_offset: 40300 });
  await frameReady();
  await sleep(200);
  let p = await shownWord('Cấu');
  check('.md mở ra thấy từ khóa, chỉ tô đoạn có đủ từ', p.ok && p.texts.length === 2 && p.texts[1] === 'hình', p);
  await shot('md');
  await size(900);
  await sleep(300);
  check('đổi bề rộng cửa sổ thì vẫn thấy từ khóa', (await shownWord('Cấu')).ok, await painted('Cấu'));
  await size(1280);
  await sleep(300);
  check('chỉ mở xem thì chưa ghi Chỗ đang đọc', (await calls('reading_save')).every((c) => !c.position), await calls('reading_save'));

  // Đang ở trong Khung đọc vẫn mở được hộp Tìm, và mở lại đúng Tài liệu này ở chỗ khác.
  await click({ x: 620, y: 400 });
  check('đang bấm trong Khung đọc', (await js(() => document.activeElement?.tagName)) === 'IFRAME');
  await answer('doan 5', [found({ char_offset: 4000 })]);
  await openBox();
  check('mở lại thì còn từ khóa cũ, đã bôi sẵn', await js(() => { const i = document.activeElement; return i.value === 'cau hinh' && i.selectionStart === 0 && i.selectionEnd === i.value.length; }));
  await send('Input.insertText', { text: 'doan 5' });
  await until('kết quả', () => document.querySelectorAll('.find-row').length === 1);
  await sleep(200);
  await key('Enter', 13);
  await until('mở lại', () => (document.querySelector('iframe')?.contentWindow.CSS.highlights.get('find')?.size ?? 0) > 2);
  await sleep(200);
  p = await shownWord('Đoạn');
  check('đang đọc đúng Tài liệu đó thì tới chỗ mới', p.ok, p);

  // .html của người dùng, có CSS riêng.
  await find('hinh reverse', { document_id: 4, kind: 'html', char_offset: 40300 });
  await until('.html', () => document.querySelector('.paper.own iframe')?.style.visibility === 'visible');
  await sleep(200);
  p = await shownWord('hình reverse');
  const q = p.ok ? p : await shownWord('hình');
  check('.html mở ra thấy từ khóa', q.ok, q);
  await shot('html');

  // Bảng tính: dòng 3001 của sheet thứ hai.
  await find('3001', { document_id: 5, kind: 'sheet', page_no: 2, sheet: 'Quý 2', row: 3000 });
  await until('ô trong sheet', () => [...document.querySelectorAll('.sheet-row')].some((r) => r.innerText.includes('S2 dòng 3001')));
  await sleep(200);
  p = await shownWord('3001');
  check('bảng tính mở đúng sheet, đúng dòng, có tô', p.ok && (await js(() => document.querySelector('[role="tab"][aria-selected="true"]').textContent)) === 'Quý 2', p);
  await shot('sheet');

  // PDF: chữ ở nửa dưới Trang 8.
  await find('dong 19', { document_id: 3, kind: 'pdf', page_no: 8 });
  await until('chữ trên Trang 8', () => [...(CSS.highlights.get('find') ?? [])].some((r) => r.startContainer.data.includes('trang 8')));
  await sleep(400);
  p = await shownWord('Dong');
  const page = await js(() => document.querySelector('.page-box input').value);
  check('PDF mở đúng Trang, có tô', page === '8' && p.texts.includes('19'), { page, p });
  await shot('pdf');
  await js(() => document.querySelector('.tools [aria-label="Phóng to"]').click());
  await sleep(800);
  await find('dong 20', { document_id: 3, kind: 'pdf', page_no: 9 });
  await until('chữ trên Trang 9', () => [...(CSS.highlights.get('find') ?? [])].some((r) => r.startContainer.data.includes('trang 9')));
  await sleep(500);
  const low = await js(() => {
    const r = [...CSS.highlights.get('find')].find((x) => x.toString() === '20' && x.startContainer.data.includes('trang 9')).getBoundingClientRect();
    const box = document.querySelector('.scroll.read').getBoundingClientRect();
    return { top: r.top - box.top, height: box.height };
  });
  check('Trang cao hơn màn hình thì cuộn tới từ khóa', low.top > 0 && low.top < low.height - 10, low);
  await shot('pdf-to');
  // Bookmark không làm PDF nạp lại hay nhảy về chỗ lúc mở.
  await js(() => void (document.querySelector('.scroll.read').scrollTop = 200));
  await sleep(500);
  const before = await js(() => ({ y: document.querySelector('.scroll.read').scrollTop, c: (window.__canvas = document.querySelector('.pdf-page canvas')) && 1 }));
  await key('b', 66, 2);
  await sleep(600);
  const after = await js(() => ({ y: document.querySelector('.scroll.read').scrollTop, c: window.__canvas?.isConnected ? 1 : 0 }));
  check('đánh dấu Bookmark thì PDF đứng yên', JSON.stringify(before) === JSON.stringify(after), { before, after });
  await key('Escape', 27);

  // Word: chữ tìm thấy ở Dễ đọc, dù lần trước đang xem Đúng bố cục.
  await js(() => { const st = JSON.parse(sessionStorage.st); (st.view ??= {})[2] = 'layout'; sessionStorage.st = JSON.stringify(st); });
  await find('cau hinh', { document_id: 2, kind: 'word', char_offset: 40300 });
  await frameReady();
  await sleep(300);
  p = await shownWord('Cấu');
  check('Word đổi sang Dễ đọc và tới từ khóa', p.ok && (await js(() => JSON.parse(sessionStorage.st).view[2])) === 'flow', p);
  await js(() => document.querySelector('[aria-label="Đúng bố cục"]').click());
  await until('Đúng bố cục', () => !!document.querySelector('.pdf-page canvas'));
  check('đổi chế độ xem thì về đầu Tài liệu', (await js(() => document.querySelector('.page-box input').value)) === '1');
  await js(() => void (document.documentElement.dataset.theme = 'dark'));
  await openBox();
  await sleep(300);
  await shot('tim-toi');

  const blocked = await js(() => window.__blocked);
  check('không có lỗi, không gọi ra ngoài, CSP không chặn gì', !problems.length && !outside.length && !blocked.length, { problems, outside, blocked });
} catch (e) {
  await shot('loi');
  check(e.message, false);
}
await app.finish();
