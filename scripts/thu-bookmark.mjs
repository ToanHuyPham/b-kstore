/**
 * Kiểm Bookmark trên Edge chạy ẩn (US-21): file chữ, Word hai chế độ xem, PDF, âm thanh, cửa sổ rộng và hẹp.
 * Chạy: npm run build, rồi node scripts/thu-bookmark.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';
import { silentMp3 } from './mau-am-thanh.mjs';
import { samplePdf } from './mau-pdf.mjs';

const SENTENCE = 'Docker đóng gói app cùng mọi thứ nó cần thành một image, chạy ở máy nào cũng như nhau. ';
const LONG = Array.from({ length: 60 }, (_, i) => {
  const at = i * 1000;
  return (i % 10 === 5 ? `<h2 data-sourcepos="${at - 40}-${at - 10}">Phần ${(i + 5) / 10}</h2>` : '') + `<p data-sourcepos="${at}-${at + 900}">Đoạn ${i + 1}. ${SENTENCE.repeat(4)}</p>`;
}).join('\n');
const pdf = samplePdf();
const mp3 = silentMp3(1500);

const app = await openApp({
  docs: [
    { id: 1, title: 'Tóm tắt', kind: 'md', bookmarks: [{ id: 9, position: { char_offset: 500 }, quote: 'Chữ không còn', note: 'Một ghi chú dài để xem dòng này có tràn ra ngoài cột phải hay không, khi người dùng viết khá nhiều chữ vào đây', is_lost: true }] },
    { id: 2, title: 'Báo cáo', kind: 'word', modes: ['flow', 'layout'], office_app: 'word' },
    { id: 3, title: 'Handbook', kind: 'pdf', page_count: 12 },
    { id: 4, title: 'Bài nghe', kind: 'audio' },
    { id: 5, title: 'Sau', kind: 'md' },
  ],
  bookdoc: (url, req) => {
    if (url.pathname.startsWith('/view/')) return { type: 'text/html; charset=utf-8', body: LONG };
    const file = url.pathname.endsWith('/4') ? mp3 : pdf;
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (!m) return { status: 416, body: '{}' };
    const begin = Number(m[1]);
    const end = Math.min(m[2] ? Number(m[2]) + 1 : Infinity, file.length, begin + 8 * 1024 * 1024);
    const headers = { 'Content-Range': `bytes ${begin}-${end - 1}/${file.length}`, 'Accept-Ranges': 'bytes', 'Access-Control-Expose-Headers': 'Content-Range' };
    return { status: 206, type: file === mp3 ? 'audio/mpeg' : 'application/pdf', headers, body: file.subarray(begin, end) };
  },
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, key, click, centerOf, calls } = app;

const size = (width, height = 800) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const scrollTo = async (top) => {
  await js((y) => void (document.querySelector('.scroll.read').scrollTop = y), top);
  await sleep(150);
};
const marks = () => js(() => [...document.querySelectorAll('.marks li')].map((li) => li.innerText.replace(/\s*\n\s*/g, ' | ').trim()));
const press = (selector) => js((s) => document.querySelector(s).click(), selector);
const type = (text) => send('Input.insertText', { text });
const noteOpen = () => until('ô ghi chú', () => document.activeElement?.getAttribute('aria-label') === 'Ghi chú của Bookmark');
/** Khối chữ đang ở mép trên của vùng cuộn, và cách mép bao nhiêu. */
const topText = () =>
  js(() => {
    const f = document.querySelector('iframe');
    const y = document.querySelector('.scroll.read').getBoundingClientRect().top - f.getBoundingClientRect().top;
    const el = [...f.contentDocument.querySelectorAll('[data-sourcepos]')].find((e) => e.getBoundingClientRect().bottom > y + 14);
    return { text: el.textContent.slice(0, 9).trim(), off: Math.round(el.getBoundingClientRect().top - y) };
  });
const fits = () => js(() => ['.top', '.crumb ~ *', '.dlg', '.dlg-body', '.info', '.marks'].flatMap((s) => [...document.querySelectorAll(s)].filter((el) => !el.closest('.crumb') && el.scrollWidth > el.clientWidth + 1).map((el) => `${s} ${el.className} ${el.scrollWidth}/${el.clientWidth}`)));
const reader = () => until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
const next = () => key('ArrowRight', 39, 2);

try {
  await until('Sách', () => !!document.querySelector('.book-card'));
  await press('.book-card');
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await press('.doc-row');
  await reader();
  await js(() => document.querySelector('iframe').contentDocument.fonts.ready.then(() => true));
  await sleep(300);

  // File chữ: đánh dấu, ghi chú, nhảy tới
  await scrollTo(3000);
  const first = await topText();
  await key('b', 66, 2);
  await noteOpen();
  await type('Compose mẫu');
  await shot('bookmark-ghi-chu');
  check('ô ghi chú không làm tràn cột phải', (await fits()).length === 0, await fits());
  await key('Enter', 13);
  await until('ghi chú đã lưu', () => document.querySelector('.marks')?.innerText.includes('Compose mẫu'));
  check('gõ xong thì bàn phím về vùng đọc', await js(() => document.activeElement === document.querySelector('.scroll.read')));
  await js(() => [...document.querySelectorAll('.toc button')].find((b) => b.textContent === 'Phần 3').click());
  await sleep(200);
  await js(() => document.querySelector('.mark-add').click());
  await noteOpen();
  await key('Escape', 27);
  const added = await calls('bookmark_add');
  // Đầu đề nằm ở 24.960–24.990, đoạn trước nó hết ở 24.900.
  check('bấm mục lục rồi đánh dấu thì trúng đầu đề, không phải đoạn trước', added[1].position.char_offset >= 24_960 && added[1].position.char_offset <= 24_990, added[1]);
  check('liệt kê từ đầu tới cuối, bản mất chỗ ở cuối', (await marks()).map((m) => m.split(' | ')[0].slice(0, 11)).join() === 'Compose mẫu,Chữ ở 24960'.slice(0, 11) + ',' + `Chữ ở ${added[1].position.char_offset}` + ',Một ghi chú', await marks());
  check('bản mất chỗ có dòng báo', (await marks())[2].endsWith('Không còn đúng vị trí'), await marks());
  check('cột phải không tràn', (await fits()).length === 0, await fits());
  await shot('bookmark-danh-sach');

  await scrollTo(100);
  await press('.marks li:nth-child(1) .mark');
  await sleep(300);
  const back = await topText();
  check('bấm vào thì về đúng đoạn', back.text === first.text && Math.abs(back.off - first.off) < 60, [first, back]);
  await key('b', 66, 2);
  await noteOpen();
  await key('Escape', 27);
  check('đánh dấu lại ngay chỗ vừa nhảy tới thì không thêm cái thứ hai', (await marks()).length === 3, await marks());
  await press('.marks li:nth-child(3) .mark');
  await until('câu báo', () => document.querySelector('.toast')?.textContent.includes('Bookmark này không còn đúng vị trí, nên mở ở đầu Tài liệu.'));
  check('bản mất chỗ thì mở đầu Tài liệu', (await js(() => document.querySelector('.scroll.read').scrollTop)) === 0);

  // Đang gõ trong Khung đọc cũng bấm được Ctrl + B
  await scrollTo(6000);
  await click(await centerOf('p:nth-of-type(20)', true).then(async (p) => ({ x: p.x, y: 400 })));
  await key('b', 66, 2);
  await noteOpen();
  await key('Escape', 27);
  check('bấm vào chữ rồi Ctrl + B vẫn đánh dấu', (await marks()).length === 4, await marks());

  // Xóa, Hoàn tác
  await press('.marks li:nth-child(1) .ib[title="Xóa Bookmark"]');
  await until('câu báo', () => document.querySelector('.toast')?.textContent.includes('Đã xóa Bookmark.'));
  check('đã xóa', (await marks()).length === 3);
  await shot('bookmark-xoa');
  await js(() => [...document.querySelectorAll('.toast button')].find((b) => b.textContent === 'Hoàn tác').click());
  await until('trở lại', () => document.querySelectorAll('.marks li').length === 4);
  check('Hoàn tác thì trở lại đúng thứ tự', (await marks())[0].startsWith('Compose mẫu'), await marks());

  // Cửa sổ hẹp: danh sách nằm trong hộp
  for (const width of [900, 480]) {
    await size(width);
    await sleep(300);
    check(`${width} px: thanh trên không tràn`, (await fits()).length === 0, await fits());
    await js(() => document.querySelector('.top [aria-label="Bookmark"]').click());
    await until('hộp Bookmark', () => !!document.querySelector('.dlg .marks'));
    check(`${width} px: hộp không tràn`, (await fits()).length === 0, await fits());
    await shot(`bookmark-${width}`);
    if (width === 900) {
      await press('.marks li:nth-child(1) .ib[title="Xóa Bookmark"]');
      await until('Hoàn tác trong hộp', () => !!document.querySelector('.dlg .toast'));
      await click(await centerOf('.dlg .toast button'));
      await until('trở lại', () => document.querySelectorAll('.marks li').length === 4);
      check('trong hộp cũng Hoàn tác được', true);
    }
    await key('Escape', 27);
    check(`${width} px: Esc đóng hộp`, await js(() => !document.querySelector('.dlg')));
  }
  await scrollTo(9000);
  await key('b', 66, 2);
  await noteOpen();
  await type('Từ cửa sổ hẹp');
  await key('Enter', 13);
  await until('đã lưu', () => document.querySelector('.dlg .marks')?.innerText.includes('Từ cửa sổ hẹp'));
  check('gõ xong trong hộp thì bàn phím ở lại hộp', await js(() => !!document.activeElement.closest('.dlg')));
  await key('Escape', 27);
  check('rồi Esc là đóng hộp', await js(() => !document.querySelector('.dlg')));
  await size(1280);

  // Word: Bookmark nhớ chế độ xem của nó
  await next();
  await until('Word', () => document.querySelector('.crumb')?.textContent.includes('Báo cáo') && document.querySelector('iframe')?.style.visibility === 'visible');
  await scrollTo(2500);
  const flow = await topText();
  await key('b', 66, 2);
  await noteOpen();
  await key('Escape', 27);
  const page = () => js(() => Number(document.querySelector('.page-box input')?.value));
  const mode = (name) => js((n) => [...document.querySelectorAll('.modes button')].find((b) => b.textContent === n).click(), name);
  await mode('Đúng bố cục');
  await until('PDF', () => document.querySelectorAll('.pdf-page').length === 12);
  await js(() => document.querySelector('.page-box input').focus());
  await type('6');
  await key('Enter', 13);
  await sleep(300);
  await key('b', 66, 2);
  await noteOpen();
  await key('Escape', 27);
  check('Word có Bookmark của cả hai chế độ', (await marks())[1] === 'Đúng bố cục, Trang 6', await marks());
  await press('.marks li:nth-child(1) .mark');
  await reader();
  await sleep(400);
  const again = await topText();
  check('Bookmark ở Dễ đọc: đổi chế độ rồi về đúng đoạn', again.text === flow.text && Math.abs(again.off - flow.off) < 60, [flow, again]);
  await press('.marks li:nth-child(2) .mark');
  await until('PDF', () => document.querySelectorAll('.pdf-page').length === 12);
  await sleep(300);
  check('Bookmark ở Đúng bố cục: đổi chế độ rồi về đúng Trang', (await page()) === 6, await page());
  for (const width of [900, 480]) {
    await size(width);
    await sleep(400);
    check(`Word ${width} px: thanh trên không tràn`, (await fits()).length === 0, await fits());
    await shot(`bookmark-word-${width}`);
  }
  await size(1280);

  // PDF: đúng chỗ trong Trang
  await next();
  await until('PDF', () => document.querySelector('.crumb')?.textContent.includes('Handbook') && document.querySelectorAll('.pdf-page').length === 12);
  await sleep(300);
  await scrollTo(5000);
  const top = await js(() => document.querySelector('.scroll.read').scrollTop);
  await key('b', 66, 2);
  await noteOpen();
  await key('Escape', 27);
  await scrollTo(0);
  await press('.marks .mark');
  await sleep(300);
  check('PDF về đúng chỗ trong Trang', Math.abs((await js(() => document.querySelector('.scroll.read').scrollTop)) - top) < 3, top);

  // Âm thanh: theo giây, không tự phát
  await next();
  await until('trình phát', () => document.querySelector('audio')?.readyState >= 2);
  await js(() => void (document.querySelector('audio').currentTime = 725));
  await sleep(400);
  await key('b', 66, 2);
  await noteOpen();
  await type('Chốt ngân sách');
  await key('Enter', 13);
  await until('đã lưu', () => document.querySelector('.marks')?.innerText.includes('Chốt ngân sách'));
  check('âm thanh đánh dấu theo giây', (await marks())[0] === 'Chốt ngân sách | 12:05', await marks());
  await js(() => void (document.querySelector('audio').currentTime = 3));
  await press('.marks .mark');
  await sleep(400);
  const sound = await js(() => ({ at: document.querySelector('audio').currentTime, paused: document.querySelector('audio').paused }));
  check('bấm vào thì về đúng giây, không tự phát', Math.abs(sound.at - 725) < 0.1 && sound.paused, sound);

  await js(() => void (document.documentElement.dataset.theme = 'dark'));
  await shot('bookmark-toi');
  check('không xin gì từ mạng, không lỗi trong trang', outside.length === 0 && problems.length === 0, [outside, problems]);
} catch (e) {
  check(e.stack, false, problems);
} finally {
  await app.finish();
}
