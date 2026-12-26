/**
 * Tạo lại src-tauri/mau/mau.mp4 (H.264, AAC, khoảng 4 giây) bằng Edge chạy ẩn, vì máy không cần có ffmpeg.
 * Chỉ chạy khi cần đổi mẫu: npm run build, rồi node scripts/tao-mau-video.mjs
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openApp } from './edge-an.mjs';

const app = await openApp({ docs: [], bookdoc: () => ({}) });
try {
  const video = await app.js(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
    const pen = canvas.getContext('2d');
    let n = 0;
    const draw = setInterval(() => {
      pen.fillStyle = `hsl(${(n++ * 3) % 360} 70% 40%)`;
      pen.fillRect(0, 0, 320, 180);
      pen.fillStyle = 'white';
      pen.font = '40px sans-serif';
      pen.fillText(`${(n / 25).toFixed(1)} s`, 110, 105);
    }, 40);
    // Tiếng đi thẳng vào bản ghi, không qua loa: AudioContext đứng chờ khi trang chạy ẩn.
    const sound = new MediaStreamTrackGenerator({ kind: 'audio' });
    const writer = sound.writable.getWriter();
    let at = 0;
    const beep = setInterval(() => {
      for (; at < performance.now() * 1000 - start + 100_000; at += 10_000) {
        const wave = Float32Array.from({ length: 480 }, (_, i) => 0.05 * Math.sin((2 * Math.PI * 440 * (at * 0.048 + i)) / 48_000));
        void writer.write(new AudioData({ format: 'f32', sampleRate: 48_000, numberOfFrames: 480, numberOfChannels: 1, timestamp: at, data: wave }));
      }
    }, 20);
    const start = performance.now() * 1000;
    const stream = new MediaStream([...canvas.captureStream(25).getTracks(), sound]);
    const type = 'video/mp4;codecs=avc1.42E01E,mp4a.40.2';
    if (!MediaRecorder.isTypeSupported(type)) return { error: 'Edge này không ghi được MP4' };
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 60_000, audioBitsPerSecond: 32_000 });
    const parts = [];
    recorder.ondataavailable = (e) => parts.push(e.data);
    const stopped = new Promise((r) => (recorder.onstop = r));
    recorder.start();
    await new Promise((r) => setTimeout(r, 4000));
    recorder.stop();
    await stopped;
    clearInterval(draw);
    clearInterval(beep);
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    return { type: recorder.mimeType, data: btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')) };
  });
  if (video.error) throw new Error(video.error);
  const bytes = Buffer.from(video.data, 'base64');
  writeFileSync(join(import.meta.dirname, '../src-tauri/mau/mau.mp4'), bytes);
  console.log(video.type, bytes.length, 'byte');
} finally {
  await app.finish();
}
