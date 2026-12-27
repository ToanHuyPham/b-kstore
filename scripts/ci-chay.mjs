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
const say = (level, title, text) =>
  console.log(`\n::${level} title=${title}::${text.replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')}`);

child.on('close', (code) => {
  const lines = log.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((l) => l.trim() && !/^\s*(Compiling|Downloaded|Downloading|Checking) /.test(l));
  const bad = lines.filter((l) => /^(SAI|error|warning: unused)|panicked|FAILED|ERROR/.test(l));
  if (code) {
    say('error', `${name}: các dòng lỗi`, bad.slice(0, 60).join('\n').slice(0, 12_000) || '(không có)');
    say('error', `${name}: phần cuối`, lines.slice(-90).join('\n').slice(-14_000));
  } else say('notice', `${name}: đạt`, lines.slice(-12).join('\n').slice(-3000));
  const shot = process.env.ANH_LOI;
  if (shot && existsSync(shot)) {
    execFileSync('convert', [shot, '-resize', '900x', '-quality', '35', `${shot}.jpg`]);
    say('notice', `${name}: ảnh`, readFileSync(`${shot}.jpg`).toString('base64'));
  }
  process.exit(code ?? 1);
});
