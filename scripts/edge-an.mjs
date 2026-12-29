/**
 * Mở app trên Edge chạy ẩn, cùng nhân với WebView2, để kiểm giao diện bằng trình duyệt thật.
 * Không mở cửa sổ, không cần Rust: command và `bookdoc://` là giả. Trang chạy với đúng CSP của bản phát hành.
 * Dùng ở các script thu-man-hinh-doc, thu-doc-pdf, thu-html, thu-bang-tinh-epub, thu-viet, thu-ban-cu, thu-sua-office, thu-bookmark, thu-doan-to, thu-but, thu-ve-ra-le, thu-doc-chu-anh, thu-tim, thu-phim-tat, thu-sap-xep, thu-thung-rac, thu-lay-ra, thu-backup, thu-muot. Cần `dist/`, tức chạy `npm run build` trước.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
if (!EDGE) throw new Error('Không thấy Edge');
if (!existsSync(join(DIST, 'index.html'))) throw new Error('Chưa có dist/, hãy chạy npm run build');


/** Chạy trong trang trước mọi script: thay cầu nối của Tauri bằng Rust giả giữ dữ liệu ở sessionStorage. */
function fakeTauri(docs) {
  if (window !== window.top) return;
  const load = () => JSON.parse(sessionStorage.st ?? 'null') ?? { settings: { books_sort: 'recent', theme: 'light', font_size: 18, pdf_zoom: 'fit-page', play_rate: 1, side_hidden: false }, pos: {}, status: {}, calls: [] };
  const save = (st) => (sessionStorage.st = JSON.stringify(st));
  const book = (st) => ({
    id: 1, title: 'Học Docker', description: '', cover_hash: null, cover_color: '#1F4E79', tags: [], document_count: docs.length, done_count: 0,
    created_at: '', last_read_at: null, last_document_id: null,
    sections: [{ id: 5, title: 'Cơ bản', documents: docs.map((d) => ({ ...d, status: st.status[d.id] ?? 'unread', page_count: d.page_count ?? null, has_text: true })) }],
  });
  const near = (d) => (d ? { id: d.id, title: d.title } : null);
  const handlers = {
    app_state: () => ({ screen: 'home', library_path: 'C:\\BokStorage' }),
    window_backdrop: () => 'solid',
    home_get: () => ({ continue_reading: null, drafts: [] }),
    backup_status: () => ({ folder: 'E:\\Backup', same_drive: false, last: null, last_ok: null, warn_days: null }),
    settings_get: (st) => st.settings,
    settings_update: (st, a) => (st.settings = { ...st.settings, ...a.changes }),
    books_list: (st) => [book(st)],
    book_get: book,
    tags_list: () => [],
    document_open: (st, a) => {
      const i = docs.findIndex((d) => d.id === a.document_id);
      const old = olds(st, a.document_id).find((o) => o.revision_id === a.revision_id) ?? null;
      if (!old) st.status[a.document_id] ??= 'reading';
      return {
        ...docs[i], book_id: 1, book_title: 'Học Docker', section_title: 'Cơ bản', revision_id: old?.revision_id ?? st.used?.[a.document_id] ?? docs[i].id, old_version: old, file_name: 'a', page_count: docs[i].page_count ?? null,
        size_bytes: 1000, added_at: '2026-12-25T00:00:00Z', status: st.status[a.document_id], position: old ? {} : (st.pos[a.document_id] ?? {}),
        had_script: docs[i].had_script ?? false, previous: near(docs[i - 1]), next: near(docs[i + 1]), damaged: false, sheets: docs[i].sheets ?? [], modes: docs[i].modes ?? [],
        office_app: docs[i].office_app ?? null, office_session: old ? null : (st.office?.[a.document_id] ?? null),
        view_mode: st.view?.[a.document_id] ?? docs[i].modes?.[0] ?? null,
        bookmarks: old ? [] : marks(st, a.document_id),
        highlights: old ? [] : paints(st, a.document_id),
        image_pages: old ? 0 : (docs[i].image_pages ?? 0) - (st.ocr?.[a.document_id] ?? []).length,
      };
    },
    reading_save: (st, a) => {
      // Như Rust: bản vừa bị thay thì vị trí tới muộn không ghi.
      if (a.position && a.revision_id === (st.used?.[a.document_id] ?? a.document_id)) st.pos[a.document_id] = a.position;
      if (a.finished) st.status[a.document_id] = 'done';
      return st.status[a.document_id];
    },
    // Sheet giả: dòng đầu là tên cột, cột đầu là tên dòng, các ô khác là số "dòng.cột".
    sheet_rows: (st, a) => {
      const { rows, widths } = docs.find((d) => d.id === a.revision_id).sheets[a.sheet - 1];
      return Array.from({ length: Math.max(0, Math.min(a.count, rows - a.from)) }, (_, i) => {
        const r = a.from + i + 1;
        return widths.map((_, c) => (r === 1 ? [c, `Cột ${c + 1}`, false] : c === 0 ? [c, `S${a.sheet} dòng ${r}`, false] : [c, `${r}.${c + 1}`, true]));
      });
    },
    // Bookmark: `bookmarks` nằm sẵn trong `docs`, danh sách xếp như Rust.
    bookmark_add: (st, a) => {
      const list = marks(st, a.document_id);
      const same = list.find((b) => !b.is_lost && JSON.stringify(b.position) === JSON.stringify(a.position));
      const b = same ?? { id: (st.nextMark = (st.nextMark ?? 100) + 1), position: a.position, quote: a.position.char_offset == null ? '' : `Chữ ở ${a.position.char_offset}`, note: '', is_lost: false };
      return { id: b.id, bookmarks: setMarks(st, a.document_id, same ? list : [...list, b]) };
    },
    bookmark_update: (st, a) => editMarks(st, a.bookmark_id, (list) => list.map((b) => (b.id === a.bookmark_id ? { ...b, note: a.note } : b))),
    bookmark_delete: (st, a) => editMarks(st, a.bookmark_id, (list) => ((st.deleted = list.find((b) => b.id === a.bookmark_id)), list.filter((b) => b.id !== a.bookmark_id))),
    bookmark_restore: (st) => setMarks(st, st.deletedFrom, [...marks(st, st.deletedFrom), st.deleted]),
    // Đoạn tô: `highlights` nằm sẵn trong `docs`.
    highlight_add: (st, a) => {
      const h = { id: Date.now(), position: a.position, quote: a.quote, color: a.color, note: '', is_lost: false };
      return { id: h.id, highlights: setPaints(st, a.document_id, [...paints(st, a.document_id), h]) };
    },
    highlight_update: (st, a) => editPaints(st, a.highlight_id, (list) => list.map((h) => (h.id === a.highlight_id ? { ...h, color: a.color ?? h.color, note: a.note ?? h.note } : h))),
    highlight_delete: (st, a) => editPaints(st, a.highlight_id, (list) => ((st.unpainted = list.find((h) => h.id === a.highlight_id)), list.filter((h) => h.id !== a.highlight_id))),
    highlight_restore: (st) => setPaints(st, st.unpaintedFrom, [...paints(st, st.unpaintedFrom), st.unpainted]),
    book_highlights: (st) => docs.map((d) => ({ document_id: d.id, title: d.title, section_title: 'Cơ bản', kind: d.kind, highlights: paints(st, d.id) })).filter((d) => d.highlights.length),
    // Nét bút.
    strokes_list: (st, a) => (st.strokes ?? []).filter((s) => s.document_id === a.document_id),
    stroke_add: (st, a) => {
      const { revision_id, ...stroke } = a;
      st.strokeId = (st.strokeId ?? 0) + 1;
      (st.strokes ??= []).push({ id: st.strokeId, ...stroke });
      return st.strokeId;
    },
    // Mã băm giả: `picture/…` do `bookdoc` của từng script trả.
    picture_add: (st, a) => ((st.pictures ??= []).push(a?.path ?? 'dán'), { hash: String(st.pictures.length).padStart(64, '0') }),
    stroke_delete: (st, a) => void (st.strokes = st.strokes.filter((s) => s.id !== a.stroke_id)),
    // Đọc chữ trong ảnh: chỉ nhớ Trang nào đã gửi, cỡ ảnh và điểm tối nhất.
    ocr_pending: (st, a) => Array.from({ length: docs.find((d) => d.id === a.document_id).image_pages ?? 0 }, (_, i) => i + 1).filter((n) => !(st.ocr?.[a.document_id] ?? []).some((o) => o.page === n)),
    ocr_page: (st, gray, headers) => {
      const [id, page, width, height] = ['document-id', 'page-no', 'width', 'height'].map((h) => Number(headers[`x-${h}`]));
      ((st.ocr ??= {})[id] ??= []).push({ page, width, height, bytes: gray.length, darkest: gray.reduce((m, v) => Math.min(m, v), 255) });
      return null;
    },
    // Tìm: script đặt sẵn kết quả ở `window.__found`, theo từ khóa.
    search: (st, a) => {
      const all = window.__found?.[a.q] ?? [];
      const from = a.cursor ?? 0;
      return { results: all.slice(from, from + 50), next_cursor: from + 50 < all.length ? from + 50 : null };
    },
    reading_set_view: (st, a) => void ((st.view ??= {})[a.document_id] = a.mode),
    link_open: () => null,
    // Bản cũ: `olds` nằm sẵn trong `docs`; dùng lại thì đổi chỗ với bản đang dùng.
    revisions_list: (st, a) => olds(st, a.document_id),
    trash_restore: (st, a) => {
      const d = docs.find((x) => olds(st, x.id).some((o) => o.trash_id === a.trash_id));
      const list = olds(st, d.id);
      const back = list.find((o) => o.trash_id === a.trash_id);
      const now = { ...back, revision_id: st.used?.[d.id] ?? d.id, trash_id: 9000 + list.length, reason: 'restored', replaced_at: new Date().toISOString() };
      (st.olds ??= {})[d.id] = [now, ...list.filter((o) => o !== back)];
      (st.used ??= {})[d.id] = back.revision_id;
      delete st.pos[d.id];
      return { book_id: 1, section_id: 1, document_id: d.id, place: 'Học Docker › Nội dung', lost_bookmarks: 0 };
    },
    import_pick: () => ['C:\\Tai\\moi.md'],
    import_begin: () => ({ items: [{ item_id: 'i1', file_name: 'moi.md', kind: 'md', state: 'ready', found_in: null, in_trash: null, error: null }] }),
    // Sửa bằng Office: `edit_begin` mở lần sửa, `office_take` lấy bản vừa lưu, `__take` là lỗi muốn giả.
    office_status: () => ({ word: true, excel: !window.__noExcel, powerpoint: true }),
    office_take: (st, a) => {
      if (window.__take) return { item_id: null, file_name: '', kind: null, state: 'rejected', found_in: null, in_trash: null, error: window.__take };
      st.taking = a.document_id;
      const d = docs.find((x) => x.id === a.document_id);
      return { item_id: 'office', file_name: d.file ?? 'a.docx', kind: d.kind, state: 'ready', found_in: null, in_trash: null, error: null };
    },
    import_layout: () => ({ ready: true, note: null }),
    import_commit: (st, a) => {
      if (a.item_id === 'office') {
        (st.used ??= {})[st.taking] = 600;
        return { document: { id: st.taking }, lost_bookmarks: 0, missing_images: [] };
      }
      const { document_id } = st.calls.findLast(([c]) => c === 'import_begin')[1].target;
      (st.used ??= {})[document_id] = 800;
      delete st.pos[document_id];
      return { document: { id: document_id }, lost_bookmarks: 0, missing_images: [] };
    },
    // Viết: `body` nằm sẵn trong `docs`, bấm Xong thì chỉ ghi lại lời gọi.
    note_create: (st, a) => {
      docs.push({ id: 900, title: 'Chưa đặt tên', kind: a.diagram ? 'diagram' : 'md', body: '' });
      return session(st, docs.at(-1), null, true);
    },
    edit_begin: (st, a) => {
      const d = docs.find((x) => x.id === a.document_id);
      if (!d.office_app) return session(st, d, st.pos[a.document_id]?.char_offset ?? null, false);
      (st.office ??= {})[d.id] = 'office';
      return { app: d.office_app, session_id: 'office' };
    },
    edit_save_draft: () => ({ saved_at: new Date().toISOString() }),
    edit_add_image: () => ({ src: `images/${++images}.svg` }),
    edit_finish: (st, a) => {
      const d = docs.find((x) => `s${x.id}` === a.session_id);
      if (a.title) d.title = a.title;
      if (a.strokes) {
        const others = (st.strokes ?? []).filter((s) => s.document_id !== d.id);
        st.strokes = [...others, ...a.strokes.map((s) => ({ id: (st.strokeId = (st.strokeId ?? 0) + 1), document_id: d.id, page_no: null, ...s }))];
      }
      if (a.char_offset !== null) st.pos[d.id] = { char_offset: a.char_offset };
      return { document: { id: d.id, title: d.title, kind: d.kind, status: 'reading' }, old_revision: null, lost_bookmarks: 0 };
    },
    edit_discard: (st) => void (st.office = {}),
  };
  const olds = (st, id) => st.olds?.[id] ?? docs.find((d) => d.id === id)?.olds ?? [];
  const paints = (st, id) => st.paints?.[id] ?? docs.find((d) => d.id === id)?.highlights ?? [];
  const setPaints = (st, id, list) => ((st.paints ??= {})[id] = [...list].sort((a, b) => (a.position.page_no ?? 0) - (b.position.page_no ?? 0) || (a.position.ratio ?? 0) - (b.position.ratio ?? 0) || (a.position.char_offset ?? 0) - (b.position.char_offset ?? 0)));
  const editPaints = (st, highlight, edit) => {
    const { id } = docs.find((d) => paints(st, d.id).some((h) => h.id === highlight));
    st.unpaintedFrom = id;
    return setPaints(st, id, edit(paints(st, id)));
  };
  const marks = (st, id) => st.marks?.[id] ?? docs.find((d) => d.id === id)?.bookmarks ?? [];
  const setMarks = (st, id, list) => {
    const at = ({ is_lost, position: p }) => [is_lost ? 1 : 0, p.page_no ?? -1, p.ratio ?? -1, p.time_ms ?? -1, p.char_offset ?? -1];
    const order = (a, b) => at(a).map((v, i) => v - at(b)[i]).find((v) => v !== 0) ?? 0;
    return ((st.marks ??= {})[id] = [...list].sort(order));
  };
  const editMarks = (st, markId, change) => {
    const { id } = docs.find((d) => marks(st, d.id).some((b) => b.id === markId));
    st.deletedFrom = id;
    return setMarks(st, id, change(marks(st, id)));
  };
  let images = 0;
  const session = (st, d, char_offset, is_new) => ({
    session_id: `s${d.id}`, document_id: d.id, book_id: 1, book_title: 'Học Docker', section_title: 'Cơ bản', kind: d.kind, is_new, title: is_new ? '' : d.title,
    body: d.body ?? '', changed: false, strokes: (st.strokes ?? []).filter((s) => s.document_id === d.id), drawn: false, saved_at: null, char_offset, draft_save_seconds: 2,
  });
  /** Hàm nghe event của Tauri. `__emit` giả event từ Rust, ví dụ thả file. */
  const callbacks = [];
  const listeners = {};
  window.__emit = (event, payload) => listeners[event]?.forEach((id) => callbacks[id]({ event, payload }));
  // CSP chặn gì thì ghi lại, để script kiểm.
  window.__blocked = [];
  addEventListener('securitypolicyviolation', (e) => window.__blocked.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`));
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback: (f) => callbacks.push(f) - 1,
    convertFileSrc: (path, protocol) => `http://${protocol}.localhost/${path}`,
    invoke: async (command, args, options) => {
      if (command === 'plugin:event|listen') (listeners[args.event] ??= []).push(args.handler);
      if (command.startsWith('plugin:')) return 0;
      const st = load();
      const result = (window.__fake?.[command] ?? handlers[command])(st, args ?? {}, options?.headers ?? {}) ?? null;
      // Byte của ảnh thì quá to để nhớ ở sessionStorage.
      st.calls.push([command, args instanceof Uint8Array ? { bytes: args.length } : args]);
      save(st);
      return result;
    },
  };
}

/**
 * Mở app. `docs` là các Tài liệu trong Sách giả; `bookdoc(url, req)` trả `{status, type, headers, body, delay}`, `delay` là chậm mấy ms;
 * `shots` là thư mục lưu ảnh chụp, không có thì không chụp. `fake` là hàm chạy trong trang, trả về các command giả riêng
 * của script, thay cho command giả có sẵn cùng tên.
 */
export async function openApp({ docs, bookdoc, shots, fake }) {
  const csp = Object.entries(JSON.parse(readFileSync(join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')).app.security.csp)
    .map(([k, v]) => `${k} ${v}`)
    .join('; ');
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
  /** Các đường dẫn đã xin từ app, để biết file nào thật sự được nạp. */
  const served = [];
  const server = createServer((req, res) => {
    if (req.headers.host === 'bookdoc.localhost') {
      const cors = { 'Access-Control-Allow-Origin': APP, 'Access-Control-Allow-Headers': 'Range' };
      if (req.method === 'OPTIONS') return void res.writeHead(204, cors).end();
      const { status = 200, type = 'text/plain', headers = {}, body = '', delay = 0 } = bookdoc(new URL(req.url, 'http://bookdoc.localhost'), req);
      return void setTimeout(() => res.writeHead(status, { 'Content-Type': type, ...cors, ...headers }).end(body), delay);
    }
    const path = normalize(new URL(req.url, 'http://x').pathname);
    served.push(path.replaceAll('\\', '/'));
    const file = join(DIST, path === '\\' || path === '/' ? 'index.html' : path);
    if (!file.startsWith(DIST) || !existsSync(file)) return res.writeHead(404).end();
    // Tauri chỉ gửi CSP kèm trang HTML, nên Web Worker không có CSP. Làm đúng như vậy.
    const headers = { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' };
    if (extname(file) === '.html') headers['Content-Security-Policy'] = csp;
    res.writeHead(200, headers);
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const APP = `http://127.0.0.1:${server.address().port}`;

  const profile = mkdtempSync(join(tmpdir(), 'bokstorage-edge-'));
  const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', `--host-resolver-rules=MAP bookdoc.localhost:80 127.0.0.1:${server.address().port}`, '--window-size=1280,820', '--disable-accelerated-2d-canvas', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
    if (url.origin === APP || url.host === 'bookdoc.localhost') {
      // Trang vừa bỏ request này, ví dụ đổi sang bài khác khi ảnh chưa nạp xong.
      return void send('Fetch.continueRequest', { requestId }).catch(() => {});
    }
    if (/^https?:/.test(request.url)) outside.push(request.url);
    void send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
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
  const calls = (command) => js((c) => JSON.parse(sessionStorage.st).calls.filter((x) => x[0] === c).map((x) => x[1]), command);

  await send('Page.enable');
  // Không ở trên cùng thì Edge ngừng vẽ khung hình, requestAnimationFrame đứng yên.
  await send('Page.bringToFront');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
  if (fake) await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__fake = (${fake})()` });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${fakeTauri})(${JSON.stringify(docs)})` });
  await send('Page.navigate', { url: APP });

  /** Đóng Edge, in kết quả rồi thoát. */
  const finish = async () => {
    ws.close();
    edge.kill();
    server.close();
    await sleep(500);
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (e) {
      // Edge chưa buông file: không phải lỗi của app.
      console.log(`Chưa xóa được thư mục tạm ${profile}: ${e.code}`);
    }
    console.log(failed ? `\n${failed} chỗ sai.` : '\nĐạt hết.');
    process.exitCode = failed ? 1 : 0;
  };
  return { APP, served, outside, problems, send, js, sleep, until, check, shot, centerOf, mouse, click, key, calls, finish };
}
