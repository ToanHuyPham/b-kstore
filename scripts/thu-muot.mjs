/**
 * Kiểm độ mượt khi chuyển màn hình trên Edge chạy ẩn: không chớp trống, bài không nhảy chữ lúc vừa hiện, về đúng chỗ đã cuộn, mục lục sáng theo phần đang đọc,
 * chữ tiếng Việt ở dòng một hàng không bị cắt, Windows tắt hiệu ứng thì app cũng tắt.
 * Chạy: npm run build, rồi node scripts/thu-muot.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

let at = 0;
const block = (tag, text) => {
  const html = `<${tag} data-sourcepos="${at}-${at + text.length}">${text}</${tag}>`;
  at += text.length + 2;
  return html;
};
const words = 'Docker đóng gói app cùng mọi thứ nó cần thành một image, chạy ở máy nào cũng như nhau. '.repeat(3);
const LONG = Array.from({ length: 400 }, (_, i) => (i % 10 ? block('p', `Đoạn ${i}. ${words}`) : block('h2', `Phần ${i / 10 + 1}`))).join('\n');

const app = await openApp({
  docs: Array.from({ length: 40 }, (_, i) => ({ id: i + 1, title: `Tiếng Nhật, tập ${i + 1}`, kind: 'md' })),
  bookdoc: () => ({ type: 'text/html; charset=utf-8', body: LONG }),
  shots: process.argv[2],
  // 40 Sách. Mỗi command trả lời chậm 40 ms, để màn hình nào chớp trống thì thấy rõ.
  fake: () => {
    const wait = (v) => new Promise((r) => setTimeout(() => r(v), 40));
    const book = (id) => ({
      id, title: `Tiếng Nhật ${id}`, description: '', cover_hash: null, cover_color: '#1F4E79', tags: [{ id: 1, name: 'Học' }], document_count: 40, done_count: 5,
      created_at: '', last_read_at: null, last_document_id: null,
      sections: [{ id: 5, title: 'Cơ bản', documents: Array.from({ length: 40 }, (_, i) => ({ id: i + 1, title: `Tiếng Nhật, tập ${i + 1}`, kind: 'md', status: 'unread', page_count: null, has_text: true })) }],
    });
    return {
      books_list: () => wait(Array.from({ length: 40 }, (_, i) => book(i + 1))),
      book_get: (_st, a) => wait(book(a.book_id)),
      home_get: () => wait({ continue_reading: null, drafts: [] }),
      tags_list: () => wait([{ id: 1, name: 'Học', book_count: 40 }]),
    };
  },
});
const { outside, problems, send, js, sleep, until, check, shot } = app;

/** Bấm `selector`, đếm số khung hình cột giữa không có Sách hay Tài liệu nào, tới khi có `ready`. */
const blanks = (selector, ready) =>
  js(async (s, r) => {
    let blank = 0;
    document.querySelector(s).click();
    for (let i = 0; i < 300; i++) {
      await new Promise(requestAnimationFrame);
      if (!document.querySelector('.center :is(.book-card, .doc-row)')) blank++;
      if (document.querySelector(r)) return blank;
    }
    return 'không thấy';
  }, selector, ready);
const scrollTo = async (top) => {
  await js((t) => (document.querySelector('.scroll').scrollTop = t), top);
  await sleep(120);
};
const top = () => js(() => document.querySelector('.scroll').scrollTop);
const BOOK = '.center li:nth-child(8) .book-card';
const HOME = '.crumb button';

try {
  await until('lưới Sách', () => document.querySelectorAll('.book-card').length > 30);
  await until('cột trái', () => document.querySelectorAll('.side .bk').length === 40);
  const thin = await js(() =>
    ['.side .row > span', '.book-card .card-tags', '.now strong'].flatMap((s) => [...document.querySelectorAll(s)].slice(0, 1)).filter((e) => {
      const c = getComputedStyle(e);
      return parseFloat(c.lineHeight) < 1.39 * parseFloat(c.fontSize);
    }).map((e) => e.className || e.textContent));
  check('chữ một hàng đủ cao, không cắt dấu nặng và đuôi chữ g', thin.length === 0, thin);
  check('màn hình chính không có thanh trên thừa', await js(() => getComputedStyle(document.querySelector('.top')).display === 'none'));
  await shot('muot-home');

  await scrollTo(600);
  check('mở Sách: không khung hình nào trống', (await blanks(BOOK, '.doc-row')) === 0);
  check('Sách mở từ đầu', (await top()) === 0, await top());
  await scrollTo(500);
  const heights = await js(async () => {
    const seen = [];
    document.querySelectorAll('.doc-row')[20].click();
    for (const t0 = performance.now(); performance.now() - t0 < 1500; await new Promise((r) => setTimeout(r, 4))) {
      const f = document.querySelector('iframe');
      if (f?.style.visibility === 'visible' && seen.at(-1) !== f.style.height) seen.push(f.style.height);
    }
    return seen;
  });
  check('bài hiện ra với font của app ngay, không dàn lại lần hai', heights.length === 1, heights);
  await sleep(400);

  // Mục lục trong bài
  const here = () => js(() => [...document.querySelectorAll('.toc [aria-current]')].map((b) => b.textContent).join());
  check('mục lục sáng phần đầu', (await here()) === 'Phần 1', await here());
  await js(() => {
    const [box, frame] = [document.querySelector('.scroll'), document.querySelector('iframe')];
    const h = frame.contentDocument.querySelectorAll('h2')[29];
    box.scrollTop += frame.getBoundingClientRect().top + h.getBoundingClientRect().top - box.getBoundingClientRect().top - 20;
  });
  await sleep(200);
  check('cuộn tới phần 30 thì mục lục sáng phần 30', (await here()) === 'Phần 30', await here());
  check('phần đó nằm trong khung mục lục, cột phải đứng yên', await js(() => {
    const [b, t] = [document.querySelector('.toc [aria-current]'), document.querySelector('.toc')].map((e) => e.getBoundingClientRect());
    return b.top >= t.top - 1 && b.bottom <= t.bottom + 1 && document.querySelector('.info').scrollTop === 0;
  }));
  await shot('muot-doc');

  await js((s) => document.querySelector(s).click(), HOME);
  await until('về Sách', () => !!document.querySelector('.doc-row'));
  await sleep(100);
  check('đọc xong về Sách thì đứng đúng chỗ cũ', (await top()) === 500, await top());
  check('về màn hình chính: không khung hình nào trống', (await blanks(HOME, '.book-card')) === 0);
  await sleep(100);
  check('màn hình chính đứng đúng chỗ cũ', (await top()) === 600, await top());

  const slow = () => js(() => Math.max(...[...document.querySelectorAll('.wrap, .toast, .dlg, .overlay')].map((e) => parseFloat(getComputedStyle(e).animationDuration))));
  check('hiệu ứng ngắn hơn 0,2 giây', (await slow()) > 0 && (await slow()) < 0.2, await slow());
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  check('Windows tắt hiệu ứng thì app cũng tắt', (await slow()) < 0.001, await slow());
  check('không lỗi JS, không xin gì từ mạng', problems.length === 0 && outside.length === 0, [problems, outside]);
} finally {
  await app.finish();
}
