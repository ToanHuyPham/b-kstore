/**
 * Phần Linux của `app-that.mjs`: mở app thật bằng WebKitWebDriver (gói webkit2gtk-driver) và nói chuyện qua giao thức WebDriver.
 * Cần một màn hình (thật hay Xvfb), một trình quản lý cửa sổ và lệnh `wmctrl` để bấm nút đóng.
 * Trả về đúng những hàm mà bản Windows trả về.
 */
import { execFileSync, spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PORT = 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Tiến trình còn chạy, không kể zombie. */
function alive(pid) {
  try {
    return !/^State:\s+[ZX]/m.test(readFileSync(`/proc/${pid}/status`, 'utf8'));
  } catch {
    return false;
  }
}

/** Mã tiến trình đang chạy đúng file `exe`. */
function pidOf(exe) {
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      if (readFileSync(`/proc/${name}/cmdline`, 'utf8').split('\0')[0] === exe && alive(name)) return Number(name);
    } catch {
      // Tiến trình vừa thoát.
    }
  }
  return null;
}

/** Mở `exe` với mọi thư mục của app nằm trong `temp`. */
export async function open(exe, temp) {
  const env = {
    ...process.env,
    XDG_CONFIG_HOME: temp,
    XDG_DATA_HOME: join(temp, 'data'),
    XDG_CACHE_HOME: join(temp, 'cache'),
    TAURI_WEBVIEW_AUTOMATION: 'true',
  };
  const driver = spawn('WebKitWebDriver', [`--port=${PORT}`], { env, stdio: ['ignore', 'inherit', 'inherit'] });
  const ask = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
      method,
      body: body && JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    });
    const { value } = await res.json();
    if (!res.ok) throw new Error(`${path}: ${value.error}: ${value.message}`);
    return value;
  };
  for (let i = 0; ; i++) {
    try {
      await ask('GET', '/status');
      break;
    } catch (e) {
      if (i > 100) throw e;
      await sleep(100);
    }
  }
  const { sessionId } = await ask('POST', '/session', {
    capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: exe, args: [] } } },
  });
  const at = `/session/${sessionId}`;
  await ask('POST', `${at}/timeouts`, { script: 180_000 });

  const pid = pidOf(exe);
  const gone = [];
  const app = {
    pid,
    exitCode: null,
    once: (_event, act) => gone.push(act),
    kill: () => process.kill(pid, 'SIGKILL'),
  };
  const exited = (async () => {
    while (alive(pid)) await sleep(50);
    app.exitCode = 0;
    driver.kill();
    gone.forEach((act) => act());
  })();
  const close = async () => {
    execFileSync('wmctrl', ['-c', 'BokStorage']);
    return Promise.race([exited.then(() => true), sleep(5000).then(() => false)]);
  };

  const js = async (fn, ...args) => {
    const out = await ask('POST', `${at}/execute/async`, {
      script: `const [args, done] = arguments;
        // Phần tử của trang không gửi về được, chỉ cần biết là có.
        (async () => (${fn})(...args))().then((value) => done({ value: value?.nodeType ? true : value }), (e) => done({ error: String(e), stack: e?.stack }));`,
      args: [args],
    });
    if ('error' in out) throw new Error(`${out.error}\n${out.stack ?? ''}`);
    // JSON bỏ mất `undefined`, giống bản Windows.
    return out.value ?? undefined;
  };
  const invoke = (command, args = {}) =>
    js((c, a) => window.__TAURI_INTERNALS__.invoke(c, a).then((value) => ({ value }), (error) => ({ error })), command, args);
  const until = async (what, fn, ...args) => {
    for (let i = 0; i < 150; i++) {
      const v = await js(fn, ...args).catch((e) => {
        // Trang đang nạp lại.
        if (i > 20) throw e;
      });
      if (v) return v;
      await sleep(100);
    }
    throw new Error(`Chờ mãi không thấy: ${what}`);
  };

  const pointer = (action) =>
    ask('POST', `${at}/actions`, { actions: [{ type: 'pointer', id: 'chuot', parameters: { pointerType: 'mouse' }, actions: [action] }] });
  /** Những lệnh của cổng debug mà các script dùng, đổi sang WebDriver. */
  const send = async (method, p = {}) => {
    if (method === 'Page.reload') return ask('POST', `${at}/refresh`, {});
    if (method === 'Input.insertText') {
      const actions = [...p.text].flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]);
      return ask('POST', `${at}/actions`, { actions: [{ type: 'key', id: 'phim', actions }] });
    }
    if (method === 'Input.dispatchMouseEvent') {
      await pointer({ type: 'pointerMove', x: p.x, y: p.y, duration: 0, origin: 'viewport' });
      if (p.type === 'mousePressed') await pointer({ type: 'pointerDown', button: 0 });
      if (p.type === 'mouseReleased') await pointer({ type: 'pointerUp', button: 0 });
      return;
    }
    throw new Error(`Chưa có trên Linux: ${method}`);
  };
  /** Ảnh PNG của trang. */
  const shot = async () => Buffer.from(await ask('GET', `${at}/screenshot`), 'base64');

  await until('app nạp xong', () => !!window.__TAURI_INTERNALS__?.invoke && !!document.querySelector('#root')?.childElementCount);
  return { app, close, send, js, invoke, until, shot, problems: [] };
}
