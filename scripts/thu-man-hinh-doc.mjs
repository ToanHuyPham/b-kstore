/**
 * Kiểm màn hình Đọc trên trình duyệt thật: Edge chạy ẩn, cùng nhân với WebView2. Không mở cửa sổ, không cần Rust.
 * Chạy: npm run build, rồi node scripts/thu-man-hinh-doc.mjs [thư mục lưu ảnh chụp]
 *
 * Trang chạy với đúng CSP của bản phát hành (tauri.conf.json). Command và bookdoc:// là giả, nằm trong file này.
 * Bản đọc giả cố ý chứa script, onclick… như thể lớp lọc của Rust đã lọt, để kiểm hai lớp còn lại.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const shots = process.argv[2];
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
if (!EDGE) throw new Error('Không thấy Edge');
if (!existsSync(join(DIST, 'index.html'))) throw new Error('Chưa có dist/, hãy chạy npm run build');

const csp = Object.entries(JSON.parse(readFileSync(join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')).app.security.csp)
  .map(([k, v]) => `${k} ${v}`)
  .join('; ');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname);
  const file = join(DIST, path === '\\' || path === '/' ? 'index.html' : path);
  if (!file.startsWith(DIST) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': csp });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}`;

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
].join('\n');
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="2000"><script>top.__hacked = "svg"</script><rect width="3000" height="2000" fill="#1f5c4a"/></svg>';

/** Chạy trong trang trước mọi script: thay cầu nối của Tauri bằng Rust giả giữ dữ liệu ở sessionStorage. */
function fakeTauri() {
  if (window !== window.top) return;
  const load = () => JSON.parse(sessionStorage.st ?? 'null') ?? { settings: { books_sort: 'recent', theme: 'light', font_size: 18 }, pos: {}, status: {}, calls: [] };
  const save = (st) => (sessionStorage.st = JSON.stringify(st));
  const docs = [
    { id: 1, title: 'Tóm tắt', kind: 'md' },
    { id: 2, title: 'Sơ đồ', kind: 'image' },
  ];
  const book = (st) => ({
    id: 1, title: 'Học Docker', description: '', cover_hash: null, cover_color: '#1F4E79', tags: [], document_count: 2, done_count: 0,
    created_at: '', last_read_at: null, last_document_id: null,
    sections: [{ id: 5, title: 'Cơ bản', documents: docs.map((d) => ({ ...d, status: st.status[d.id] ?? 'unread', page_count: null })) }],
  });
  const near = (d) => (d ? { id: d.id, title: d.title } : null);
  const handlers = {
    app_state: () => ({ screen: 'home', library_path: 'C:\\BookStore' }),
    window_backdrop: () => 'solid',
    home_get: () => ({ continue_reading: null }),
    settings_get: (st) => st.settings,
    settings_update: (st, a) => (st.settings = { ...st.settings, ...a.changes }),
    books_list: (st) => [book(st)],
    book_get: book,
    tags_list: () => [],
    document_open: (st, a) => {
      const i = docs.findIndex((d) => d.id === a.document_id);
      st.status[a.document_id] ??= 'reading';
      return {
        ...docs[i], book_id: 1, book_title: 'Học Docker', section_title: 'Cơ bản', revision_id: docs[i].id, file_name: 'a', page_count: null,
        size_bytes: 1000, added_at: '2026-12-25T00:00:00Z', status: st.status[a.document_id], position: st.pos[a.document_id] ?? {},
        previous: near(docs[i - 1]), next: near(docs[i + 1]), damaged: false,
      };
    },
    reading_save: (st, a) => {
      if (a.position) st.pos[a.document_id] = a.position;
      if (a.finished) st.status[a.document_id] = 'done';
      return st.status[a.document_id];
    },
    link_open: () => null,
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback: () => 0,
    convertFileSrc: (path, protocol) => `http://${protocol}.localhost/${path}`,
    invoke: async (command, args) => {
      if (command.startsWith('plugin:')) return 0;
      const st = load();
      const result = handlers[command](st, args ?? {});
      st.calls.push([command, args]);
      save(st);
      return result;
    },
  };
}

const profile = mkdtempSync(join(tmpdir(), 'bookstore-edge-'));
const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1280,820', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const browserUrl = await new Promise((resolve, reject) => {
  let log = '';
  edge.stderr.on('data', (d) => {
    log += d;
    const m = /ws:\/\/\S+/.exec(log);
    if (m) resolve(m[0]);
  });
  setTimeout(() => reject(new Error(`Edge không mở được: ${log}`)), 20000).unref();
});
const pages = await (await fetch(`http://${new URL(browserUrl).host}/json`)).json();
const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let nextId = 1;
const waiting = new Map();
/** Địa chỉ trang đã xin, trừ app và bookdoc: phải rỗng. */
const outside = [];
const problems = [];
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
ws.onmessage = async ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) {
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    return m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result);
  }
  if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = m.params;
  const url = new URL(request.url);
  if (url.origin === APP) return void send('Fetch.continueRequest', { requestId });
  if (url.host !== 'bookdoc.localhost') {
    if (/^https?:/.test(request.url)) outside.push(request.url);
    return void send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  }
  const [type, body] = url.pathname.startsWith('/view/') ? ['text/html; charset=utf-8', MD] : ['image/svg+xml', SVG];
  void send('Fetch.fulfillRequest', {
    requestId,
    responseCode: 200,
    responseHeaders: [{ name: 'Content-Type', value: type }, { name: 'Access-Control-Allow-Origin', value: APP }],
    body: Buffer.from(body).toString('base64'),
  });
};

const js = async (fn, ...args) => {
  const expression = `(${fn})(...${JSON.stringify(args)})`;
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ...args) => {
  for (let i = 0; i < 60; i++) {
    const v = await js(fn, ...args);
    if (v) return v;
    await sleep(100);
  }
  throw new Error(`Chờ mãi không thấy: ${what}`);
};
let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'SAI '} ${name}${ok ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};
const shot = async (name) => {
  if (!shots) return;
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(shots, `${name}.png`), Buffer.from(data, 'base64'));
};
/** Tọa độ giữa một phần tử, trong cửa sổ. `inFrame` là nằm trong Khung đọc. */
const centerOf = (selector, inFrame = false) =>
  js((s, f) => {
    const frame = document.querySelector('iframe');
    const r = (f ? frame.contentDocument : document).querySelector(s).getBoundingClientRect();
    const o = f ? frame.getBoundingClientRect() : { left: 0, top: 0 };
    return { x: o.left + r.left + Math.min(r.width / 2, 20), y: o.top + r.top + r.height / 2 };
  }, selector, inFrame);
const mouse = (type, p, extra = {}) => send('Input.dispatchMouseEvent', { type, ...p, ...extra });
const click = async (p) => {
  await mouse('mouseMoved', p);
  await mouse('mousePressed', p, { button: 'left', clickCount: 1 });
  await mouse('mouseReleased', p, { button: 'left', clickCount: 1 });
};
const key = async (k, code, modifiers = 0) => {
  const base = { key: k, code: k, windowsVirtualKeyCode: code, modifiers };
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
};
const byText = (text) => js((t) => [...document.querySelectorAll('main button')].find((b) => b.textContent.includes(t)).click(), text);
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
const calls = (command) => js((c) => JSON.parse(sessionStorage.st).calls.filter((x) => x[0] === c).map((x) => x[1]), command);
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
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${fakeTauri})()` });
  await send('Page.navigate', { url: APP });
  await openFirst();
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
  await sleep(700);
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
  ws.close();
  edge.kill();
  server.close();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
console.log(failed ? `\n${failed} chỗ sai.` : '\nĐạt hết.');
process.exit(failed ? 1 : 0);
