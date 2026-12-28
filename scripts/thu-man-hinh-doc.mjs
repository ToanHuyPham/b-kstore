/**
 * Kiểm màn hình Đọc trên trình duyệt thật: Edge chạy ẩn, cùng nhân với WebView2. Không mở cửa sổ, không cần Rust.
 * Chạy: npm run build, rồi node scripts/thu-man-hinh-doc.mjs [thư mục lưu ảnh chụp]
 *
 * Bản đọc giả cố ý chứa script, onclick… như thể lớp lọc của Rust đã lọt, để kiểm hai lớp còn lại.
 */
import { openApp } from './edge-an.mjs';

// Bản đọc dài: 80 đoạn, mỗi đoạn một câu có số để biết đang ở đâu.
let at = 0;
const block = (tag, text, inner = text) => {
  const html = `<${tag} data-sourcepos="${at}-${at + text.length}">${inner}</${tag}>`;
  at += text.length + 2;
  return html;
};
const words = 'Docker đóng gói app cùng mọi thứ nó cần thành một image, chạy ở máy nào cũng như nhau. '.repeat(4);
const MD = [
  block('h1', '# Cài đặt'),
  block('p', 'link', '<a id="ra" href="https://a.vn/x">ra mạng</a> <a id="nhay" href="#cuoi">nhảy</a> <a id="la" href="file:///C:/a.exe">lạ</a>'),
  '<script>top.__hacked = "script"</script><p onclick="top.__hacked = 1" id="bay">bấm thử</p><img src="x" onerror="top.__hacked = 2">',
  '<iframe src="https://b.vn/khung"></iframe><img src="https://b.vn/theo-doi.png"><style>@import "https://b.vn/a.css";</style>',
  '<form action="https://b.vn/gui"><button id="gui">Gửi</button></form><a id="top" href="https://b.vn/top" target="_top">top</a>',
  ...Array.from({ length: 80 }, (_, i) => block('p', `Đoạn ${i + 1}. ${words}`)),
  '<h2 id="cuoi">Phần cuối</h2>',
  '<table><tr>' + '<td>một ô bảng khá rộng</td>'.repeat(20) + '</tr></table>',
  `<table id="long"><tr><td><p>Ô ngoài</p></td><td><table id="rong"><tr><td></td></tr></table><table id="trong"><tr><td><p>${words}</p></td></tr></table></td></tr></table>`,
].join('\n');
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="2000"><script>top.__hacked = "svg"</script><rect width="3000" height="2000" fill="#1f5c4a"/></svg>';

const app = await openApp({
  docs: [
    { id: 1, title: 'Tóm tắt', kind: 'md' },
    { id: 2, title: 'Sơ đồ', kind: 'image' },
  ],
  bookdoc: (url) =>
    url.pathname.startsWith('/view/') ? { type: 'text/html; charset=utf-8', body: MD } : { type: 'image/svg+xml', body: SVG },
  shots: process.argv[2],
});
const { APP, outside, problems, send, js, sleep, until, check, shot, centerOf, mouse, click, key, calls } = app;

/** Đoạn đang ở đầu màn hình, và đã đi được mấy phần của đoạn. */
const topBlock = () =>
  js(() => {
    const frame = document.querySelector('iframe');
    const y = document.querySelector('.scroll.read').getBoundingClientRect().top - frame.getBoundingClientRect().top;
    const el = [...frame.contentDocument.querySelectorAll('[data-sourcepos]')].findLast((e) => e.getBoundingClientRect().top <= y + 1);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { text: el.textContent.slice(0, 9), part: (y - r.top) / r.height };
  });
const openFirst = async () => {
  await until('lưới Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelector('.doc-row').click());
  await until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  await js(() => document.querySelector('iframe').contentDocument.fonts.ready.then(() => true));
  await sleep(200);
};
const near = (a, b) => a && b && a.text === b.text && Math.abs(a.part - b.part) < 0.06;

try {
  await openFirst();
const nested = await js(() => {
  const at = (id) => document.querySelector('iframe').contentDocument.getElementById(id);
  const [outer, inner] = [at('long'), at('trong')];
  const gap = inner.closest('td').getBoundingClientRect().bottom - inner.getBoundingClientRect().bottom;
  return { over: outer.scrollWidth - outer.clientWidth, empty: at('rong').getBoundingClientRect().height, gap };
});
check('bảng lồng trong bảng thì xuống dòng, không tràn ngang, bảng rỗng không hiện', nested.over <= 1 && nested.empty === 0 && nested.gap < 12, nested);
  await shot('doc-sang');

  const look = await js(() => {
    const d = document.querySelector('iframe').contentDocument;
    const s = getComputedStyle(d.documentElement);
    const frame = document.querySelector('iframe');
    return { font: s.fontFamily, size: s.fontSize, loaded: d.fonts.check('18px "Literata Variable"') && d.fonts.size > 0, frame: frame.offsetHeight, inner: d.body.offsetHeight };
  });
  check('Khung đọc có CSS và font của app', look.font.includes('Literata') && look.size === '18px' && look.loaded, look);
  check('khung cao đúng bằng nội dung, chỉ có một thanh cuộn', Math.abs(look.frame - look.inner) <= 1, look);

  // Lớp chặn thứ hai và thứ ba
  await js(() => {
    const d = document.querySelector('iframe').contentDocument;
    d.querySelector('#bay').click();
    d.querySelector('#gui').click();
  });
  await click(await centerOf('#top', true));
  await sleep(300);
  check('script, onclick, onerror trong Tài liệu không chạy', (await js(() => window.__hacked ?? null)) === null);
  check('link target=_top không đổi trang của app', (await js(() => location.href)).startsWith(APP));
  check('Tài liệu không xin gì từ mạng', outside.length === 0, outside);

  // Link
  const link = await centerOf('#ra', true);
  await mouse('mouseMoved', link);
  check('rê chuột vào link thì thấy địa chỉ thật', (await until('địa chỉ link', () => document.querySelector('.link-at')?.textContent)) === 'https://a.vn/x');
  await click(link);
  await sleep(200);
  check('bấm link thì gọi link_open, khung vẫn ở nguyên', (await calls('link_open')).some((a) => a.url === 'https://a.vn/x') && (await js(() => !!document.querySelector('iframe').contentDocument?.querySelector('#cuoi'))));
  await click(await centerOf('#nhay', true));
  await sleep(200);
  check('link trong bài cuộn tới đúng chỗ', await js(() => {
    const f = document.querySelector('iframe');
    const y = f.getBoundingClientRect().top + f.contentDocument.querySelector('#cuoi').getBoundingClientRect().top;
    return y > 0 && y < innerHeight;
  }));

  // Cuộn bằng chuột và phím khi con trỏ nằm trong Khung đọc
  await js(() => (document.querySelector('.scroll.read').scrollTop = 0));
  await mouse('mouseWheel', { x: 640, y: 400 }, { deltaX: 0, deltaY: 3000 });
  await until('cuộn theo con lăn', () => document.querySelector('.scroll.read').scrollTop > 1000);
  await sleep(500);
  const wheel = await js(() => document.querySelector('.scroll.read').scrollTop);
  check('lăn chuột trên chữ thì cuộn', wheel > 1000, wheel);
  await click({ x: 640, y: 400 });
  await key('PageDown', 34);
  await sleep(700);
  check('Page Down cuộn được khi vừa bấm vào chữ', (await js(() => document.querySelector('.scroll.read').scrollTop)) > wheel + 200);

  // Chỗ đang đọc
  await js(() => (document.querySelector('.scroll.read').scrollTop = 6000));
  const before = await topBlock();
  await sleep(1900);
  const pos = (await calls('reading_save')).at(-1)?.position?.char_offset;
  check('ghi Chỗ đang đọc trong 2 giây', pos > 0, pos);
  // Ẩn, hiện cột trái: cột giữa rộng ra, vẫn đứng ở đoạn đang đọc
  const layout = () =>
    js(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const [center, toggle, crumb, info] = ['.center', '.side-toggle', '.crumb', '.info'].map(box);
      return { side: box('.side').width, left: center.left, center: center.width, info: info.width, right: info.right, gap: crumb.left - toggle.right, toggle: toggle.left };
    });
  const shown = await layout();
  await shot('cot-trai-hien');
  await click(await centerOf('.side-toggle'));
  await sleep(500);
  const hidden = await layout();
  check('ẩn cột trái thì cột giữa rộng ra, cột phải giữ nguyên, nút không đè lên chữ', shown.side === 256 && hidden.side === 0 && hidden.left === 0 && hidden.center === shown.center + 256 && hidden.info === 256 && hidden.right === 1280 && hidden.gap >= 0 && hidden.toggle >= 0, [shown, hidden]);
  check('ẩn cột trái vẫn đứng ở đoạn đang đọc', near(before, await topBlock()), [before, await topBlock()]);
  await shot('cot-trai-an');
  await click({ x: 640, y: 400 });
  await key('\\', 220, 2);
  await sleep(500);
  check('Ctrl + \\ bấm trong Khung đọc thì cột trái hiện lại, chỉ đổi một lần', (await layout()).side === 256 && (await calls('settings_update')).length === 2, await layout());
  await click(await centerOf('.side-toggle'));
  await sleep(300);
  await js(() => document.querySelector('[aria-label="Cỡ chữ, sáng tối"]').click());
  await until('hộp Cài đặt', () => !!document.querySelector('[role=dialog]'));
  await js(() => [...document.querySelectorAll('input[name=font]')].at(-1).click());
  await sleep(500);
  check('đổi cỡ chữ 18 thành 24 vẫn đứng ở đoạn đang đọc', near(before, await topBlock()), [before, await topBlock()]);
  await js(() => document.querySelectorAll('input[name=theme]')[1].click());
  await sleep(300);
  const dark = await js(() => [getComputedStyle(document.body).color, getComputedStyle(document.querySelector('iframe').contentDocument.documentElement).backgroundColor]);
  check('đổi sang Tối thì app và Khung đọc cùng đổi', dark[0] === 'rgb(237, 230, 220)' && dark[1] === 'rgb(34, 31, 27)', dark);
  await shot('cai-dat-toi');
  await send('Page.reload');
  await openFirst();
  check('đóng app, mở lại với cỡ chữ mới thì về đúng đoạn', near(before, await topBlock()), [before, await topBlock()]);
  check('đóng app, mở lại thì cột trái vẫn ẩn', (await layout()).side === 0, await layout());
  await click(await centerOf('.side-toggle'));
  await sleep(300);
  await shot('doc-toi-24');
  const saves = (await calls('reading_save')).length;
  await sleep(1500);
  check('chỉ mở ra, không cuộn thì không ghi lại vị trí', (await calls('reading_save')).length === saves);
  await send('Emulation.setDeviceMetricsOverride', { width: 760, height: 820, deviceScaleFactor: 1, mobile: false });
  await until('cột phải ẩn đi', () => !document.querySelector('.info'));
  await sleep(500);
  check('thu hẹp cửa sổ vẫn đứng ở đoạn đang đọc', near(before, await topBlock()), [before, await topBlock()]);
  const narrow = await js(() => ({ side: getComputedStyle(document.querySelector('.side')).display, info: !!document.querySelector('.info'), over: document.documentElement.scrollWidth > innerWidth }));
  check('cửa sổ hẹp ẩn hai cột bên, không tràn ngang', narrow.side === 'none' && !narrow.info && !narrow.over, narrow);
  await shot('doc-hep');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });

  // Sang ảnh bằng phím, lúc con trỏ nằm trong Khung đọc
  await click({ x: 640, y: 400 });
  await key('ArrowRight', 39, 2);
  await until('ảnh', () => document.querySelector('.image-pane img')?.complete);
  await sleep(200);
  const fit = await js(() => {
    const i = document.querySelector('.image-pane img').getBoundingClientRect();
    const p = document.querySelector('.image-pane').getBoundingClientRect();
    return { w: i.width, h: i.height, pw: p.width, ph: p.height };
  });
  check('Ctrl + → từ trong Khung đọc sang ảnh, ảnh vừa khung và không méo', fit.w <= fit.pw + 1 && fit.h <= fit.ph + 1 && Math.abs(fit.w / fit.h - 1.5) < 0.02, fit);
  await shot('anh');
  await click(await centerOf('.image-pane'));
  await sleep(200);
  const pane = () => js(() => ({ w: document.querySelector('.image-pane img').offsetWidth, x: document.querySelector('.image-pane').scrollLeft }));
  const big = await pane();
  await mouse('mousePressed', { x: 700, y: 300 }, { button: 'left', clickCount: 1 });
  await mouse('mouseMoved', { x: 500, y: 300 }, { button: 'left', buttons: 1 });
  await mouse('mouseReleased', { x: 500, y: 300 }, { button: 'left', clickCount: 1 });
  const dragged = await pane();
  check('bấm vào ảnh thì đúng kích thước thật, kéo thì di chuyển', big.w === 3000 && dragged.w === 3000 && dragged.x > big.x + 150, [big, dragged]);
  await click({ x: 600, y: 300 });
  await sleep(200);
  check('bấm lần nữa thì về vừa khung', (await pane()).w < 1280, await pane());
  check('script trong SVG không chạy', (await js(() => window.__hacked ?? null)) === null);
  await sleep(3200);
  check('ở cuối đủ 3 giây thì ảnh thành Đã đọc', (await js(() => JSON.parse(sessionStorage.st).status[2])) === 'done');
  check('không có lỗi nào trong trang', problems.length === 0, problems);
} finally {
  await app.finish();
}
