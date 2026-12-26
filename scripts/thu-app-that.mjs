/**
 * Kiểm app thật (bookstore.exe, WebView2, Rust, SQLite) từ đầu tới cuối, qua cổng debug của WebView2.
 * Cấu hình, dữ liệu WebView2 và Thư viện đều nằm ở thư mục tạm, không đụng tới Thư viện thật.
 * Cửa sổ app có hiện lên. Đóng BookStore và đừng chạy khi đang chơi game.
 *
 *   npm run tauri build -- --no-bundle     (cần luôn dist/ của lần build đó)
 *   node scripts/thu-app-that.mjs <bookstore.exe> [PDF lớn để đo bộ nhớ]
 *
 * PDF lớn tạo bằng scripts/tao-pdf-thu.mjs (386 Trang).
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { crc32 } from 'node:zlib';
import { basename, join, resolve } from 'node:path';
import { silentMp3, tryPlay, unknownCodec } from './mau-am-thanh.mjs';

const EXE = resolve(process.argv[2] ?? '');
const BIG = process.argv[3] ? resolve(process.argv[3]) : null;
if (!process.argv[2] || !existsSync(EXE)) throw new Error('Thiếu đường dẫn tới bookstore.exe');
const running = execFileSync('tasklist', { encoding: 'utf8' });
if (/^bookstore\.exe/im.test(running)) throw new Error('BookStore đang mở. Hãy đóng app rồi chạy lại.');
if (/League of Legends/i.test(running)) throw new Error('Đang chơi game. Để lúc khác.');

const PORT = 9333;
const temp = mkdtempSync(join(tmpdir(), 'bookstore-that-'));
const library = join(temp, 'thu-vien');
const files = join(temp, 'file');
mkdirSync(files);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'SAI '} ${name}${ok ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};

/** Mở app, nối vào cửa sổ chính. */
async function open() {
  const app = spawn(EXE, {
    env: {
      ...process.env,
      APPDATA: temp,
      WEBVIEW2_USER_DATA_FOLDER: join(temp, 'webview2'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
    },
    stdio: 'ignore',
  });
  const exited = new Promise((r) => app.once('exit', r));
  let page;
  for (let i = 0; i < 150 && !page; i++) {
    await sleep(100);
    const pages = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => []);
    page = pages.find((p) => p.type === 'page' && p.url.startsWith('http://tauri.localhost'));
  }
  if (!page) throw new Error('Không nối được vào WebView2');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const waiting = new Map();
  const problems = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) waiting.get(m.id)(m);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description);
    else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push(m.params.entry.text);
  };
  const send = (method, params = {}) =>
    new Promise((r) => {
      waiting.set(++id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
  await send('Runtime.enable');
  await send('Log.enable');
  const js = async (fn, ...args) => {
    const { result } = await send('Runtime.evaluate', {
      expression: `(${fn})(...${JSON.stringify(args)})`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  /** Gọi command thật. Lỗi thì trả về `{error}`. */
  const invoke = (command, args = {}) =>
    js((c, a) => window.__TAURI_INTERNALS__.invoke(c, a).then((value) => ({ value }), (error) => ({ error })), command, args);
  const until = async (what, fn, ...args) => {
    for (let i = 0; i < 100; i++) {
      const v = await js(fn, ...args);
      if (v) return v;
      await sleep(100);
    }
    throw new Error(`Chờ mãi không thấy: ${what}`);
  };
  await until('app nạp xong', () => !!window.__TAURI_INTERNALS__?.invoke && !!document.querySelector('#root')?.childElementCount);
  /** Bấm nút đóng cửa sổ (WM_CLOSE). Trả về `true` khi app tắt trong 5 giây. */
  const close = async () => {
    try {
      execFileSync('taskkill', ['/PID', String(app.pid)], { stdio: 'ignore' });
    } catch {
      // Tiến trình con không nhận WM_CLOSE cũng báo lỗi, không sao.
    }
    return Promise.race([exited.then(() => true), sleep(5000).then(() => false)]);
  };
  return { app, send, js, invoke, until, close, problems };
}

/** Bộ nhớ riêng của bookstore.exe và mọi tiến trình WebView2 con, theo MB. Đúng cột Memory của Task Manager. */
function memory(pid) {
  const ask = (query) =>
    JSON.parse(
      execFileSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${query} | ConvertTo-Json -Compress`], {
        encoding: 'utf8',
        maxBuffer: 5e7,
      }),
    );
  const tree = ask(
    "Get-CimInstance Win32_Process -Filter \"Name='bookstore.exe' OR Name='msedgewebview2.exe'\" | Select-Object ProcessId, ParentProcessId, CommandLine",
  );
  const perf = ask('Get-CimInstance Win32_PerfRawData_PerfProc_Process | Select-Object IDProcess, WorkingSetPrivate');
  const ids = new Set([pid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of tree)
      if (ids.has(p.ParentProcessId) && !ids.has(p.ProcessId)) {
        ids.add(p.ProcessId);
        grew = true;
      }
  }
  const mb = new Map(perf.map((p) => [p.IDProcess, Number(p.WorkingSetPrivate) / 1024 / 1024]));
  const out = { total: 0 };
  let args = '';
  for (const p of tree) {
    if (!ids.has(p.ProcessId)) continue;
    const type = p.ProcessId === pid ? 'app' : (/--type=([\w-]+)/.exec(p.CommandLine ?? '')?.[1] ?? 'browser');
    if (type === 'browser') args = p.CommandLine;
    out[type] = Math.round((out[type] ?? 0) + (mb.get(p.ProcessId) ?? 0));
    out.total += mb.get(p.ProcessId) ?? 0;
  }
  out.total = Math.round(out.total);
  return { mb: out, args };
}

async function addFile(w, sectionId, path, converted = null, office = false) {
  const begin = await w.invoke('import_begin', { target: { section_id: sectionId }, paths: [path] });
  const item = begin.value?.items[0];
  if (!item || item.state !== 'ready') return { error: begin.error ?? item?.error ?? item };
  if (office) {
    const layout = await w.invoke('import_layout', { item_id: item.item_id });
    if (!layout.value?.ready) return { error: layout.error ?? layout.value };
  }
  return w.invoke('import_commit', { item_id: item.item_id, allow_duplicate: false, converted, failure: null });
}

/** Thêm .docx như giao diện làm: đọc file qua bookdoc://, đổi bằng Web Worker của bản build, rồi mới ghi. */
async function addWord(w, sectionId, path) {
  const begin = await w.invoke('import_begin', { target: { section_id: sectionId }, paths: [path] });
  const item = begin.value?.items[0];
  if (item?.state !== 'ready') return { error: begin.error ?? item?.error ?? item };
  const worker = readdirSync(join(import.meta.dirname, '../dist/assets')).find((f) => /^word\.worker-.*\.js$/.test(f));
  const converted = await w.js(
    async (id, file) => {
      const bytes = await (await fetch(`http://bookdoc.localhost/import/${id}`)).arrayBuffer();
      const worker = new Worker(`/assets/${file}`, { type: 'module' });
      const reply = await new Promise((r) => {
        worker.onmessage = (e) => r(e.data);
        worker.onerror = (e) => r({ error: `worker: ${e.message}` });
        worker.postMessage(bytes);
      });
      worker.terminate();
      return reply;
    },
    item.item_id,
    worker,
  );
  if (converted.error) return converted;
  // Có Word trên máy thì có thêm Đúng bố cục.
  const layout = await w.invoke('import_layout', { item_id: item.item_id });
  if (layout.error) return layout;
  console.log(`   Đúng bố cục của Word: ${layout.value.ready ? 'có' : layout.value.note}`);
  return w.invoke('import_commit', { item_id: item.item_id, allow_duplicate: false, converted, failure: null });
}

const openDoc = async (w, title) => {
  await w.until('Sách', () => !!document.querySelector('.book-card, .doc-row'));
  await w.js(() => document.querySelector('.book-card')?.click());
  await w.until('Mục lục', () => !!document.querySelector('.doc-row'));
  await w.js((t) => [...document.querySelectorAll('.doc-row')].find((r) => r.textContent.includes(t)).click(), title);
};

/** File .zip không nén, đủ để thử. Node không có sẵn hàm tạo .zip. */
function zipOf(entries) {
  const locals = [];
  const central = [];
  let at = 0;
  for (const [name, content] of entries) {
    const n = Buffer.from(name);
    const body = Buffer.from(content);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x800, 2); // tên file bằng UTF-8
    common.writeUInt32LE(crc32(body), 10);
    common.writeUInt32LE(body.length, 14);
    common.writeUInt32LE(body.length, 18);
    common.writeUInt16LE(n.length, 22);
    locals.push(Buffer.from('PK\x03\x04'), common, n, body);
    const offset = Buffer.alloc(14);
    offset.writeUInt32LE(at, 10);
    central.push(Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), common, offset, n);
    at += 30 + n.length + body.length;
  }
  const size = Buffer.concat(central).length;
  const end = Buffer.alloc(18);
  end.writeUInt16LE(entries.length, 4);
  end.writeUInt16LE(entries.length, 6);
  end.writeUInt32LE(size, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...locals, ...central, Buffer.from('PK\x05\x06'), end]);
}

/** Trang lạ: mọi cách chạy script và gọi command mà US-17 nêu. */
const HOSTILE = `<!doctype html><html><head><title>Trang lạ</title><script>top.__hacked = 'script'; top.__TAURI_INTERNALS__?.invoke('book_create', {request_id:'x',title:'BỊ HACK',description:'',tags:[]})</script>
<style>p{color:rgb(200,0,0)}</style></head><body onload="top.__hacked = 'onload'"><p id="chu" onclick="top.__hacked = 'onclick'" style="font-size:30px">Chữ đỏ</p>
<a id="js" href="javascript:top.__hacked='js'">link</a><iframe srcdoc="<script>top.__hacked = 'khung'</script>"></iframe><img src="x" onerror="top.__hacked = 'onerror'">
<form action="https://a.invalid"><button>Gửi</button></form><svg onload="top.__hacked = 'svg'"><rect width="9" height="9"/></svg></body></html>`;
const DOT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="blue"/></svg>';

const SAMPLES = join(import.meta.dirname, '../src-tauri/mau');
const EPUB = zipOf([
  ['mimetype', 'application/epub+zip'],
  ['META-INF/container.xml', '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/a.opf"/></rootfiles></container>'],
  ['O/a.opf', '<package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="n" href="nav.xhtml" properties="nav"/><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>'],
  ['O/nav.xhtml', '<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">Một</a></li><li><a href="b.xhtml">Hai</a></li></ol></nav></body></html>'],
  ['O/a.xhtml', "<html><body><script>top.__hacked = 'epub'</script><h1>Một</h1><p onclick=\"top.__hacked = 'epub'\">Chữ chương một</p><img src=\"h.svg\"/></body></html>"],
  ['O/b.xhtml', '<html><body><h1>Hai</h1><p>Chữ chương hai</p></body></html>'],
  ['O/h.svg', DOT_SVG],
]);

let w;
try {
  w = await open();
  const created = await w.invoke('library_create', { path: library });
  check('tạo Thư viện trong thư mục tạm', !created.error, created.error);
  const book = (
    await w.invoke('book_create', { request_id: crypto.randomUUID(), title: 'Kiểm app thật', description: '', tags: [] })
  );
  check('tạo Sách', !book.error, book.error);
  const section = book.value.sections[0].id;

  const long = ['# Cài đặt', ...Array.from({ length: 120 }, (_, i) => `Đoạn ${i + 1}. ${'Docker đóng gói app cùng mọi thứ nó cần. '.repeat(6)}`)].join('\n\n');
  writeFileSync(join(files, 'Ghi chú.md'), long);
  // "Tiếng Việt" bằng Windows-1258.
  writeFileSync(join(files, 'Cũ.txt'), Buffer.from([0x54, 0x69, 0xea, 0xec, 0x6e, 0x67, 0x20, 0x56, 0x69, 0xea, 0xf2, 0x74]));
  writeFileSync(join(files, 'Hình.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="green"/></svg>');
  writeFileSync(join(files, 'Trang lạ.html'), HOSTILE);
  writeFileSync(join(files, 'Bài có ảnh.zip'), zipOf([['Bài/Bài.md', '# Bài\n\n![Sơ đồ](ảnh/Sơ%20đồ.svg)\n\n![](ảnh/thiếu.png)\n'], ['Bài/ảnh/sơ đồ.svg', DOT_SVG]]));
  for (const name of ['Ghi chú.md', 'Cũ.txt', 'Hình.svg', 'Trang lạ.html', 'Bài có ảnh.zip']) {
    const r = await addFile(w, section, join(files, name));
    check(`thêm ${name}`, !r.error, r.error);
    if (name.endsWith('.zip')) check('.zip báo đúng ảnh thiếu', r.value?.missing_images.join() === 'ảnh/thiếu.png', r);
  }
  writeFileSync(join(files, 'Truyện.epub'), EPUB);
  for (const path of [join(files, 'Truyện.epub'), join(SAMPLES, 'mau.xlsx')]) {
    const r = await addFile(w, section, path);
    check(`thêm ${basename(path)}`, !r.error, r.error);
  }
  const word = await addWord(w, section, join(SAMPLES, 'mau.docx'));
  check('thêm mau.docx qua Web Worker', !word.error, word.error);
  const OFFICE = join(import.meta.dirname, '../src-tauri/tests/mau-office');
  const slides = await addFile(w, section, join(OFFICE, 'powerpoint.pptx'), { page_count: 1, texts: [] }, true);
  check('PowerPoint: thêm được, có bản PDF do Office tạo', !slides.error, slides.error);
  const oldWord = await addFile(w, section, join(OFFICE, 'word.doc'), { page_count: 1, texts: [] }, true);
  check('.doc: thêm được, có bản PDF do Office tạo', !oldWord.error, oldWord.error);
  // MP3 60 MB, để biết trình phát đọc từng đoạn qua bookdoc:// thật; MP4 H.264; MP4 kiểu nén lạ.
  const mp4 = readFileSync(join(SAMPLES, 'mau.mp4'));
  writeFileSync(join(files, 'Bài nghe.mp3'), silentMp3(3750));
  writeFileSync(join(files, 'Bài giảng.mp4'), mp4);
  writeFileSync(join(files, 'Kiểu lạ.mp4'), unknownCodec(mp4));
  const player = readdirSync(join(import.meta.dirname, '../dist/assets')).find((f) => /^media-.*\.js$/.test(f));
  for (const [name, kind, want] of [['Bài nghe.mp3', 'audio', 'ok'], ['Bài giảng.mp4', 'video', 'ok'], ['Kiểu lạ.mp4', 'video', 'unsupported']]) {
    const begin = await w.invoke('import_begin', { target: { section_id: section }, paths: [join(files, name)] });
    const item = begin.value.items[0];
    const tried = await w.js(tryPlay, player, `http://bookdoc.localhost/import/${item.item_id}`, kind);
    check(`${name}: WebView2 thử phát trước khi ghi`, item.kind === kind && tried === want, [item, tried]);
    const r = await w.invoke('import_commit', { item_id: item.item_id, allow_duplicate: false, converted: null, failure: want === 'ok' ? null : want });
    check(want === 'ok' ? `thêm ${name}` : `${name} bị từ chối`, want === 'ok' ? !r.error : r.error?.code === 'MEDIA_UNSUPPORTED', r);
  }
  const locked = await addFile(w, section, join(SAMPLES, 'mat-khau.xlsx'));
  check('.xlsx có password bị từ chối', locked.error?.code === 'FILE_PASSWORD', locked);
  check('File gốc nằm trong originals/', readdirSync(join(library, 'originals'), { recursive: true }).length >= 3);

  await w.send('Page.reload');
  await sleep(500);
  await openDoc(w, 'Ghi chú');
  await w.until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  check('đọc .md trên WebView2, qua bookdoc:// thật', await w.js(() => document.querySelector('iframe').contentDocument.querySelectorAll('p').length === 120));
  await w.js(() => void (document.querySelector('.scroll.read').scrollTop = 4000));
  await sleep(300);
  const top = () => w.js(() => {
    const f = document.querySelector('iframe');
    const y = document.querySelector('.scroll.read').getBoundingClientRect().top - f.getBoundingClientRect().top;
    return [...f.contentDocument.querySelectorAll('p')].findLast((p) => p.getBoundingClientRect().top <= y + 1)?.textContent.slice(0, 9);
  });
  const before = await top();

  // Đóng ngay sau khi cuộn: app phải ghi Chỗ đang đọc rồi mới tắt.
  check('bấm đóng cửa sổ thì app tắt', await w.close());
  w = await open();
  await w.until('nút Đọc tiếp', () => [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Đọc tiếp')));
  await w.js(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Đọc tiếp')).click());
  await w.until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  await sleep(300);
  check('mở lại app, bấm Đọc tiếp thì về đúng đoạn', (await top()) === before, [before, await top()]);

  await w.js(() => [...document.querySelectorAll('.row.d')].find((r) => r.textContent.includes('Cũ')).click());
  await w.until('Cũ.txt', () => document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Tiếng Việt'));
  check('.txt bằng Windows-1258 đọc đúng tiếng Việt', true);
  await w.js(() => [...document.querySelectorAll('.row.d')].find((r) => r.textContent.includes('Hình')).click());
  await w.until('ảnh', () => document.querySelector('.image-pane img')?.naturalWidth === 300);
  check('xem ảnh SVG', true);

  const openRow = (name) => w.js((n) => [...document.querySelectorAll('.row.d')].find((r) => r.textContent.includes(n)).click(), name);
  await openRow('Bài có ảnh');
  await w.until('ảnh trong .zip', () => document.querySelector('iframe')?.contentDocument?.querySelector('img')?.naturalWidth === 40);
  check('ảnh trong .zip hiện ra, ảnh thiếu là khung trống', await w.js(() => document.querySelector('iframe').contentDocument.querySelector('.no-image').textContent.includes('thiếu.png')));

  await openRow('Trang lạ');
  await w.until('trang lạ', () => document.querySelector('iframe')?.style.visibility === 'visible' && document.querySelector('iframe').contentDocument?.querySelector('#chu'));
  await w.js(() => {
    const d = document.querySelector('iframe').contentDocument;
    d.querySelector('#chu').click();
    d.querySelector('#js').click();
  });
  await sleep(500);
  const page = await w.js(() => {
    const d = document.querySelector('iframe').contentDocument;
    const s = d.defaultView.getComputedStyle(d.querySelector('#chu'));
    return { color: s.color, size: s.fontSize, hacked: window.__hacked ?? null, left: d.querySelectorAll('script, iframe, form, [onclick], [onerror], [onload]').length };
  });
  check('HTML lạ: giữ màu và cỡ chữ của file', page.color === 'rgb(200, 0, 0)' && page.size === '30px', page);
  check('HTML lạ: không đoạn script nào chạy, không còn thẻ nguy hiểm', page.hacked === null && page.left === 0, page);
  check('HTML lạ: không gọi được command', (await w.invoke('books_list', { tag_id: null })).value.length === 1);
  check('HTML lạ: có dòng báo script đã tắt', await w.js(() => document.querySelector('main').textContent.includes('script đã bị tắt')));

  // Tài liệu trong cột trái: "mau" là .xlsx rồi .docx, theo thứ tự đã thêm.
  const openMau = (i) => w.js((n) => [...document.querySelectorAll('.row.d')].filter((r) => r.textContent.includes('mau'))[n].click(), i);
  await openMau(0);
  await w.until('bảng tính', () => document.querySelectorAll('.sheet-row > div').length > 20);
  const cells = await w.js(() => [...document.querySelectorAll('.sheet-row > div')].map((d) => d.textContent));
  // Dấu ngăn số theo cài đặt Region của máy đang chạy.
  check('Excel: số và phần trăm hiện đúng định dạng của ô', cells.some((c) => /^1[.,]234[.,]567[.,]89$/.test(c)) && cells.includes('26%'), cells);

  await openMau(1);
  await w.until('Word', () => document.querySelector('iframe')?.style.visibility === 'visible' && document.querySelector('iframe').contentDocument?.querySelector('table'));
  await w.until('ảnh trong .docx', () => document.querySelector('iframe').contentDocument.querySelector('img')?.naturalWidth > 0);
  check('Word: tiêu đề, danh sách, bảng, ảnh', await w.js(() => ['h1', 'h2', 'ul', 'ol', 'table', 'img', 'strong', 'em'].every((t) => document.querySelector('iframe').contentDocument.querySelector(t))));

  await w.js(() => [...document.querySelectorAll('.modes button')].find((b) => b.textContent === 'Đúng bố cục').click());
  await w.until('Đúng bố cục của Word', () => document.querySelectorAll('.pdf-page .textLayer span').length > 5);
  check('Word: đổi sang Đúng bố cục thì hiện bản PDF do Word tạo', true);

  await openRow('powerpoint');
  await w.until('slide', () => document.querySelector('.pdf-page')?.textContent.includes('Quyển sách mẫu PowerPoint'));
  check('PowerPoint: hiện slide, ô "Slide 1/1"', await w.js(() => document.querySelector('.page-box').textContent === 'Slide/1'));

  await openRow('Bài nghe');
  await w.until('MP3', () => document.querySelector('audio')?.readyState >= 2);
  const sound = await w.js(async () => {
    const a = document.querySelector('audio');
    const long = a.duration;
    a.currentTime = 3600;
    await new Promise((r) => (a.onseeked = r));
    a.muted = true;
    await a.play();
    await new Promise((r) => setTimeout(r, 1500));
    a.pause();
    return { long, at: a.currentTime };
  });
  check('MP3 60 MB: tua tới phút 60 rồi phát được trên WebView2', Math.abs(sound.long - 3750) < 10 && sound.at > 3600.5, sound);
  await openRow('Bài giảng');
  await w.until('MP4', () => document.querySelector('video')?.readyState >= 2 && document.querySelector('video').videoWidth === 320);
  check('MP4 hiện hình trên WebView2', true);
  await openRow('Bài nghe');
  await w.until('về đúng giây', () => document.querySelector('audio')?.currentTime > 3600);
  check('mở lại MP3 thì đứng ở giây đang dở, không tự phát', await w.js(() => document.querySelector('audio').paused));

  await openRow('Truyện');
  await w.until('EPUB', () => document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Chữ chương hai') && document.querySelector('iframe').contentDocument.querySelector('img')?.naturalWidth === 40);
  await w.js(() => [...document.querySelector('iframe').contentDocument.querySelectorAll('p')].forEach((x) => x.click()));
  check('EPUB: có danh sách chương, script không chạy', await w.js(() => JSON.parse(document.querySelector('iframe').contentDocument.body.dataset.toc).map((c) => c.text).join() === 'Một,Hai' && !window.__hacked));

  // Viết mới, chèn ảnh, app tắt ngang, rồi viết tiếp (US-37, US-39).
  const press = (name) => w.js((n) => [...document.querySelectorAll('main button, aside button')].find((b) => b.textContent.trim() === n).click(), name);
  const type = (text) => w.send('Input.insertText', { text });
  await press('Viết mới');
  await w.until('màn hình Viết', () => document.activeElement?.className === 'w-title');
  await type('Bài tự viết');
  await w.js(() => document.querySelector('.ProseMirror').focus());
  await type('Chữ mới viết ');
  await w.js((svg) => {
    const data = new DataTransfer();
    data.items.add(new File([svg], 'cham.svg', { type: 'image/svg+xml' }));
    const input = document.querySelector('main input[type=file]');
    input.files = data.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, DOT_SVG);
  await w.until('ảnh vừa chèn', () => document.querySelector('.pad-img img')?.naturalWidth === 40);
  check('chèn ảnh: byte tới Rust, ảnh hiện qua bookdoc:// thật', true);
  await sleep(2500);
  await w.until('đã lưu', () => /^Đã lưu lúc/.test(document.querySelector('.saved').textContent));
  const died = new Promise((r) => w.app.once('exit', r));
  w.app.kill();
  await died;
  await sleep(1500);
  w = await open();
  await w.until('nhắc bài viết dở', () => document.querySelector('[aria-label="Bài viết dở"]')?.textContent.includes('Bài tự viết'));
  check('tắt ngang khi đang viết: mở lại thì màn hình chính nhắc', true);
  await w.js(() => document.querySelector('[aria-label="Bài viết dở"] .primary').click());
  await w.until('bản nháp', () => document.querySelector('.ProseMirror')?.textContent.includes('Chữ mới viết') && document.querySelector('.pad-img img')?.naturalWidth === 40);
  await press('Xong');
  await w.until('đọc bài vừa viết', () => document.querySelector('iframe')?.contentDocument?.querySelector('img')?.naturalWidth === 40);
  check('viết tiếp rồi Xong: đọc được chữ và ảnh', await w.js(() => document.querySelector('iframe').contentDocument.body.textContent.includes('Chữ mới viết')));

  // Đóng app khi đang sửa: coi như bấm Xong, bản trước thành Bản cũ (US-38).
  const originals = () => readdirSync(join(library, 'originals'), { recursive: true }).length;
  const count = originals();
  await openRow('Cũ');
  await w.until('Cũ.txt', () => document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Tiếng Việt'));
  await press('Sửa');
  await w.until('khung chữ', () => document.activeElement?.classList.contains('plain-pad'));
  await type('Thêm. ');
  check('đóng app khi đang sửa', await w.close());
  w = await open();
  await openDoc(w, 'Cũ');
  await w.until('chữ vừa sửa', () => document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Thêm. Tiếng Việt'));
  check('mở lại thì có chữ vừa sửa, File gốc cũ vẫn còn', originals() > count, [count, originals()]);

  // Thay file rồi lấy lại Bản cũ (US-27, US-41). Hộp chọn file là của Windows nên gọi thẳng command.
  const now = await w.invoke('book_get', { book_id: book.value.book?.id ?? book.value.id });
  const cu = now.value.sections.flatMap((s) => s.documents).find((d) => d.title === 'Cũ').id;
  writeFileSync(join(files, 'thay.md'), '# Bài thay thế\n\nNội dung khác hẳn.\n');
  const replaceBegin = await w.invoke('import_begin', { target: { document_id: cu }, paths: [join(files, 'thay.md')] });
  const replaced = await w.invoke('import_commit', { item_id: replaceBegin.value?.items[0].item_id, allow_duplicate: false, converted: null, failure: null });
  check('Thay file .txt bằng .md: giữ tên', replaced.value?.document.title === 'Cũ' && replaced.value.document.kind === 'md', replaced);
  const same = await w.invoke('import_begin', { target: { document_id: cu }, paths: [join(files, 'thay.md')] });
  check('thay bằng đúng file đang dùng thì báo', same.value?.items[0].error?.code === 'SAME_FILE', same);
  await w.js(() => document.querySelectorAll('.crumb button')[0]?.click());
  await openDoc(w, 'Cũ');
  await w.until('bản mới', () => document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Nội dung khác hẳn'));
  await press('Bản cũ');
  await w.until('danh sách Bản cũ', () => document.querySelectorAll('.olds button').length === 2);
  await w.js(() => document.querySelector('.olds button').click());
  await w.until('đọc thử', () => !!document.querySelector('.old-bar') && document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Thêm. Tiếng Việt'));
  await press('Dùng lại bản này');
  await w.until('bản được dùng lại', () => !document.querySelector('.old-bar') && document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Thêm. Tiếng Việt'));
  const olds = await w.invoke('revisions_list', { document_id: cu });
  check('dùng lại Bản cũ: không mất bản nào', olds.value?.length === 2 && olds.value[0].reason === 'restored', olds);

  await w.invoke('settings_update', { changes: { theme: 'dark' } });
  await sleep(300);
  check('chọn Tối thì WebView2 cũng theo Tối', await w.js(() => matchMedia('(prefers-color-scheme: dark)').matches));
  const blocked = await w.invoke('link_open', { url: 'file:///C:/Windows/notepad.exe' });
  check('link file: bị chặn ở Rust', blocked.error?.code === 'LINK_BLOCKED', blocked);

  if (BIG) {
    const added = await addFile(w, section, BIG, { page_count: 386, texts: [] });
    check('thêm PDF lớn', !added.error, added.error);
    await w.js(() => document.querySelectorAll('.crumb button')[0]?.click());
    await sleep(3000);
    const { mb: base, args } = memory(w.app.pid);
    check('cờ --disable-accelerated-2d-canvas có tới WebView2', args.includes('--disable-accelerated-2d-canvas'), args);
    const t0 = Date.now();
    await w.until('dòng PDF', () => [...document.querySelectorAll('.doc-row')].some((r) => r.textContent.includes('PDF')));
    check('PDF không có chữ mang dòng "Không tìm được bên trong"', await w.js(() => document.querySelector('main').textContent.includes('Không tìm được bên trong')));
    await w.js(() => [...document.querySelectorAll('.doc-row')].find((r) => r.textContent.includes('PDF')).click());
    await w.until('Trang đầu', () => !!document.querySelector('.pdf-page canvas'));
    console.log(`Mức nền ${JSON.stringify(base)}. Trang đầu sau ${Date.now() - t0} ms.`);
    const max = await w.js(() => {
      const b = document.querySelector('.scroll.read');
      return b.scrollHeight - b.clientHeight;
    });
    let peak = 0;
    for (let i = 0; i <= 386; i++) {
      await w.js((y) => void (document.querySelector('.scroll.read').scrollTop = y), (max * i) / 386);
      await sleep(150);
      if (i % 16 !== 0 && i !== 386) continue;
      const { mb } = memory(w.app.pid);
      peak = Math.max(peak, mb.total - base.total);
      console.log(`  Trang ${await w.js(() => document.querySelector('.page-box input').value)}: +${mb.total - base.total} MB  ${JSON.stringify(mb)}`);
    }
    check(`bộ nhớ tăng không quá 450 MB khi cuộn hết file (cao nhất ${peak})`, peak <= 450);
  }
  check('không có lỗi nào trong trang', w.problems.length === 0, w.problems);
  check('đóng app', await w.close());
  const config = join(temp, 'BookStore', 'config.json');
  check('cấu hình nằm ở thư mục tạm', existsSync(config) && readFileSync(config, 'utf8').includes('thu-vien'));
} catch (e) {
  failed++;
  console.log(`SAI  ${e.stack}`);
} finally {
  if (w?.app.exitCode === null) w.app.kill();
  await sleep(1500); // WebView2 nhả file
  try {
    rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch {
    console.log(`Chưa xóa được thư mục tạm ${temp}`);
  }
}
console.log(failed ? `\n${failed} chỗ sai.` : '\nĐạt hết.');
process.exit(failed ? 1 : 0);
