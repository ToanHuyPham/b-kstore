/**
 * Đo RAM của app thật ở từng màn hình, trong thư mục tạm: màn hình chính, đọc chữ, viết, PDF lớn, sau khi đóng PDF, thu nhỏ cửa sổ.
 * Cửa sổ app có hiện lên. Đóng BokStorage và đừng chạy khi đang chơi game.
 *
 *   node scripts/do-ram.mjs <bokstorage.exe> <PDF lớn> [cờ WebView2 muốn thử thêm]
 *
 * PDF lớn tạo bằng scripts/tao-pdf-thu.mjs. Số là MB, cột Memory của Task Manager, gồm mọi tiến trình WebView2 của app.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { addFile, check, files, finish, library, memory, open, openDoc, sleep } from './app-that.mjs';

const BIG = resolve(process.argv[3]);
const FLAGS = process.argv[4] ?? '';
const SW = { minimize: 6, restore: 9 };

let w;
try {
  w = await open(FLAGS);
  const rows = {};
  const measure = async (name, wait = 4000) => {
    await sleep(wait);
    rows[name] = memory(w.app.pid).mb;
  };
  /** Thu nhỏ hay mở lại cửa sổ chính. */
  const show = (how) =>
    execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `Add-Type -Name W -Namespace U -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);'; [U.W]::ShowWindow((Get-Process -Id ${w.app.pid}).MainWindowHandle, ${SW[how]})`,
    ]);
  const home = () => w.js(() => document.querySelector('.side-list button').click());

  await w.invoke('library_create', { path: library });
  await w.js(() => location.reload());
  await w.until('màn hình chính', () => document.querySelector('h1')?.textContent === 'Thư viện');
  await measure('màn hình chính');

  const book = (await w.invoke('book_create', { request_id: 'r', title: 'Đo RAM', description: '', tags: [] })).value;
  const section = book.sections[0].id;
  const text = join(files, 'Bài dài.md');
  writeFileSync(text, Array.from({ length: 3000 }, (_, i) => `## Phần ${i}\n\nĐoạn chữ số ${i}, dài vừa phải để đo bộ nhớ khi đọc.\n`).join('\n'));
  for (const [path, converted] of [[text, null], [BIG, { page_count: 386, texts: [] }]]) {
    const added = await addFile(w, section, path, converted);
    if (added.error) throw new Error(JSON.stringify(added.error));
  }
  await w.js(() => location.reload());
  await openDoc(w, 'Bài dài');
  await w.until('bài đọc', () => document.querySelector('iframe')?.contentDocument?.querySelectorAll('p').length > 100);
  await measure('đọc bài chữ dài');
  await home();
  await openDoc(w, 'pdf-300mb');
  await w.until('Trang đầu', () => !!document.querySelector('.pdf-page canvas'));
  await measure('PDF, Trang đầu');
  const max = await w.js(() => {
    const b = document.querySelector('.scroll.read');
    return b.scrollHeight - b.clientHeight;
  });
  let peak = { total: 0 };
  let slowest = 0;
  for (let i = 0; i <= 193; i++) {
    const t0 = Date.now();
    await w.js((y) => void (document.querySelector('.scroll.read').scrollTop = y), (max * i) / 193);
    await w.js(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    slowest = Math.max(slowest, Date.now() - t0);
    await sleep(200);
    if (i % 12 !== 0 && i !== 193) continue;
    const { mb } = memory(w.app.pid);
    if (mb.total > peak.total) peak = mb;
  }
  rows['PDF, cao nhất khi cuộn hết'] = peak;
  await measure('PDF, ngừng cuộn', 8000);
  await home();
  await w.until('về màn hình chính', () => !document.querySelector('.pdf-page'));
  await measure('đóng PDF', 10_000);
  show('minimize');
  await measure('thu nhỏ cửa sổ', 15_000);
  show('restore');
  await measure('mở lại cửa sổ', 5000);
  const drawn = await Promise.race([w.js(() => new Promise((r) => requestAnimationFrame(() => r(document.visibilityState)))), sleep(3000)]);
  check('mở lại cửa sổ thì vẽ tiếp', drawn === 'visible', drawn);
  console.log(`Cờ thêm: ${FLAGS || '(không)'}. Khung hình chậm nhất khi cuộn: ${slowest} ms.`);
  console.table(rows);
  check('không có lỗi nào trong trang', w.problems.length === 0, w.problems);
} catch (e) {
  check(e.stack, false);
} finally {
  await finish(w);
}
