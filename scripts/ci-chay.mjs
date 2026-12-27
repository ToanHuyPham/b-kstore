/**
 * Chạy một lệnh trên GitHub Actions: `node scripts/ci-chay.mjs <tên> <lệnh> [tham số]`.
 * Lệnh lỗi thì đưa phần cuối của log lên thành annotation, để xem được mà không cần đăng nhập. Có `ANH_LOI` thì kèm ảnh màn hình.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const [name, command, ...args] = process.argv.slice(2);
const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]])
  from.on('data', (d) => {
    to.write(d);
    log = (log + d).slice(-400_000);
  });

const LF = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const COLOR = new RegExp(`${String.fromCharCode(27)}[[][0-9;]*m`, 'g');

/** Mỗi annotation chỉ giữ khoảng 4.000 ký tự, mỗi bước tối đa 10 cái mỗi loại, nên cắt thành từng phần có đánh số. */
const say = (level, title, text, max, size = 1200) => {
  for (let i = 0; i < max && i * size < Math.max(text.length, 1); i++) {
    const part = text.slice(i * size, (i + 1) * size).replaceAll('%', '%25').replaceAll(CR, '').replaceAll(LF, '%0A');
    console.log(`${LF}::${level} title=${title} ${i + 1}::${part}`);
  }
};

child.on('close', (code) => {
  const lines = log
    .replace(COLOR, '')
    .split(LF)
    .filter((l) => l.trim() && !l.startsWith('::') && !/WARNING|dbus-daemon|pw.conf|libEGL/.test(l) && !/^ *(Compiling|Downloaded|Downloading|Checking|dist[/])/.test(l))
    .map((l) => l.slice(0, 400));
  const bad = lines.filter((l) => /^(SAI|error)|panicked|FAILED|ERROR|[Ff]ailed|AssertionError/.test(l));
  if (code) {
    say('error', `${name}: các dòng lỗi`, bad.slice(0, 60).join(LF) || '(không có)', 4);
    say('error', `${name}: phần cuối`, lines.slice(-90).join(LF).slice(-7000), 6);
  } else say('notice', `${name}: đạt`, lines.slice(-12).join(LF).slice(-1200), 1);
  const shot = process.env.ANH_LOI;
  if (shot && existsSync(shot)) {
    execFileSync('convert', [shot, '-resize', '760x', '-colorspace', 'Gray', '-quality', '30', `${shot}.jpg`]);
    say('warning', `${name}: ảnh`, readFileSync(`${shot}.jpg`).toString('base64'), 10, 3900);
  }
  process.exit(code ?? 1);
});
