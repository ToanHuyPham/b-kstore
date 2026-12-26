// Tạo một file PDF khoảng 300 MB để đo bộ nhớ khi đọc (scripts/thu-app-that.mjs): mỗi Trang là một ảnh xám giống trang scan, kèm một dòng chữ.
// File không theo dạng "linearized", giống phần lớn PDF thật: bảng xref nằm ở cuối file.
//
//   node scripts/tao-pdf-thu.mjs [đường dẫn ra] [số MB]
//
// Mặc định ghi ra %LOCALAPPDATA%\BookStore-dev\thu\pdf-300mb.pdf, ngoài OneDrive và ngoài Thư viện thật.

import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';

const out = process.argv[2] ?? join(process.env.LOCALAPPDATA, 'BookStore-dev', 'thu', 'pdf-300mb.pdf');
const targetBytes = Number(process.argv[3] ?? 300) * 1024 * 1024 - 64 * 1024;

// Ảnh 1240 x 1754 điểm, tức A4 ở 150 dpi.
const W = 1240;
const H = 1754;
const VARIANTS = 12;

/** Số ngẫu nhiên có hạt giống, để lần nào chạy cũng ra cùng một file. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Ảnh xám: nền giấy lốm đốm, các dòng "chữ" là khối đậm nhạt ngẫu nhiên. */
function scanImage(seed) {
  const rand = rng(seed);
  const px = new Uint8Array(W * H);
  for (let i = 0; i < px.length; i++) px[i] = rand() < 0.12 ? 228 + ((rand() * 24) | 0) : 250;
  for (let y = 120; y < H - 120; y += 34) {
    let x = 110;
    while (x < W - 110) {
      const word = 20 + ((rand() * 90) | 0);
      for (let yy = y; yy < y + 18; yy++) {
        for (let xx = x; xx < Math.min(x + word, W - 110); xx++) {
          if (rand() < 0.55) px[yy * W + xx] = (rand() * 90) | 0;
        }
      }
      x += word + 12;
    }
  }
  return deflateSync(px, { level: 6 });
}

mkdirSync(dirname(out), { recursive: true });
const images = Array.from({ length: VARIANTS }, (_, i) => scanImage(i + 1));
const avg = images.reduce((n, b) => n + b.length, 0) / images.length;
const pages = Math.floor(targetBytes / (avg + 400));
console.log(`Ảnh nén trung bình ${(avg / 1024).toFixed(0)} KB, tạo ${pages} Trang`);

const fd = openSync(out, 'w');
let pos = 0;
const offsets = [];
const write = (data) => {
  const buf = typeof data === 'string' ? Buffer.from(data, 'latin1') : data;
  writeSync(fd, buf);
  pos += buf.length;
};
const obj = (num, body) => {
  offsets[num] = pos;
  write(`${num} 0 obj\n`);
  for (const part of body) write(part);
  write('\nendobj\n');
};

// Số đối tượng: 1 Catalog, 2 Pages, 3 Font; Trang k có đối tượng 4+3k (Page), 5+3k (nội dung), 6+3k (ảnh).
write('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
const kids = Array.from({ length: pages }, (_, k) => `${4 + 3 * k} 0 R`).join(' ');
obj(2, [`<< /Type /Pages /Count ${pages} /Kids [${kids}] >>`]);
obj(3, ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']);
for (let k = 0; k < pages; k++) {
  const [page, content, image] = [4 + 3 * k, 5 + 3 * k, 6 + 3 * k];
  obj(page, [
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${content} 0 R ` +
      `/Resources << /Font << /F1 3 0 R >> /XObject << /Im ${image} 0 R >> >> >>`,
  ]);
  const text = `q 595 0 0 842 0 0 cm /Im Do Q BT /F1 14 Tf 60 40 Td (Trang ${k + 1} / ${pages}) Tj ET`;
  obj(content, [`<< /Length ${text.length} >>\nstream\n${text}\nendstream`]);
  const img = images[k % VARIANTS];
  obj(image, [
    `<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceGray ` +
      `/BitsPerComponent 8 /Filter /FlateDecode /Length ${img.length} >>\nstream\n`,
    img,
    '\nendstream',
  ]);
}

const count = 4 + 3 * pages;
const xref = pos;
write(`xref\n0 ${count}\n0000000000 65535 f \n`);
for (let n = 1; n < count; n++) write(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
write(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
closeSync(fd);
console.log(`${out}: ${(pos / 1024 / 1024).toFixed(1)} MB, ${pages} Trang`);
