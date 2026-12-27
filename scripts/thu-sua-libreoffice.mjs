/**
 * Kiểm Sửa bằng LibreOffice trên app thật với LibreOffice thật (US-40): `node scripts/thu-sua-libreoffice.mjs <bokstorage>`.
 * Chỉ dùng trên Linux, cần `xdotool`, `wmctrl` và một trình quản lý cửa sổ. Gõ phím vào cửa sổ LibreOffice như người dùng.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addFile, addWord, check, files, finish, library, open, openDoc, sleep, temp } from './app-that.mjs';

// Hồ sơ LibreOffice của "người dùng" nằm trong thư mục tạm. Tắt sẵn hai hộp thoại hỏi han của lần đầu.
const profile = join(temp, 'libreoffice/4/user');
mkdirSync(profile, { recursive: true });
const off = (path, name) => `<item oor:path="/org.openoffice.Office.Common/${path}"><prop oor:name="${name}" oor:op="fuse"><value>false</value></prop></item>`;
writeFileSync(
  join(profile, 'registrymodifications.xcu'),
  `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
${off('Misc', 'ShowTipOfTheDay')}
${off('Save/Document', 'WarnAlienFormat')}
</oor:items>`,
);

const SAMPLES = join(import.meta.dirname, '../src-tauri/tests/mau-office');
const xdo = (...args) => execFileSync('xdotool', args, { encoding: 'utf8', timeout: 60_000 }).trim();
/** Đưa cửa sổ LibreOffice có `title` lên trước. */
const focus = (title) => xdo('search', '--sync', '--onlyvisible', '--name', title, 'windowactivate', '--sync');
const workFile = (ext) => {
  const dir = join(library, 'drafts');
  const found = existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(ext) && !f.includes('.~lock')) : [];
  return found.length === 1 ? join(dir, found[0]) : null;
};
const waitFor = async (what, fn, seconds = 40) => {
  const start = Date.now();
  while (Date.now() - start < seconds * 1000) {
    if (await fn()) return Date.now() - start;
    await sleep(200);
  }
  throw new Error(`Chờ ${seconds} giây mà không thấy: ${what}`);
};

let w;
const press = (name) => w.js((n) => [...document.querySelectorAll('main button, aside button')].find((b) => b.textContent.trim() === n).click(), name);
const bar = () => w.js(() => document.querySelector('.old-bar')?.textContent ?? '');
const shown = () => w.js(() => (document.querySelector('iframe')?.contentDocument?.body?.textContent ?? '') + [...document.querySelectorAll('.sheet-row, .textLayer')].map((e) => e.textContent).join(' '));

try {
  w = await open();
  await w.invoke('library_create', { path: library });
  const book = (await w.invoke('book_create', { request_id: crypto.randomUUID(), title: 'Sửa LibreOffice', description: '', tags: [] })).value;
  const section = book.sections[0].id;
  const put = (from, name) => (copyFileSync(join(SAMPLES, from), join(files, name)), join(files, name));
  const word = (await addWord(w, section, put('word.docx', 'Tờ Word.docx'))).value.document.id;
  const sheet = (await addFile(w, section, put('excel.xlsx', 'Bảng Excel.xlsx'))).value.document.id;
  await w.send('Page.reload');
  await sleep(500);

  for (const [title, window, ext, id, typed] of [
    ['Tờ Word', 'LibreOffice Writer', '.docx', word, 'LuuLan'],
    ['Bảng Excel', 'LibreOffice Calc', '.xlsx', sheet, 'LuuLan'],
  ]) {
    await w.js(() => document.querySelector('.side .row').click());
    await openDoc(w, title);
    await waitFor('nút Sửa', () => w.js(() => [...document.querySelectorAll('aside button')].some((x) => x.textContent.trim() === 'Sửa bằng LibreOffice')));
    await press('Sửa bằng LibreOffice');
    await waitFor('dải báo', async () => (await bar()).includes('Đang sửa bằng LibreOffice'));
    await waitFor('bản làm việc', () => workFile(ext));
    focus(window);
    await sleep(3000);
    for (const n of [1, 2]) {
      focus(window);
      xdo('type', '--delay', '60', `${typed}${n} `);
      if (ext === '.xlsx') xdo('key', 'Return');
      await sleep(500);
      xdo('key', 'ctrl+s');
      const ms = await waitFor(`bản lưu lần ${n} của ${title}`, async () => (await shown()).includes(`${typed}${n}`));
      check(`${title}: lưu lần ${n} thì bản mới về trong 10 giây (${ms} ms)`, ms < 10_000);
    }
    const olds = (await w.invoke('revisions_list', { document_id: id })).value;
    check(`${title}: hai lần lưu, một Bản cũ`, olds.length === 1 && olds[0].reason === 'office', olds);
    check(`${title}: còn mở thì lần sửa còn`, (await bar()).includes('Đang sửa bằng'), await bar());
    execFileSync('wmctrl', ['-c', window]);
    await waitFor('hết lần sửa', async () => (await bar()) === '');
    check(`${title}: đóng file thì hết lần sửa, drafts/ sạch`, workFile(ext) === null);
  }
  check('đóng app', await w.close());
} catch (e) {
  check(String(e), false, e.stack);
  // Hộp thoại của LibreOffice không có trong ảnh chụp trang app, nên chụp cả màn hình.
  if (process.env.ANH_LOI) execFileSync('import', ['-window', 'root', process.env.ANH_LOI]);
  w?.app.kill();
}
await finish();
