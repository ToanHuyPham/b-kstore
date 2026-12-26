/**
 * Kiểm màn hình Đọc PDF, slide và Đúng bố cục trên Edge chạy ẩn (US-15, US-16, US-43). PDF mẫu được tạo ngay trong file này.
 * Chạy: npm run build, rồi node scripts/thu-doc-pdf.mjs [thư mục lưu ảnh chụp]
 * Bộ nhớ khi đọc PDF lớn thì đo trên app thật bằng scripts/thu-app-that.mjs.
 */
import { openApp } from './edge-an.mjs';

/** PDF mẫu 12 Trang A4: chữ thật, link, mục lục, một Trang nằm ngang, một Trang ảnh JPEG 2000, chữ CJK, và 30 MB độn. */
function samplePdf() {
  const objects = [];
  const add = (body) => objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1')) && objects.length;
  const stream = (dict, data) =>
    Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, 'latin1'), Buffer.from(data), Buffer.from('\nendstream')]);
  const catalog = add('');
  const tree = add('');
  // Font không nhúng trong file: Helvetica lấy của Windows, hai font sau cần dữ liệu đi kèm pdf.js.
  const latin = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const signs = add('<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats >>');
  const cidFont = add('<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /DW 1000 >>');
  const cjk = add(`<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /90ms-RKSJ-H /DescendantFonts [${cidFont} 0 R] >>`);
  // Ảnh hỏng cũng được: chỉ cần thấy bộ giải nén JPEG 2000 được nạp.
  const jpx = add(stream('/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /JPXDecode', Buffer.from('ff4fff51', 'hex')));
  const pages = [];
  for (let n = 1; n <= 12; n++) {
    const wide = n === 3;
    const [w, h] = wide ? [842, 595] : [595, 842];
    let text = `BT /F1 40 Tf 60 ${h - 100} Td (Trang so ${n}) Tj ET\n`;
    for (let i = 0; i < 20; i++) text += `BT /F1 12 Tf 60 ${h - 150 - i * 20} Td (Dong ${i + 1} cua trang ${n}, docker run hello-world) Tj ET\n`;
    if (n === 4) text += 'BT /F2 20 Tf 60 60 Td <93fa967b> Tj ET BT /F3 20 Tf 200 60 Td (4) Tj ET\nq 50 0 0 50 300 60 cm /Im1 Do Q\n';
    const content = add(stream('', Buffer.from(text, 'latin1')));
    const filler = n > 1 ? add(stream('', Buffer.alloc(3 * 1024 * 1024, n))) : 0;
    const links = [];
    if (n === 1) {
      links.push(add(`<< /Type /Annot /Subtype /Link /Rect [60 ${h - 160} 300 ${h - 140}] /Border [0 0 0] /A << /S /URI /URI (https://a.vn/pdf) >> >>`));
      links.push(add(`<< /Type /Annot /Subtype /Link /Rect [60 ${h - 200} 300 ${h - 180}] /Border [0 0 0] /Dest [6 /XYZ 0 421 0] >>`));
      links.push(add(`<< /Type /Annot /Subtype /Link /Rect [60 ${h - 240} 300 ${h - 220}] /Border [0 0 0] /A << /S /JavaScript /JS (app.alert\\(1\\)) >> >>`));
    }
    pages.push(
      add(
        `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${content} 0 R /Annots [${links.map((l) => `${l} 0 R`).join(' ')}] ` +
          `/Resources << /Font << /F1 ${latin} 0 R /F2 ${cjk} 0 R /F3 ${signs} 0 R >> /XObject << /Im1 ${jpx} 0 R >> >> ${filler ? `/Filler ${filler} 0 R` : ''} >>`,
      ),
    );
  }
  const outline = add('');
  const second = add(`<< /Title (Chuong hai) /Parent ${outline} 0 R /Dest [${pages[7]} 0 R /XYZ 0 842 0] >>`);
  const first = add(`<< /Title (Chuong mot) /Parent ${outline} 0 R /Next ${second} 0 R /Dest [${pages[0]} 0 R /Fit] >>`);
  objects[outline - 1] = Buffer.from(`<< /Type /Outlines /First ${first} 0 R /Last ${second} 0 R /Count 2 >>`);
  objects[catalog - 1] = Buffer.from(`<< /Type /Catalog /Pages ${tree} 0 R /Outlines ${outline} 0 R >>`);
  objects[tree - 1] = Buffer.from(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((p) => `${p} 0 R`).join(' ')}] >>`);
  const parts = [Buffer.from('%PDF-1.7\n')];
  let at = parts[0].length;
  const offsets = objects.map((o, i) => {
    const part = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]);
    const start = at;
    parts.push(part);
    at += part.length;
    return start;
  });
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}` +
        `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${at}\n%%EOF`,
    ),
  );
  return Buffer.concat(parts);
}

const WORD = `<!doctype html><html><body>${Array.from({ length: 80 }, (_, i) => `<p data-sourcepos="${i * 10}">Đoạn ${i + 1}</p>`).join('')}</body></html>`;
const sample = samplePdf();
const total = sample.length;
let bytesRead = 0;

const app = await openApp({
  docs: [
    { id: 1, title: 'Handbook', kind: 'pdf', page_count: 12 },
    { id: 2, title: 'Hỏng', kind: 'pdf', page_count: 3 },
    { id: 3, title: 'Báo cáo', kind: 'word', modes: ['flow', 'layout'], office_app: 'word' },
    { id: 4, title: 'Bài giảng', kind: 'slide', page_count: 12, modes: ['layout'], office_app: 'powerpoint' },
  ],
  // Như Rust: chỉ trả từng đoạn, tối đa 8 MiB.
  bookdoc: (url, req) => {
    if (url.pathname === '/view/3/index.html') return { type: 'text/html; charset=utf-8', body: WORD };
    const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
    if (!m) return { status: 416, type: 'application/json', body: '{}' };
    const size = url.pathname.endsWith('/2') ? 1000 : total;
    const begin = Number(m[1]);
    const end = Math.min(Number(m[2]) + 1, size, begin + 8 * 1024 * 1024);
    const body = size === total ? sample.subarray(begin, end) : Buffer.alloc(end - begin, 120);
    if (size === total) bytesRead += body.length;
    return {
      status: 206,
      type: 'application/pdf',
      headers: { 'Content-Range': `bytes ${begin}-${end - 1}/${size}`, 'Access-Control-Expose-Headers': 'Content-Range' },
      body,
    };
  },
  shots: process.argv[2],
});
const { served, outside, problems, send, js, sleep, until, check, shot, mouse, click, key, calls } = app;

const box = () => js(() => {
  const b = document.querySelector('.scroll.read');
  return { top: b.scrollTop, left: b.scrollLeft, max: b.scrollHeight - b.clientHeight, width: b.clientWidth };
});
const shownPage = () => js(() => Number(document.querySelector('.page-box input').value));
const scrollTo = (top) => js((y) => void (document.querySelector('.scroll.read').scrollTop = y), top);
const openDoc = async (i) => {
  await until('lưới Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js((n) => document.querySelectorAll('.doc-row')[n].click(), i);
};
/** Trang đang ở mép trên, và đã đi được mấy phần. */
const topPage = () => js(() => {
  const y = document.querySelector('.scroll.read').getBoundingClientRect().top + 12;
  const pages = [...document.querySelectorAll('.pdf-page')];
  const i = pages.findLastIndex((p) => p.getBoundingClientRect().top <= y + 1);
  const r = pages[Math.max(0, i)].getBoundingClientRect();
  return { page: i + 1, part: (y - r.top) / r.height };
});
const near = (a, b) => a.page === b.page && Math.abs(a.part - b.part) < 0.02;
const drawnPages = () => js(() => [...document.querySelectorAll('.pdf-page')].flatMap((p, i) => (p.querySelector('canvas') ? [i + 1] : [])));
/** Trang `n` có hình: có điểm nào khác trắng. */
const inked = (n) =>
  until(`hình Trang ${n}`, (i) => {
    const c = document.querySelectorAll('.pdf-page')[i - 1]?.querySelector('canvas');
    if (!c) return false;
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, Math.min(c.height, 400));
    return data.some((v, k) => k % 4 !== 3 && v < 128);
  }, n);
const typePage = async (text) => {
  await js(() => document.querySelector('.page-box input').focus());
  await send('Input.insertText', { text });
  await key('Enter', 13);
  await sleep(300);
};
/** Tọa độ giữa phần tử thứ `i` khớp `selector`. */
const middle = (selector, i = 0) => js((s, n) => {
  const r = document.querySelectorAll(s)[n].getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, selector, i);

async function verify() {
  await openDoc(0);
  await inked(1);
  const opened = bytesRead;
  check('hiện Trang đầu mà không nạp cả file', opened < total / 4, [opened, total]);
  check('ô số Trang là "Trang 1/12"', (await js(() => document.querySelector('.page-box').textContent + document.querySelector('.page-box input').value)) === 'Trang/121');
  const fit = await js(() => [document.querySelector('.pdf-page').offsetWidth, document.querySelector('.pdf-pages').clientWidth]);
  check('mặc định Vừa khung', fit[0] === fit[1], fit);
  await until('lớp chữ', () => document.querySelectorAll('.textLayer span').length > 10);
  await shot('pdf');

  // Lớp chữ phải nằm đúng trên hình: bôi đen dòng đầu bằng chuột rồi đọc chữ đã chọn.
  const line = await js(() => {
    const s = [...document.querySelectorAll('.textLayer span')].find((x) => x.textContent.startsWith('Dong 8 '));
    const r = s.getBoundingClientRect();
    const p = document.querySelector('.pdf-page').getBoundingClientRect();
    return { left: r.left, right: r.right, y: r.top + r.height / 2, at: (r.bottom - p.top) / p.height, h: r.height / p.height };
  });
  check('lớp chữ nằm đúng chỗ của chữ trên hình', Math.abs(line.at - 290 / 842) < 0.01 && Math.abs(line.h - 12 / 842) < 0.006, line);
  await mouse('mousePressed', { x: line.left + 1, y: line.y }, { button: 'left', clickCount: 1 });
  await mouse('mouseMoved', { x: line.right - 1, y: line.y }, { button: 'left', buttons: 1 });
  await mouse('mouseReleased', { x: line.right - 1, y: line.y }, { button: 'left', clickCount: 1 });
  const picked = await js(() => String(getSelection()));
  check('bôi đen được chữ', /^Dong 8 cua trang 1, docker run hello-worl/.test(picked), picked);

  // Link
  await mouse('mouseMoved', await middle('.pdf-link', 0));
  check('rê chuột vào link thì thấy địa chỉ', (await until('địa chỉ', () => document.querySelector('.link-at')?.textContent)) === 'https://a.vn/pdf');
  await click(await middle('.pdf-link', 0));
  await sleep(200);
  check('bấm link thì gọi link_open', (await calls('link_open')).some((a) => a.url === 'https://a.vn/pdf'));
  check('link chạy script trong PDF bị bỏ', (await js(() => document.querySelectorAll('.pdf-page:first-child .pdf-link').length)) === 2);
  await click(await middle('.pdf-link', 1));
  await sleep(300);
  check('link trong bài nhảy tới đúng chỗ giữa Trang 7', near(await topPage(), { page: 7, part: 0.5 }), await topPage());
  check('mục lục của PDF ở cột phải', (await js(() => [...document.querySelectorAll('.toc button')].map((b) => b.textContent).join())) === 'Chuong mot,Chuong hai');
  await js(() => document.querySelectorAll('.toc button')[1].click());
  await sleep(300);
  check('bấm mục lục thì tới đúng Trang', (await shownPage()) === 8, await shownPage());

  // Ô số Trang
  await typePage('4');
  check('gõ 4 rồi Enter thì tới Trang 4', (await shownPage()) === 4 && near(await topPage(), { page: 4, part: 0 }), await topPage());
  await inked(4);
  await sleep(500);
  for (const wrong of ['0', '13', 'abc']) {
    const before = await box();
    await typePage(wrong);
    check(`gõ ${wrong} thì trở về số cũ, đứng yên`, (await shownPage()) === 4 && Math.abs((await box()).top - before.top) < 2, [await shownPage()]);
  }
  check('Trang nằm ngang cũng vừa khung', await js(() => {
    const p = document.querySelectorAll('.pdf-page')[2];
    return p.offsetWidth > p.offsetHeight && p.offsetWidth === document.querySelector('.pdf-pages').clientWidth;
  }));
  for (const file of ['cmaps/90ms-RKSJ-H', 'wasm/openjpeg.wasm', 'standard_fonts/FoxitDingbats.pfb']) {
    check(`pdf.js nạp được ${file}`, served.some((p) => p.startsWith(`/pdfjs/${file}`)), served.filter((p) => p.startsWith('/pdfjs')));
  }
  await typePage('12');
  check('gõ số Trang cuối thì hiện 12', (await shownPage()) === 12, await shownPage());
  await scrollTo((await box()).max);
  await sleep(300);
  check('cuộn tới cuối thì hiện Trang cuối', (await shownPage()) === 12, await shownPage());
  check('chỉ giữ hình của vài Trang', (await drawnPages()).length <= 4, await drawnPages());

  // Phóng to thu nhỏ
  await typePage('5');
  await scrollTo((await box()).top + 300);
  await sleep(300);
  const before = await topPage();
  const zoomTo = async (percent) => {
    for (let i = 0; i < 12; i++) {
      const now = await js(() => parseInt(document.querySelector('.zoom').textContent, 10));
      if (now === percent) return true;
      const ok = await js((label) => {
        const b = document.querySelector(`[aria-label="${label}"]`);
        b.click();
        return !b.disabled;
      }, now < percent ? 'Phóng to' : 'Thu nhỏ');
      if (!ok) return false;
      await sleep(150);
    }
    return false;
  };
  check('phóng được tới 300%', await zoomTo(300));
  await sleep(500);
  check('tới 300% thì nút Phóng to tắt', await js(() => document.querySelector('[aria-label="Phóng to"]').disabled));
  check('phóng to vẫn đứng ở chỗ đang đọc', near(await topPage(), before), [before, await topPage()]);
  check('300% là đúng ba lần cỡ thật', (await js(() => document.querySelectorAll('.pdf-page')[4].offsetWidth)) === Math.round((595 * 96 * 3) / 72));
  await inked(5);
  await shot('pdf-300');
  // Kéo ở chỗ không có chữ
  const blank = await js(() => {
    const r = document.querySelector('.scroll.read').getBoundingClientRect();
    for (let y = r.top + 40; y < r.bottom - 220; y += 10)
      for (let x = r.left + 250; x < r.right - 20; x += 20)
        if (!document.elementFromPoint(x, y).closest('.textLayer span, button') && document.elementFromPoint(x, y).closest('.pdf-page')) return { x, y };
  });
  const from = await box();
  await mouse('mousePressed', blank, { button: 'left', clickCount: 1 });
  await mouse('mouseMoved', { x: blank.x - 200, y: blank.y - 30 }, { button: 'left', buttons: 1 });
  await mouse('mouseReleased', { x: blank.x - 200, y: blank.y - 30 }, { button: 'left', clickCount: 1 });
  const to = await box();
  check('Trang rộng hơn khung thì kéo chuột để di chuyển', to.left - from.left > 150 && Math.abs(to.top - from.top - 30) < 3, [from, to]);
  check('thu được tới 50%', await zoomTo(50));
  check('tới 50% thì nút Thu nhỏ tắt', await js(() => document.querySelector('[aria-label="Thu nhỏ"]').disabled));
  await js(() => document.querySelector('.fit').click());
  await sleep(400);
  check('nút Vừa khung đưa về vừa khung', await js(() => document.querySelector('.pdf-page').offsetWidth === document.querySelector('.pdf-pages').clientWidth));

  // Chỗ đang đọc, giao diện Tối
  await typePage('9');
  await scrollTo((await box()).top + 400);
  await sleep(1800);
  const left = await topPage();
  const saved = (await calls('reading_save')).at(-1).position;
  check('ghi Trang và độ cao trong Trang', saved.page_no === 9 && Math.abs(saved.ratio - left.part) < 0.02, [saved, left]);
  await js(() => document.querySelector('[aria-label="Cỡ chữ, sáng tối"]').click());
  await until('Cài đặt', () => !!document.querySelector('[role=dialog]'));
  await js(() => document.querySelectorAll('input[name=theme]')[1].click());
  await sleep(200);
  check('giao diện Tối không đổi màu giấy của PDF', (await js(() => getComputedStyle(document.querySelector('.pdf-page')).backgroundColor)) === 'rgb(255, 255, 255)');
  await shot('pdf-cai-dat');
  await send('Page.reload');
  await openDoc(0);
  await inked(9);
  check('mở lại thì về đúng Trang, đúng chỗ trong Trang', near(await topPage(), left), [left, await topPage()]);
  await shot('pdf-toi');
  await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 820, deviceScaleFactor: 1.5, mobile: false });
  await until('cột phải ẩn đi', () => !document.querySelector('.info'));
  await sleep(500);
  check('thu hẹp cửa sổ vẫn đứng ở chỗ đang đọc', near(await topPage(), left), [left, await topPage()]);
  const fits = () => js(() => [...document.querySelectorAll('.top button, .top input')].every((e) => e.getBoundingClientRect().right <= innerWidth));
  check('900 px: thanh trên không tràn', await fits());
  await shot('pdf-hep');
  await send('Emulation.setDeviceMetricsOverride', { width: 480, height: 820, deviceScaleFactor: 1, mobile: false });
  await until('cột trái ẩn đi', () => getComputedStyle(document.querySelector('.side')).display === 'none');
  await sleep(500);
  check('480 px, nhỏ nhất: thanh trên không tràn', await fits());
  check('480 px vẫn đứng ở chỗ đang đọc', near(await topPage(), left), [left, await topPage()]);
  await shot('pdf-nho-nhat');
  check('không có lỗi nào trong trang', problems.length === 0, problems);
  check('không xin gì từ mạng', outside.length === 0, outside);

  await key('ArrowRight', 39, 2);
  await until('báo PDF hỏng', () => document.querySelector('main')?.textContent.includes('Không hiện được PDF này. File có thể đã hỏng.'));
  check('PDF hỏng thì báo', true);
  await sleep(3500);
  check('PDF hỏng không tự thành Đã đọc', (await js(() => JSON.parse(sessionStorage.st).status[2])) === 'reading');

  // Word có hai chế độ, slide chỉ có một
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
  const mode = (name) => js((n) => [...document.querySelectorAll('.modes button')].find((b) => b.textContent === n).click(), name);
  const checked = () => js(() => document.querySelector('.modes [aria-checked=true]').textContent);
  await key('ArrowRight', 39, 2);
  await until('Word ở Dễ đọc', () => document.querySelector('iframe')?.style.visibility === 'visible' && !!document.querySelector('.modes'));
  check('Word mở ở Dễ đọc', (await checked()) === 'Dễ đọc');
  await shot('word-de-doc');
  await mode('Đúng bố cục');
  await inked(1);
  check('Đúng bố cục hiện bản PDF, có ô số Trang', (await checked()) === 'Đúng bố cục' && (await js(() => document.querySelector('.page-box').textContent)) === 'Trang/12');
  await typePage('6');
  await shot('word-dung-bo-cuc');
  for (const width of [900, 480]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
    check(`${width} px: có cả nút chế độ xem, thanh trên vẫn không tràn`, await fits(), await js(() => [...document.querySelectorAll('.top, .top > *')].map((e) => `${e.className} ${e.scrollWidth}/${e.clientWidth}`)));
    await shot(`word-${width}`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
  await mode('Dễ đọc');
  await until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  check('về Dễ đọc thì bỏ hết phần PDF', await js(() => !document.querySelector('.pdf-page, .page-box')));
  await mode('Đúng bố cục');
  await inked(6);
  check('đổi qua đổi lại vẫn ở Trang 6', (await shownPage()) === 6, await shownPage());
  await key('ArrowRight', 39, 2);
  await until('slide', () => document.querySelector('.page-box')?.textContent.startsWith('Slide'));
  await inked(1);
  check('slide có ô "Slide 1/12", không có nút chế độ xem', await js(() => document.querySelector('.page-box').textContent === 'Slide/12' && !document.querySelector('.modes')));
  await shot('slide');
}

try {
  await verify();
} finally {
  await app.finish();
}
