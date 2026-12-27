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
/** Mỗi annotation chỉ giữ khoảng 4.000 ký tự và mỗi bước có tối đa 10 cái mỗi loại, nên cắt thành từng phần có đánh số. */
const say = (level, title, text, max = 6) => {
  const parts = text.match(/[^]{1,1200}/g) ?? ['(trống)'];
  const bytes = level === 'notice' && title.endsWith('ảnh') ? text.match(/.{1,3900}/g) : parts;
  bytes.slice(0, max).forEach((part, i) =>
    console.log(`
::${level} title=${title} ${i + 1}::${part.replaceAll('%', '%25').replaceAll('', '').replaceAll('
', '%0A')}`),
  );
};

child.on('close', (code) => {
  const lines = log.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((l) => l.trim() && !/^\s*(Compiling|Downloaded|Downloading|Checking) /.test(l));
  const bad = lines.filter((l) => !l.startsWith('::') && /^(SAI|error|warning: unused)|panicked|FAILED|ERROR|[Ff]ailed|AssertionError/.test(l));
  if (code) {
    say('error', `${name}: các dòng lỗi`, bad.slice(0, 60).join('\n').slice(0, 12_000) || '(không có)');
    say('error', `${name}: phần cuối`, lines.slice(-90).join('\n').slice(-14_000));
  } else say('notice', `${name}: đạt`, lines.slice(-12).join('\n').slice(-3000));
  const shot = process.env.ANH_LOI;
  if (shot && existsSync(shot)) {
    execFileSync('convert', [shot, '-resize', '760x', '-colorspace', 'Gray', '-quality', '30', `${shot}.jpg`]);
    say('notice', `${name}: ảnh`, readFileSync(`${shot}.jpg`).toString('base64'), 10);
  }
  process.exit(code ?? 1);
});
