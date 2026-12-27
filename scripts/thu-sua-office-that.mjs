/**
 * Kiểm Sửa bằng Office trên app thật với Word, Excel, PowerPoint thật (US-40), trong thư mục tạm. Mở cửa sổ app và Office,
 * mất khoảng 2 phút. Hãy đóng BokStorage và Office trước, đừng chạy khi đang chơi game.
 *
 *   npm run tauri build -- --no-bundle
 *   node scripts/thu-sua-office-that.mjs <bokstorage.exe> [file .docx lớn để đo thời gian lấy bản mới]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addFile, addWord, check, files, finish, library, open, openDoc, sleep } from './app-that.mjs';

if (/^(winword|excel|powerpnt)\.exe/im.test(execFileSync('tasklist', { encoding: 'utf8' }))) throw new Error('Office đang mở. Hãy lưu rồi đóng Word, Excel, PowerPoint.');

const SAMPLES = join(import.meta.dirname, '../src-tauri/tests/mau-office');
const SCRIPT = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(import.meta.dirname, 'sua-office.ps1')];
/** Làm một việc trong Office như người dùng. */
const user = (app, path, what, text = '') =>
  execFileSync('powershell', [...SCRIPT, '-App', app, '-Path', path, '-Do', what, '-Text', text], { encoding: 'utf8' });
/** Bản làm việc duy nhất đang có trong drafts/. */
const workFile = (ext) => {
  const dir = join(library, 'drafts');
  const found = existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(ext) && !f.includes('~$')) : [];
  return found.length === 1 ? join(dir, found[0]) : null;
};
const waitFor = async (what, fn, seconds = 30) => {
  const start = Date.now();
  while (Date.now() - start < seconds * 1000) {
    const v = await fn();
    if (v) return { v, ms: Date.now() - start };
    await sleep(200);
  }
  throw new Error(`Chờ ${seconds} giây mà không thấy: ${what}`);
};

let w;
const press = (name) => w.js((n) => [...document.querySelectorAll('main button, aside button')].find((b) => b.textContent.trim() === n).click(), name);
const bar = () => w.js(() => document.querySelector('.old-bar')?.textContent ?? '');
/** Chữ đang hiện: Khung đọc, bảng tính hoặc lớp chữ của PDF. */
const shown = () => w.js(() => (document.querySelector('iframe')?.contentDocument?.body?.textContent ?? '') + [...document.querySelectorAll('.sheet-row, .textLayer')].map((e) => e.textContent).join(' '));
const olds = async (id) => (await w.invoke('revisions_list', { document_id: id })).value;
const home = () => w.js(() => document.querySelector('.side .row').click());

try {
  w = await open();
  await w.invoke('library_create', { path: library });
  const book = (await w.invoke('book_create', { request_id: crypto.randomUUID(), title: 'Sửa Office', description: '', tags: [] })).value;
  const section = book.sections[0].id;
  const put = (from, name) => (copyFileSync(join(SAMPLES, from), join(files, name)), join(files, name));

  const word = (await addWord(w, section, put('word.docx', 'Tờ Word.docx'))).value.document.id;
  const sheet = (await addFile(w, section, put('excel.xlsx', 'Bảng Excel.xlsx'))).value.document.id;
  const slide = (await addFile(w, section, put('powerpoint.pptx', 'Bài PowerPoint.pptx'), { page_count: 1, texts: [] }, true)).value.document.id;
  const web = put('word.docx', 'Tải về.docx');
  writeFileSync(`${web}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
  const begun = (await w.invoke('import_begin', { target: { section_id: section }, paths: [web] })).value.items[0];
  await w.invoke('import_commit', { item_id: begun.item_id, allow_duplicate: true, converted: { html: '<p>Tải về</p>' }, failure: null });
  await w.send('Page.reload');
  await sleep(500);

  for (const [app, title, button, ext, id] of [
    ['word', 'Tờ Word', 'Sửa bằng Word', '.docx', word],
    ['excel', 'Bảng Excel', 'Sửa bằng Excel', '.xlsx', sheet],
    ['powerpoint', 'Bài PowerPoint', 'Sửa bằng PowerPoint', '.pptx', slide],
  ]) {
    await home();
    await openDoc(w, title);
    await waitFor(button, () => w.js((b) => [...document.querySelectorAll('aside button')].some((x) => x.textContent.trim() === b), button));
    await press(button);
    await waitFor('dải báo', async () => (await bar()).includes('Đang sửa bằng'));
    const { v: path } = await waitFor('bản làm việc', () => workFile(ext));
    for (const n of [1, 2]) {
      user(app, path, 'luu', ` Lưu lần ${n}`);
      const { ms } = await waitFor(`bản lưu lần ${n} của ${app}`, async () => (await shown()).replace(/\s/g, '').includes(`Lưulần${n}`));
      check(`${app}: lưu lần ${n} thì bản mới về trong 10 giây (${ms} ms)`, ms < 10_000);
    }
    check(`${app}: hai lần lưu, một Bản cũ`, (await olds(id)).length === 1 && (await olds(id))[0].reason === 'office', await olds(id));
    check(`${app}: còn mở thì lần sửa còn`, (await bar()).includes('Đang sửa bằng'), await bar());
    const blocked = await w.invoke('import_begin', { target: { document_id: id }, paths: [web] });
    check(`${app}: đang sửa thì không Thay file`, blocked.error?.code === 'DOCUMENT_EDITING', blocked);
    user(app, path, 'dong');
    await waitFor('hết lần sửa', async () => (await bar()) === '');
    check(`${app}: đóng file thì hết lần sửa, drafts/ sạch`, workFile(ext) === null);
  }

  // Lưu kèm password, rồi bỏ.
  await home();
  await openDoc(w, 'Tờ Word');
  await waitFor('nút', () => w.js(() => [...document.querySelectorAll('aside button')].some((x) => x.textContent.trim() === 'Sửa bằng Word')));
  await press('Sửa bằng Word');
  let { v: path } = await waitFor('bản làm việc', () => workFile('.docx'));
  user('word', path, 'password');
  await waitFor('báo password', async () => (await bar()).includes('Không lấy được bản mới.'));
  check('lưu kèm password: báo lý do, giữ bản đang dùng', (await bar()).includes('password') && (await shown()).includes('Lưu lần 2') && !(await shown()).includes('khoa'), await bar());
  user('word', path, 'dong');
  await sleep(5000);
  check('đóng rồi vẫn còn dải báo để Mở lại', (await bar()).includes('Không lấy được bản mới.'));
  await press('Bỏ bản chưa lấy được');
  await waitFor('hết dải báo', async () => (await bar()) === '');

  // Tắt app khi đang sửa, lưu rồi đóng trong Word, mở lại app thì lấy nốt.
  await press('Sửa bằng Word');
  ({ v: path } = await waitFor('bản làm việc', () => workFile('.docx')));
  await waitFor('dải báo', async () => (await bar()).includes('Đang sửa bằng'));
  check('đóng app khi đang sửa', await w.close());
  user('word', path, 'luu', ' Lưu lúc app tắt');
  user('word', path, 'dong');
  w = await open();
  await openDoc(w, 'Tờ Word');
  await waitFor('bản lưu lúc app tắt', async () => (await shown()).includes('Lưu lúc app tắt'));
  await waitFor('hết lần sửa', async () => (await bar()) === '' && workFile('.docx') === null);
  check('mở lại app thì lấy nốt bản đã lưu, rồi hết lần sửa', true);

  if (process.argv[3]) {
    copyFileSync(process.argv[3], join(files, 'Tờ lớn.docx'));
    const big = await addWord(w, section, join(files, 'Tờ lớn.docx'));
    check('thêm file Word lớn', !big.error, big.error);
    await home();
    await openDoc(w, 'Tờ lớn');
    await waitFor('nút', () => w.js(() => [...document.querySelectorAll('aside button')].some((x) => x.textContent.trim() === 'Sửa bằng Word')));
    await press('Sửa bằng Word');
    ({ v: path } = await waitFor('bản làm việc', () => workFile('.docx')));
    user('word', path, 'luu', ' Lưu file lớn');
    const { ms } = await waitFor('bản lưu của file lớn', async () => (await shown()).includes('Lưu file lớn'), 60);
    check(`file ${Math.round(statSync(path).size / 1024 / 1024)} MB: bản mới về trong 10 giây (${ms} ms)`, ms < 10_000);
    user('word', path, 'dong');
    await waitFor('hết lần sửa', async () => (await bar()) === '');
  }

  // File tải từ mạng: Word mở ở Protected View. Lần sửa phải còn đó khi người dùng chưa bấm Enable Editing.
  await home();
  await openDoc(w, 'Tải về');
  await waitFor('nút', () => w.js(() => [...document.querySelectorAll('aside button')].some((x) => x.textContent.trim() === 'Sửa bằng Word')));
  await press('Sửa bằng Word');
  ({ v: path } = await waitFor('bản làm việc', () => workFile('.docx')));
  await sleep(12_000);
  const state = execFileSync('powershell', ['-NoProfile', '-Command', `$w=[Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application'); "$($w.ProtectedViewWindows.Count)/$(@($w.Documents | Where-Object { $_.FullName -eq '${path.replaceAll("'", "''")}' }).Count)"; try{ $f=[IO.File]::Open('${path.replaceAll("'", "''")}','Open','Write','ReadWrite'); $f.Close(); 'ranh' }catch{ 'khoa' }; if($w.ProtectedViewWindows.Count){ $w.ProtectedViewWindows.Item(1).Close() }`], { encoding: 'utf8' }).trim().split(/\s+/);
  // Chỉ đếm bản làm việc, vì Word có thể tự mở lại tài liệu khác của người dùng.
  console.log(`   Protected View/Documents, file: ${state.join(' ')}`);
  check('file từ mạng mở ở Protected View, lần sửa vẫn còn', state[0] === '1/0' && existsSync(path), state);
  await waitFor('hết lần sửa sau khi đóng Protected View', async () => (await bar()) === '', 20).then(
    () => check('đóng Protected View thì hết lần sửa', true),
    () => check('đóng Protected View thì hết lần sửa', false, 'còn'),
  );
  check('không có lỗi nào trong trang', w.problems.length === 0, w.problems);
  check('đóng app', await w.close());
} catch (e) {
  check(e.stack, false);
} finally {
  // Hỏng giữa chừng thì đóng file mẫu còn mở, không để Office lại cho người dùng.
  for (const [app, ext] of [['word', '.docx'], ['excel', '.xlsx'], ['powerpoint', '.pptx']]) {
    const path = workFile(ext);
    if (path) spawnSync('powershell', [...SCRIPT, '-App', app, '-Path', path, '-Do', 'dong'], { stdio: 'ignore', timeout: 40_000 });
  }
  // Lúc bắt đầu không có Office nào chạy, nên cửa sổ trống còn lại là của lần kiểm này. Không có /F: chỉ như bấm X.
  for (const image of ['WINWORD.EXE', 'EXCEL.EXE', 'POWERPNT.EXE']) spawnSync('taskkill', ['/IM', image], { stdio: 'ignore' });
  await finish(w);
}
