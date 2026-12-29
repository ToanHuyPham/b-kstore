/**
 * Đo tốc độ của app thật với dữ liệu cỡ lớn, trong thư mục tạm: khởi động, mở Sách, mở và cuộn bài chữ dài, sửa và gõ, mở và cuộn PDF.
 * Cửa sổ app có hiện lên. Đóng BokStorage và đừng chạy khi đang chơi game.
 *
 *   node scripts/do-toc-do.mjs <bokstorage.exe> [PDF lớn] [số lần giả chậm CPU, mặc định 1]
 *
 * PDF lớn tạo bằng scripts/tao-pdf-thu.mjs. Muốn so hai bản thì chạy xen kẽ vài lượt, vì số dao động theo việc khác trên máy.
 */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { check, files, finish, library, memory, open, openDoc, sleep } from './app-that.mjs';

const BIG = process.argv[3] ? resolve(process.argv[3]) : null;
const SLOW = Number(process.argv[4] ?? 1);
/** Cửa sổ bị che vẫn vẽ đủ khung hình, để vừa đo vừa dùng máy được. */
const FLAGS = '--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-features=CalculateNativeWinOcclusion';
const LINE = 'Docker đóng gói app cùng mọi thứ nó cần thành một image, chạy ở máy nào cũng như nhau. ';

const text = (n) => Array.from({ length: n }, (_, i) => (i % 12 ? `Đoạn ${i}. ${LINE.repeat(1 + (i % 4)).trim()}` : `## Phần ${i / 12 + 1}`)).join('\n\n');

/** PDF nhiều chữ: `count` Trang A4, mỗi Trang 55 dòng, mỗi dòng 5 mẩu chữ rời như PDF xuất từ Word. */
function textPdf(count) {
  const parts = ['%PDF-1.7\n'];
  const offsets = [];
  let at = parts[0].length;
  const add = (body) => {
    offsets.push(at);
    const s = `${offsets.length} 0 obj\n${body}\nendobj\n`;
    parts.push(s);
    at += s.length;
  };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Count ${count} /Kids [${Array.from({ length: count }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (let n = 0; n < count; n++) {
    let s = '';
    for (let y = 0; y < 55; y++) for (let x = 0; x < 5; x++) s += `BT /F1 10 Tf ${50 + x * 100} ${790 - y * 14} Td (Trang ${n + 1} dong ${y} mau ${x}) Tj ET\n`;
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${5 + n * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    add(`<< /Length ${s.length} >>\nstream\n${s}endstream`);
  }
  const table = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  return `${parts.join('')}xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${table}trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF`;
}

let w;
try {
  w = await open(FLAGS);
  await w.invoke('library_create', { path: library });
  const samples = [
    ['Bài vừa', text(300)],
    ['Bài dài', text(3000)],
  ];
  for (const [name, body] of samples) writeFileSync(join(files, `${name}.md`), body);
  writeFileSync(join(files, 'PDF chữ.pdf'), textPdf(200), 'latin1');
  for (let i = 0; i < 40; i++) {
    const book = (await w.invoke('book_create', { request_id: `r${i}`, title: `Sách số ${i}`, description: '', tags: [] })).value;
    if (i < 39) continue;
    const pdf = (n) => ({ page_count: n, texts: [] });
    for (const [path, converted] of [...samples.map(([n]) => [join(files, `${n}.md`), null]), [join(files, 'PDF chữ.pdf'), pdf(200)], ...(BIG ? [[BIG, pdf(386)]] : [])]) {
      const { item_id } = (await w.invoke('import_begin', { target: { section_id: book.sections[0].id }, paths: [path] })).value.items[0];
      // Giao diện đọc cả PDF lúc thêm để lấy chữ. Bỏ bước này thì lần mở đầu phải chờ Windows Defender quét, tới 1 giây.
      if (converted) await w.js((id) => fetch(`http://bookdoc.localhost/import/${id}`, { headers: { Range: 'bytes=0-65535' } }).then((r) => r.arrayBuffer()).then(() => {}), item_id);
      const added = await w.invoke('import_commit', { item_id, allow_duplicate: false, converted, failure: null });
      if (added.error) throw new Error(JSON.stringify(added.error));
    }
  }
  await w.close();
  await sleep(1500);

  const rows = {};
  const ms = (name, value) => (rows[name] = { ...rows[name], ...value });
  // Lần mở đầu còn nạp đĩa, lấy lần thứ hai.
  for (const _ of [1, 2]) {
    if (w.app.exitCode === null) throw new Error('App chưa tắt');
    const t0 = Date.now();
    w = await open(FLAGS);
    await w.until('Sách', () => !!document.querySelector('.book-card'));
    const at = await w.js(() => new Promise((r) => new PerformanceObserver((l) => r(performance.timeOrigin + l.getEntries().at(-1).startTime)).observe({ type: 'largest-contentful-paint', buffered: true })));
    ms('khởi động tới khi thấy Thư viện', { ms: Math.round(at - t0) });
    if (_ === 1) {
      await w.close();
      await sleep(1500);
    }
  }
  await sleep(1500);
  rows['màn hình chính'] = { RAM: memory(w.app.pid).mb.total };
  if (SLOW > 1) await w.send('Emulation.setCPUThrottlingRate', { rate: SLOW });

  /** Chạy `act` rồi đếm tới khung hình đầu tiên có `ready`. `kẹt` là lần chặn dài nhất. */
  const time = async (name, act, ready, ...args) => {
    const r = await w.js(
      `async (act, ready, args) => {
        const long = []; const o = new PerformanceObserver((l) => long.push(...l.getEntries().map((e) => e.duration))); o.observe({ type: 'longtask' });
        const go = (0, eval)('(' + act + ')'), ok = (0, eval)('(' + ready + ')');
        await new Promise(requestAnimationFrame);
        const t0 = performance.now();
        go(...args);
        while (!ok()) { if (performance.now() - t0 > 20000) throw new Error('quá 20 giây'); await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); }
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
        const t = performance.now() - t0;
        await new Promise((r) => setTimeout(r, 300)); o.disconnect();
        return { ms: Math.round(t), 'kẹt': Math.round(Math.max(0, ...long)) };
      }`,
      String(act),
      String(ready),
      args,
    );
    ms(name, r);
    await sleep(500);
  };
  /** Cuộn đều `step` px mỗi khung hình. */
  const scroll = async (name, step, n = 240) =>
    ms(
      name,
      await w.js(
        async (step, n) => {
          const box = document.querySelector('.scroll.read');
          const f = [];
          let last = await new Promise(requestAnimationFrame);
          for (let i = 0; i < n; i++) {
            box.scrollTop += step;
            const t = await new Promise(requestAnimationFrame);
            f.push(t - last);
            last = t;
          }
          f.sort((a, b) => a - b);
          const usual = f[n >> 1];
          return { 'khung thường': +usual.toFixed(1), 'khung p95': +f[Math.floor(n * 0.95)].toFixed(1), 'khung tệ nhất': Math.round(f[n - 1]), 'số khung rớt': Math.round(f.reduce((s, x) => s + Math.max(0, x / usual - 1), 0)) };
        },
        step,
        n,
      ),
    );
  const row = (t) => [...document.querySelectorAll('.doc-row')].find((r) => r.textContent.includes(t)).click();
  const text_ready = () => document.querySelector('iframe')?.style.visibility === 'visible';
  const home = () => document.querySelector('.side-list button').click();
  const book_ready = () => !!document.querySelector('.doc-row');
  const home_ready = () => !!document.querySelector('.book-card');
  const back = async () => {
    await w.js(home);
    await w.until('màn hình chính', home_ready);
    await sleep(300);
    await w.js(() => [...document.querySelectorAll('.book-card')].find((b) => b.textContent.includes('Sách số 39')).click());
    await w.until('Sách', book_ready);
    await sleep(300);
  };
  await time('mở Sách', () => [...document.querySelectorAll('.book-card')].find((b) => b.textContent.includes('Sách số 39')).click(), book_ready);
  for (const name of ['Bài vừa', 'Bài dài']) {
    await time(`${name}: mở`, row, text_ready, name);
    await scroll(`${name}: cuộn`, 40);
    ms(`${name}: cuộn`, { RAM: memory(w.app.pid).mb.total });
    await time(`${name}: đổi cỡ chữ`, () => window.dispatchEvent(new KeyboardEvent('keydown', { key: '=', ctrlKey: true, bubbles: true })), () => document.querySelector('iframe').contentDocument.documentElement.dataset.size !== '18');
    await w.js(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', ctrlKey: true, bubbles: true })));
    await sleep(800);
    await time(`${name}: bấm Sửa`, () => [...document.querySelectorAll('.write-acts button')].find((b) => b.textContent.trim() === 'Sửa').click(), () => !!document.querySelector('.ProseMirror p'));
    await sleep(500);
    ms(
      `${name}: gõ một chữ`,
      await w.js(async () => {
        document.querySelector('.ProseMirror').focus();
        const f = [];
        for (let i = 0; i < 30; i++) {
          const t = performance.now();
          document.execCommand('insertText', false, 'a');
          document.querySelector('.ProseMirror').getBoundingClientRect();
          await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
          f.push(performance.now() - t);
        }
        f.sort((a, b) => a - b);
        return { ms: +f[15].toFixed(1), 'khung tệ nhất': Math.round(f[29]) };
      }),
    );
    await time(`${name}: bấm Xong`, () => document.querySelector('.write .top button.primary').click(), text_ready);
    await back();
  }
  for (const name of ['PDF chữ', ...(BIG ? ['pdf-300mb'] : [])]) {
    await time(`${name}: mở`, row, () => !!document.querySelector('.pdf-page canvas'), name);
    await sleep(500);
    await scroll(`${name}: cuộn chậm`, 12);
    await sleep(500);
    await scroll(`${name}: cuộn nhanh`, 120);
    ms(`${name}: cuộn nhanh`, { RAM: memory(w.app.pid).mb.total });
    await back();
  }
  console.table(rows);
  check('không có lỗi nào trong trang', w.problems.length === 0, w.problems);
} catch (e) {
  check(e.stack, false);
} finally {
  await finish(w);
}
