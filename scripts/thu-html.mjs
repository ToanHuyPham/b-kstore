/**
 * Kiểm Đọc HTML (US-17) và ảnh trong .zip (US-12) trên Edge chạy ẩn, với CSP thật. Không mở cửa sổ, không cần Rust.
 * Chạy: npm run build, rồi node scripts/thu-html.mjs [thư mục lưu ảnh chụp]
 *
 * Bản đọc giả cố ý chứa script và địa chỉ mạng như thể lớp lọc của Rust đã lọt, để kiểm hai lớp còn lại.
 * Lớp lọc của Rust có test riêng, và chạy cùng app thật trong scripts/thu-app-that.mjs.
 */
import { openApp } from './edge-an.mjs';

let at = 0;
const p = (text) => {
  const html = `<p data-sourcepos="${at}-${at + text.length}">${text}</p>`;
  at += text.length;
  return html;
};
const PAGE = `<html class="goc" lang="vi"><head></head><body class="trang" onload="top.__hacked = 'onload'">
<style>@import url("https://b.vn/a.css"); @font-face{font-family:X;src:url("https://b.vn/x.woff2")}
  html,body{height:100%} body.trang{margin:0;font-family:X,Arial;background:#fdf6e3}
  .hero{height:100vh;background:url("view:anh/nen.png") #274} .goc .do{color:rgb(200,0,0)} .xa{background:url(https://b.vn/css.png)}
  .tuyet-doi{position:absolute;top:9000px;height:50px} .an{display:none}</style>
<style media="print">.do{color:rgb(1,2,3)}</style>
<div class="hero"><p id="chu" class="do" style="font-size:31px;background-image:url(&quot;https://b.vn/inline.png&quot;)">Chữ đỏ</p></div>
<script>top.__hacked = 'script'</script><p id="bay" onclick="top.__hacked = 1">bấm</p><a id="js" href="javascript:top.__hacked=2">js</a>
<iframe src="https://b.vn/khung"></iframe><img src="https://b.vn/theo-doi.png"><div class="xa">xa</div>
<img id="trong" src="view:anh/so%20do.png"><img src="missing:images/thieu.png" alt="Sơ đồ"><svg width="20" height="20"><rect width="20" height="20" fill="green"/></svg>
${Array.from({ length: 60 }, (_, i) => p(`Đoạn ${i + 1}. ${'Docker đóng gói app. '.repeat(20)}`)).join('')}
<div class="tuyet-doi">cuối cùng</div></body></html>`;
const WIDE = `<html><head></head><body><style>.trom{background:url("http://bookdoc.localhost/view/1/anh/nen.png")} .rong{width:1700px;background:linear-gradient(90deg,#fff,#28c)}</style><div class="rong">${p('Trang rộng cố định. '.repeat(40))}</div>
<div class="trom">trộm</div><details><summary id="mo">Mở</summary><div style="height:3000px">dài</div></details></body></html>`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');

const asked = [];
const app = await openApp({
  docs: [
    { id: 1, title: 'Trang lạ', kind: 'html', had_script: true },
    { id: 2, title: 'Trang rộng', kind: 'html' },
  ],
  bookdoc: (url) => {
    asked.push(url.pathname);
    if (url.pathname.endsWith('index.html')) return { type: 'text/html; charset=utf-8', body: url.pathname.startsWith('/view/1/') ? PAGE : WIDE };
    return { type: 'image/png', body: PNG };
  },
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, centerOf, click } = app;
const inner = (fn) => js(`() => { const d = document.querySelector('iframe').contentDocument; return (${fn})(d, document.querySelector('iframe')); }`);
const visible = () => until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
const atTop = () =>
  js(() => {
    const f = document.querySelector('iframe');
    const y = document.querySelector('.scroll.read').getBoundingClientRect().top - f.getBoundingClientRect().top;
    return [...f.contentDocument.querySelectorAll('p[data-sourcepos]')].findLast((e) => e.getBoundingClientRect().top <= y + 1)?.textContent.slice(0, 9);
  });

try {
  await until('lưới Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await visible();
  await sleep(500);
  await shot('html');

  check('có dòng báo script đã bị tắt', await js(() => document.querySelector('main').textContent.includes('Tài liệu này có script đã bị tắt. Biểu đồ động và nút bấm có thể không hoạt động.')));
  const look = await inner((d) => {
    const s = d.defaultView.getComputedStyle(d.querySelector('#chu'));
    const hero = d.defaultView.getComputedStyle(d.querySelector('.hero')).backgroundImage;
    return { color: s.color, size: s.fontSize, page: d.defaultView.getComputedStyle(d.body).backgroundColor, hero, wait: d.querySelectorAll('[data-bookstore-style]').length };
  });
  check('màu, cỡ chữ, nền của file được giữ; CSS chỉ dành cho máy in không áp dụng', look.color === 'rgb(200, 0, 0)' && look.size === '31px' && look.page === 'rgb(253, 246, 227)' && look.wait === 0, look);
  check('ảnh nền trong .zip được nạp', look.hero.includes('/view/1/anh/nen.png') && asked.includes('/view/1/anh/nen.png'), [look.hero, asked]);
  check('nền của <body> lan ra cả trang như trên trình duyệt', await inner((d) => d.defaultView.getComputedStyle(d.documentElement).backgroundColor === 'rgba(0, 0, 0, 0)'));
  check('ảnh trong .zip hiện ra', await inner((d) => d.querySelector('#trong').naturalWidth === 10));
  check('chỗ thiếu ảnh là khung trống có tên ảnh', await inner((d) => [...d.querySelectorAll('.no-image')].some((b) => b.textContent === 'Sơ đồThiếu ảnh: images/thieu.png')));

  const size = await js(() => {
    const f = document.querySelector('iframe');
    const area = document.querySelector('.scroll.read');
    return { hero: f.contentDocument.querySelector('.hero').offsetHeight, area: area.clientHeight, frame: f.offsetHeight };
  });
  check('100vh là chiều cao vùng đọc, không phải cả bài', Math.abs(size.hero - size.area) <= 1, size);
  check('khung cao tới hết phần đặt vị trí tuyệt đối', size.frame >= 9050 && size.frame < 9100 + size.area, size);
  await sleep(500);
  check('khung không tự cao dần lên', (await js(() => document.querySelector('iframe').offsetHeight)) === size.frame);

  await click(await centerOf('#bay', true));
  await click(await centerOf('#js', true));
  await sleep(300);
  check('script, onload, onclick, javascript: không chạy', (await js(() => window.__hacked ?? null)) === null);
  check('không xin gì từ mạng, kể cả từ CSS', outside.length === 0, outside);

  await js(() => void (document.querySelector('.scroll.read').scrollTop = 4000));
  await sleep(2600);
  const left = await atTop();
  await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
  check('đổi cỡ cửa sổ vẫn ở đúng đoạn', !!left && (await atTop()) === left, [left, await atTop()]);
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
  await sleep(300);

  const measure = () =>
    js(() => {
      const f = document.querySelector('iframe');
      const d = f.contentDocument;
      return { text: d.querySelector('#chu').getBoundingClientRect().height, hero: d.querySelector('.hero').getBoundingClientRect().height, area: document.querySelector('.scroll.read').clientHeight, frame: f.offsetHeight, end: Math.max(d.querySelector('.tuyet-doi').getBoundingClientRect().bottom, d.body.getBoundingClientRect().bottom, [...d.querySelectorAll('p')].at(-1).getBoundingClientRect().bottom) };
    });
  const pick = async (label) => {
    await js(() => document.querySelector('[aria-label="Cỡ chữ, sáng tối"]').click());
    await until('hộp Cài đặt', () => !!document.querySelector('[role="dialog"]'));
    await js((l) => [...document.querySelectorAll('[role="dialog"] label')].find((x) => x.textContent.trim() === l).click(), label);
    await sleep(400);
    await js(() => [...document.querySelectorAll('[role="dialog"] button')].at(-1).click());
    await sleep(400);
  };
  const normal = await measure();
  const place = await atTop();
  await pick('24');
  const big = await measure();
  check('cỡ chữ 24 thì HTML phóng theo cùng tỉ lệ 24/18', Math.abs(big.text / normal.text - 24 / 18) < 0.03, [normal, big]);
  check('phóng to mà 100vh vẫn là vùng đọc, khung vẫn tới hết bài', Math.abs(big.hero - big.area) <= 2 && big.frame >= Math.floor(big.end) && big.frame < big.end + 40, big);
  check('đổi cỡ chữ vẫn ở đúng đoạn', (await atTop()) === place, [place, await atTop()]);
  await pick('18');

  asked.length = 0;
  await js(() => [...document.querySelectorAll('.doc-ends button')].at(-1).click());
  await until('Trang rộng', () => document.querySelector('iframe')?.title === 'Trang rộng' && document.querySelector('iframe').style.visibility === 'visible');
  await sleep(500);
  await shot('html-rong');
  const wide = await js(() => {
    const area = document.querySelector('.scroll.read');
    area.scrollLeft = 5000;
    return { left: area.scrollLeft, frame: document.querySelector('iframe').offsetWidth, note: document.querySelector('main').textContent.includes('script đã bị tắt') };
  });
  check('trang cố định bề rộng thì kéo ngang được', wide.left > 500 && wide.frame >= 1700, wide);
  check('file không có script thì không báo', !wide.note);
  const heights = [];
  for (let i = 0; i < 3; i++) {
    heights.push(await js(() => document.querySelector('iframe').offsetHeight));
    await inner((d) => d.querySelector('#mo').click());
    await sleep(300);
  }
  check('mở <details> thì khung cao thêm, đóng thì thấp lại', heights[1] > heights[0] + 2900 && heights[2] === heights[0], heights);
  check('CSP chặn ảnh của Tài liệu khác', !asked.includes('/view/1/anh/nen.png'), asked);

  await js(() => document.querySelector('[aria-label="Cỡ chữ, sáng tối"]').click());
  await until('hộp Cài đặt', () => !!document.querySelector('[role="dialog"]'));
  await js(() => [...document.querySelectorAll('[role="dialog"] label')].find((l) => l.textContent.includes('Tối')).click());
  await sleep(400);
  check('giao diện Tối thì HTML vẫn giữ màu của file', await inner((d, f) => getComputedStyle(f).backgroundColor === 'rgb(255, 255, 255)' && d.defaultView.getComputedStyle(d.body).color === 'rgb(0, 0, 0)'));
  check('không có lỗi script nào của app', problems.length === 0, problems);
} catch (e) {
  check(`chạy hết: ${e.stack}`, false);
}
await app.finish();
