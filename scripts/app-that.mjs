/**
 * Mở app thật (bokstorage.exe, WebView2, Rust, SQLite) qua cổng debug của WebView2, trên Linux thì qua `app-that-linux.mjs`, cho thu-app-that, thu-sua-office-that, thu-sap và do-ram.
 * Cấu hình, dữ liệu WebView2 và Thư viện đều nằm ở thư mục tạm, không đụng tới Thư viện thật.
 * Tham số đầu của script là đường dẫn tới bokstorage.exe.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const EXE = resolve(process.argv[2] ?? '');
if (!process.argv[2] || !existsSync(EXE)) throw new Error('Thiếu đường dẫn tới bokstorage.exe');
const LINUX = process.platform === 'linux';
const running = LINUX ? '' : execFileSync('tasklist', { encoding: 'utf8' });
if (/^bokstorage\.exe/im.test(running)) throw new Error('BokStorage đang mở. Hãy đóng app rồi chạy lại.');
if (/League of Legends/i.test(running)) throw new Error('Đang chơi game. Để lúc khác.');

const PORT = 9333;
/** Gốc của `bookdoc://`, mỗi hệ điều hành viết một kiểu. */
export const BOOKDOC = LINUX ? 'bookdoc://localhost/' : 'http://bookdoc.localhost/';
/** Thư mục tạm của lần chạy này: cấu hình, dữ liệu WebView2, Thư viện và file mẫu. */
export const temp = mkdtempSync(join(tmpdir(), 'bokstorage-that-'));
export const library = join(temp, 'thu-vien');
export const files = join(temp, 'file');
mkdirSync(files);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
export const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'SAI '} ${name}${ok ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};

/** Mở app, nối vào cửa sổ chính. `flags` là cờ WebView2 muốn thử thêm. */
export async function open(flags = '') {
  if (LINUX) return (await import('./app-that-linux.mjs')).open(EXE, temp);
  const app = spawn(EXE, {
    env: {
      ...process.env,
      APPDATA: temp,
      WEBVIEW2_USER_DATA_FOLDER: join(temp, 'webview2'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT} ${flags}`,
    },
    stdio: 'ignore',
  });
  const exited = new Promise((r) => app.once('exit', r));
  const page = await attach();
  /** Bấm nút đóng cửa sổ (WM_CLOSE). Trả về `true` khi app tắt trong 5 giây. */
  const close = async () => {
    try {
      execFileSync('taskkill', ['/PID', String(app.pid)], { stdio: 'ignore' });
    } catch {
      // Tiến trình con không nhận WM_CLOSE cũng báo lỗi, không sao.
    }
    return Promise.race([exited.then(() => true), sleep(5000).then(() => false)]);
  };
  return { app, close, ...page };
}

/** Nối vào cửa sổ chính của app đang chạy. */
export async function attach() {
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
  /** Làm sập phần đồ họa của WebView2. */
  const crashGpu = async () => {
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
    const browser = new WebSocket(webSocketDebuggerUrl);
    await new Promise((r) => (browser.onopen = r));
    browser.send(JSON.stringify({ id: 1, method: 'Browser.crashGpuProcess' }));
  };
  return { send, js, invoke, until, crashGpu, problems };
}

/** Bộ nhớ riêng của bokstorage.exe và mọi tiến trình WebView2 con, theo MB. Đúng cột Memory của Task Manager. */
export function memory(pid) {
  const ask = (query) =>
    JSON.parse(
      execFileSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${query} | ConvertTo-Json -Compress`], {
        encoding: 'utf8',
        maxBuffer: 5e7,
      }),
    );
  const tree = ask(
    "Get-CimInstance Win32_Process -Filter \"Name='bokstorage.exe' OR Name='msedgewebview2.exe'\" | Select-Object ProcessId, ParentProcessId, CommandLine",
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

/** Gốc địa chỉ mà trình phát đọc MP3, MP4, xem `media_base`. */
export const mediaRoot = async (w) => (await w.invoke('media_base')).value ?? BOOKDOC;

/** Thêm file bằng command. `office` là nhờ Office tạo bản PDF trước. */
export async function addFile(w, sectionId, path, converted = null, office = false) {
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
export async function addWord(w, sectionId, path) {
  const begin = await w.invoke('import_begin', { target: { section_id: sectionId }, paths: [path] });
  const item = begin.value?.items[0];
  if (item?.state !== 'ready') return { error: begin.error ?? item?.error ?? item };
  const worker = readdirSync(join(import.meta.dirname, '../dist/assets')).find((f) => /^word\.worker-.*\.js$/.test(f));
  const converted = await w.js(
    async (url, file) => {
      const bytes = await (await fetch(url)).arrayBuffer();
      const worker = new Worker(`/assets/${file}`, { type: 'module' });
      const reply = await new Promise((r) => {
        worker.onmessage = (e) => r(e.data);
        worker.onerror = (e) => r({ error: `worker: ${e.message}` });
        worker.postMessage(bytes);
      });
      worker.terminate();
      return reply;
    },
    `${BOOKDOC}import/${item.item_id}`,
    worker,
  );
  if (converted.error) return converted;
  // Có Word trên máy thì có thêm Đúng bố cục.
  const layout = await w.invoke('import_layout', { item_id: item.item_id });
  if (layout.error) return layout;
  console.log(`   Đúng bố cục của Word: ${layout.value.ready ? 'có' : layout.value.note}`);
  return w.invoke('import_commit', { item_id: item.item_id, allow_duplicate: false, converted, failure: null });
}

/** Mở Tài liệu `title` từ màn hình chính hay màn hình Sách. */
export const openDoc = async (w, title) => {
  await w.until('Sách', () => !!document.querySelector('.book-card, .doc-row'));
  await w.js(() => document.querySelector('.book-card')?.click());
  await w.until('Mục lục', () => !!document.querySelector('.doc-row'));
  await w.js((t) => [...document.querySelectorAll('.doc-row')].find((r) => r.textContent.includes(t)).click(), title);
};

/** Tắt app nếu còn, dọn thư mục tạm, in kết quả rồi thoát. */
export async function finish(w) {
  // Có chỗ sai trên Linux thì chụp lại màn hình lúc đó, đặt theo biến ANH_LOI.
  if (failed && process.env.ANH_LOI && w?.shot) await w.shot().then((png) => writeFileSync(process.env.ANH_LOI, png), () => {});
  if (w?.app.exitCode === null) w.app.kill();
  await sleep(1500); // WebView2 nhả file
  try {
    rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch {
    console.log(`Chưa xóa được thư mục tạm ${temp}`);
  }
  console.log(failed ? `\n${failed} chỗ sai.` : '\nĐạt hết.');
  process.exit(failed ? 1 : 0);
}
