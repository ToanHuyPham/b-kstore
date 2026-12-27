/**
 * Kiểm app thật khi WebView2 sập, trong thư mục tạm: trang sập thì tự nạp lại; đồ họa sập thì app tự mở lại một lần,
 * từ đó để đồ họa ở tiến trình riêng, và sập nữa thì tự hồi phục.
 * Cửa sổ app có hiện lên. Đóng BokStorage và đừng chạy khi đang chơi game.
 *
 *   node scripts/thu-sap.mjs <bokstorage.exe>
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { attach, check, finish, library, memory, open, sleep, temp } from './app-that.mjs';

const atHome = () => document.querySelector('h1')?.textContent === 'Thư viện';
const pids = () =>
  [...execFileSync('tasklist', ['/FI', 'IMAGENAME eq bokstorage.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' }).matchAll(/"bokstorage\.exe","(\d+)"/gi)].map((m) => Number(m[1]));

let w;
let again;
try {
  w = await open();
  await w.invoke('library_create', { path: library });
  await w.js(() => location.reload());
  await w.until('màn hình chính', atHome);
  check('đồ họa chạy chung tiến trình', !memory(w.app.pid).mb['gpu-process']);

  await w.js(() => void (window.truoc = true));
  void w.send('Page.crash');
  await sleep(3000);
  let page = await attach();
  await page.until('màn hình chính sau khi trang sập', atHome);
  check('trang sập thì tự nạp lại, app không mở lại', !(await page.js(() => window.truoc)) && pids()[0] === w.app.pid);

  await page.crashGpu();
  await sleep(4000);
  [again] = pids();
  check('đồ họa sập thì app tự mở lại', again !== undefined && again !== w.app.pid, pids());
  check('nhớ là phải để đồ họa riêng', existsSync(join(temp, 'BokStorage', 'gpu-rieng')));
  page = await attach();
  await page.until('màn hình chính sau khi mở lại', atHome);
  check('mở lại đúng Thư viện, đồ họa ở tiến trình riêng', memory(again).mb['gpu-process'] > 0, memory(again).mb);

  await page.crashGpu();
  await sleep(3000);
  check('sập nữa thì tự hồi phục, không mở lại app', (await page.js(atHome)) && pids()[0] === again);
} catch (e) {
  check(e.stack, false);
} finally {
  if (again && again !== w.app.pid) process.kill(again);
  await finish(w);
}
