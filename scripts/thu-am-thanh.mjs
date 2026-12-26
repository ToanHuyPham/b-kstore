/**
 * Kiểm nghe MP3, xem MP4 trên Edge chạy ẩn (US-45), với trình phát và CSP thật.
 * Chạy: npm run build, rồi node scripts/thu-am-thanh.mjs [thư mục lưu ảnh chụp]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openApp } from './edge-an.mjs';
import { silentMp3, tryPlay, unknownCodec } from './mau-am-thanh.mjs';

const MP4 = readFileSync(join(import.meta.dirname, '../src-tauri/mau/mau.mp4'));
const files = { 1: silentMp3(1500), 2: MP4, 3: Buffer.alloc(5000, 7), 4: unknownCodec(MP4), 5: MP4.subarray(0, 900) };
const PART = 8 * 1024 * 1024;
let sent = 0;

const app = await openApp({
  docs: [
    { id: 1, title: 'Bài nghe', kind: 'audio' },
    { id: 2, title: 'Bài giảng', kind: 'video' },
    { id: 3, title: 'Hỏng', kind: 'video' },
  ],
  // Như Rust: mỗi lần tối đa 8 MiB, file lớn mà không có Range thì 416.
  bookdoc: (url, req) => {
    const file = files[url.pathname.split('/').pop()];
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (!m || Number(m[1]) >= file.length) return { status: 416, body: '{}' };
    const begin = Number(m[1]);
    const end = Math.min(m[2] ? Number(m[2]) + 1 : Infinity, file.length, begin + PART);
    sent += end - begin;
    const type = file === files[1] ? 'audio/mpeg' : 'video/mp4';
    const headers = { 'Content-Range': `bytes ${begin}-${end - 1}/${file.length}`, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': 'sandbox' };
    return { status: 206, type, headers, body: file.subarray(begin, end) };
  },
  shots: process.argv[2],
});
const { outside, problems, send, js, sleep, until, check, shot, click, centerOf, key, calls } = app;
const state = () => js(() => {
  const m = document.querySelector('.media audio, .media video');
  return m && { at: m.currentTime, long: m.duration, paused: m.paused, rate: m.playbackRate, width: m.videoWidth ?? 0 };
});
const ready = () => until('trình phát', () => document.querySelector('.media audio, .media video')?.readyState >= 2);
const openDoc = async (i) => {
  await until('lưới Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js((n) => document.querySelectorAll('.doc-row')[n].click(), i);
};
const space = () => key(' ', 32);

async function verify() {
  await openDoc(0);
  await ready();
  let s = await state();
  check('MP3 25 phút mở được, không tự phát', s.paused && s.at === 0 && Math.abs(s.long - 1500) < 5, s);
  check('chưa nạp cả file', sent < files[1].length * 0.9, [sent, files[1].length]);
  await click(await centerOf('.rates button:last-child'));
  await space();
  await sleep(1500);
  s = await state();
  check('phím cách phát được ngay sau khi chọn tốc độ 2', !s.paused && s.at > 1.5 && s.rate === 2, s);
  await space();
  await sleep(200);
  check('phím cách lần nữa thì dừng', (await state()).paused);
  await shot('nghe-mp3');
  // Nhảy tới phút 21, nằm ở lần đọc thứ ba của file.
  await js(() => void (document.querySelector('audio').currentTime = 1260));
  await until('tua xong', () => !document.querySelector('audio').seeking && document.querySelector('audio').readyState >= 2);
  await space();
  await sleep(800);
  s = await state();
  check('tua tới phút 21 rồi phát tiếp được', !s.paused && s.at > 1260.5, s);
  await sleep(5000);
  check('đang phát vẫn ghi Chỗ đang đọc', (await calls('reading_save')).some((a) => a.position?.time_ms > 1_260_000), await calls('reading_save'));

  const before = (await state()).at;
  await js(() => (window.old = document.querySelector('audio')) && undefined);
  await key('ArrowRight', 39, 2);
  await until('sang video', () => !!document.querySelector('video'));
  check('sang Tài liệu khác thì dừng, nhả file', await js(() => window.old.paused && !window.old.getAttribute('src')));
  await ready();
  s = await state();
  check('MP4 có hình, giữ tốc độ đã chọn, không tự phát', s.width === 320 && s.rate === 2 && s.paused, s);
  await shot('xem-mp4');
  await space();
  await until('hết video', () => document.querySelector('video').ended);
  await until('Đã đọc', () => JSON.parse(sessionStorage.st).status[2] === 'done');
  check('xem hết video thì thành Đã đọc', true);
  await key('ArrowLeft', 37, 2);
  await until('về bài nghe', () => !!document.querySelector('audio'));
  await ready();
  await until('về đúng giây', (t) => Math.abs(document.querySelector('audio').currentTime - t) < 1.5, before);
  check('mở lại đứng ở giây đang dở, không tự phát', (await state()).paused, [before, await state()]);

  for (const width of [900, 480]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 700, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    check(`${width} px không tràn ngang`, await js(() => document.querySelector('.scroll.read').scrollWidth <= document.querySelector('.scroll.read').clientWidth));
    await shot(`nghe-${width}`);
  }
  await key('ArrowRight', 39, 2);
  await until('sang video', () => !!document.querySelector('video'));
  await key('ArrowRight', 39, 2);
  await until('báo hỏng', () => document.querySelector('main').textContent.includes('Không phát được file này.'));
  check('MP4 hỏng thì báo', true);

  // Bước thử phát lúc thêm file
  const asset = readdirSync(join(import.meta.dirname, '../dist/assets')).find((f) => /^media-.*\.js$/.test(f));
  const attempt = (id, kind) => js(tryPlay, asset, `http://bookdoc.localhost/import/${id}`, kind);
  check('lúc thêm: MP3, MP4 H.264 đạt', (await attempt(1, 'audio')) === 'ok' && (await attempt(2, 'video')) === 'ok', [await attempt(1, 'audio'), await attempt(2, 'video')]);
  check('lúc thêm: kiểu nén lạ và file đứt thì từ chối', (await attempt(4, 'video')) === 'unsupported' && (await attempt(5, 'video')) === 'unsupported', [await attempt(4, 'video'), await attempt(5, 'video')]);
  check('không có lỗi nào trong trang', problems.length === 0, problems);
  check('không xin gì từ mạng', outside.length === 0, outside);
}

try {
  await verify();
} finally {
  await app.finish();
}
