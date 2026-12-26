/**
 * Kiểm app thật (bookstore.exe, WebView2, Rust, SQLite) từ đầu tới cuối, qua cổng debug của WebView2.
 * Cấu hình, dữ liệu WebView2 và Thư viện đều nằm ở thư mục tạm, không đụng tới Thư viện thật.
 * Cửa sổ app có hiện lên. Đóng BookStore và đừng chạy khi đang chơi game.
 *
 *   npm run tauri build -- --no-bundle
 *   node scripts/thu-app-that.mjs <bookstore.exe> [PDF lớn để đo bộ nhớ]
 *
 * PDF lớn tạo bằng scripts/tao-pdf-thu.mjs (386 Trang).
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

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

async function addFile(w, sectionId, path, converted = null) {
  const begin = await w.invoke('import_begin', { target: { section_id: sectionId }, paths: [path] });
  const item = begin.value?.items[0];
  if (!item || item.state !== 'ready') return { error: begin.error ?? item?.error ?? item };
  return w.invoke('import_commit', { item_id: item.item_id, allow_duplicate: false, converted, failure: null });
}

const openDoc = async (w, title) => {
  await w.until('Sách', () => !!document.querySelector('.book-card, .doc-row'));
  await w.js(() => document.querySelector('.book-card')?.click());
  await w.until('Mục lục', () => !!document.querySelector('.doc-row'));
  await w.js((t) => [...document.querySelectorAll('.doc-row')].find((r) => r.textContent.includes(t)).click(), title);
};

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
  for (const name of ['Ghi chú.md', 'Cũ.txt', 'Hình.svg']) {
    const r = await addFile(w, section, join(files, name));
    check(`thêm ${name}`, !r.error, r.error);
  }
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
