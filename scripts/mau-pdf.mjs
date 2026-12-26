import { deflateSync } from 'node:zlib';

/** PDF mẫu 12 Trang A4: chữ thật, link, mục lục, một Trang nằm ngang, một Trang ảnh JPEG 2000, chữ CJK, và 30 MB độn. */
export function samplePdf() {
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

/** PDF scan: mỗi Trang A4 là một ảnh xám `{width, height, gray}`, không có chữ. */
export function scanPdf(images) {
  const objects = [];
  const add = (body) => objects.push(Buffer.from(body, 'latin1')) && objects.length;
  const stream = (dict, data) =>
    objects.push(Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream')])) && objects.length;
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('');
  const pages = images.map(({ width, height, gray }) => {
    const image = stream(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, deflateSync(gray));
    const content = stream('', Buffer.from('q 595 0 0 842 0 0 cm /Im Do Q'));
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${content} 0 R /Resources << /XObject << /Im ${image} 0 R >> >> >>`);
  });
  objects[1] = Buffer.from(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((p) => `${p} 0 R`).join(' ')}] >>`);
  const parts = [Buffer.from('%PDF-1.7\n')];
  const offsets = [];
  let at = parts[0].length;
  const push = (b) => (parts.push(b), (at += b.length));
  objects.forEach((o, i) => {
    offsets.push(at);
    push(Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]));
  });
  const xref = at;
  const rows = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`));
  return Buffer.concat(parts);
}
