/**
 * Kiểm app thật (bokstorage.exe, WebView2, Rust, SQLite) từ đầu tới cuối, qua cổng debug của WebView2.
 * Cấu hình, dữ liệu WebView2 và Thư viện đều nằm ở thư mục tạm, không đụng tới Thư viện thật.
 * Cửa sổ app có hiện lên. Đóng BokStorage và đừng chạy khi đang chơi game.
 *
 *   npm run tauri build -- --no-bundle     (cần luôn dist/ của lần build đó)
 *   node scripts/thu-app-that.mjs <bokstorage.exe> [PDF lớn để đo bộ nhớ]
 *
 * PDF lớn tạo bằng scripts/tao-pdf-thu.mjs (386 Trang).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { basename, join, resolve } from 'node:path';
import { addFile, addWord, check, files, finish, library, memory, open, openDoc, sleep, temp } from './app-that.mjs';
import { silentMp3, tryPlay, unknownCodec } from './mau-am-thanh.mjs';

const BIG = process.argv[3] ? resolve(process.argv[3]) : null;

/** File .zip không nén, đủ để thử. Node không có sẵn hàm tạo .zip. */
function zipOf(entries) {
  const locals = [];
  const central = [];
  let at = 0;
  for (const [name, content] of entries) {
    const n = Buffer.from(name);
    const body = Buffer.from(content);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x800, 2); // tên file bằng UTF-8
    common.writeUInt32LE(crc32(body), 10);
    common.writeUInt32LE(body.length, 14);
    common.writeUInt32LE(body.length, 18);
    common.writeUInt16LE(n.length, 22);
    locals.push(Buffer.from('PK\x03\x04'), common, n, body);
    const offset = Buffer.alloc(14);
    offset.writeUInt32LE(at, 10);
    central.push(Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), common, offset, n);
    at += 30 + n.length + body.length;
  }
  const size = Buffer.concat(central).length;
  const end = Buffer.alloc(18);
  end.writeUInt16LE(entries.length, 4);
  end.writeUInt16LE(entries.length, 6);
  end.writeUInt32LE(size, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...locals, ...central, Buffer.from('PK\x05\x06'), end]);
}

/** Trang lạ: mọi cách chạy script và gọi command mà US-17 nêu. */
const HOSTILE = `<!doctype html><html><head><title>Trang lạ</title><script>top.__hacked = 'script'; top.__TAURI_INTERNALS__?.invoke('book_create', {request_id:'x',title:'BỊ HACK',description:'',tags:[]})</script>
<style>p{color:rgb(200,0,0)}</style></head><body onload="top.__hacked = 'onload'"><p id="chu" onclick="top.__hacked = 'onclick'" style="font-size:30px">Chữ đỏ</p>
<a id="js" href="javascript:top.__hacked='js'">link</a><iframe srcdoc="<script>top.__hacked = 'khung'</script>"></iframe><img src="x" onerror="top.__hacked = 'onerror'">
<form action="https://a.invalid"><button>Gửi</button></form><svg onload="top.__hacked = 'svg'"><rect width="9" height="9"/></svg></body></html>`;
const DOT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="blue"/></svg>';

const SAMPLES = join(import.meta.dirname, '../src-tauri/mau');
const EPUB = zipOf([
  ['mimetype', 'application/epub+zip'],
  ['META-INF/container.xml', '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/a.opf"/></rootfiles></container>'],
  ['O/a.opf', '<package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="n" href="nav.xhtml" properties="nav"/><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>'],
  ['O/nav.xhtml', '<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">Một</a></li><li><a href="b.xhtml">Hai</a></li></ol></nav></body></html>'],
  ['O/a.xhtml', "<html><body><script>top.__hacked = 'epub'</script><h1>Một</h1><p onclick=\"top.__hacked = 'epub'\">Chữ chương một</p><img src=\"h.svg\"/></body></html>"],
  ['O/b.xhtml', '<html><body><h1>Hai</h1><p>Chữ chương hai</p></body></html>'],
  ['O/h.svg', DOT_SVG],
]);

let w;
try {
  w = await open();
  const created = await w.invoke('library_create', { path: library });
  check('tạo Thư viện trong thư mục tạm', !created.error, created.error);
  // Rời màn hình Bắt đầu ngay: ai lỡ bấm nút ở đó thì app chuyển sang Thư viện khác giữa lúc kiểm.
  await w.send('Page.reload');
  await sleep(300);
  await w.until('màn hình chính', () => !!window.__TAURI_INTERNALS__?.invoke && !!document.querySelector('.side'));
  const book = (
    await w.invoke('book_create', { request_id: crypto.randomUUID(), title: 'Kiểm app thật', description: '', tags: [] })
  );
  check('tạo Sách', !book.error, book.error);
  const section = book.value.sections[0].id;

  const long = ['# Cài đặt', ...Array.from({ length: 120 }, (_, i) => `Đoạn ${i + 1}. ${'Docker đóng gói app cùng mọi thứ nó cần. '.repeat(6)}`)].join('\n\n');
  writeFileSync(join(files, 'Ghi chú.md'), long);
  // "Tiếng Việt" bằng Windows-1258.
  writeFileSync(join(files, 'Cũ.txt'), Buffer.from([0x54, 0x69, 0xea, 0xec, 0x6e, 0x67, 0x20, 0x56, 0x69, 0xea, 0xf2, 0x74]));
  writeFileSync(join(files, 'Hình.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="green"/></svg>');
  writeFileSync(join(files, 'Trang lạ.html'), HOSTILE);
  writeFileSync(join(files, 'Bài có ảnh.zip'), zipOf([['Bài/Bài.md', '# Bài\n\n![Sơ đồ](ảnh/Sơ%20đồ.svg)\n\n![](ảnh/thiếu.png)\n'], ['Bài/ảnh/sơ đồ.svg', DOT_SVG]]));
  for (const name of ['Ghi chú.md', 'Cũ.txt', 'Hình.svg', 'Trang lạ.html', 'Bài có ảnh.zip']) {
    const r = await addFile(w, section, join(files, name));
    check(`thêm ${name}`, !r.error, r.error);
    if (name.endsWith('.zip')) check('.zip báo đúng ảnh thiếu', r.value?.missing_images.join() === 'ảnh/thiếu.png', r);
  }
  writeFileSync(join(files, 'Truyện.epub'), EPUB);
  for (const path of [join(files, 'Truyện.epub'), join(SAMPLES, 'mau.xlsx')]) {
    const r = await addFile(w, section, path);
    check(`thêm ${basename(path)}`, !r.error, r.error);
  }
  const word = await addWord(w, section, join(SAMPLES, 'mau.docx'));
  check('thêm mau.docx qua Web Worker', !word.error, word.error);
  const OFFICE = join(import.meta.dirname, '../src-tauri/tests/mau-office');
  const slides = await addFile(w, section, join(OFFICE, 'powerpoint.pptx'), { page_count: 1, texts: [] }, true);
  check('PowerPoint: thêm được, có bản PDF do Office tạo', !slides.error, slides.error);
  const oldWord = await addFile(w, section, join(OFFICE, 'word.doc'), { page_count: 1, texts: [] }, true);
  check('.doc: thêm được, có bản PDF do Office tạo', !oldWord.error, oldWord.error);
  // MP3 60 MB, để biết trình phát đọc từng đoạn qua bookdoc:// thật; MP4 H.264; MP4 kiểu nén lạ.
  const mp4 = readFileSync(join(SAMPLES, 'mau.mp4'));
  writeFileSync(join(files, 'Bài nghe.mp3'), silentMp3(3750));
  writeFileSync(join(files, 'Bài giảng.mp4'), mp4);
  writeFileSync(join(files, 'Kiểu lạ.mp4'), unknownCodec(mp4));
  const player = readdirSync(join(import.meta.dirname, '../dist/assets')).find((f) => /^media-.*\.js$/.test(f));
  for (const [name, kind, want] of [['Bài nghe.mp3', 'audio', 'ok'], ['Bài giảng.mp4', 'video', 'ok'], ['Kiểu lạ.mp4', 'video', 'unsupported']]) {
    const begin = await w.invoke('import_begin', { target: { section_id: section }, paths: [join(files, name)] });
    const item = begin.value.items[0];
    const tried = await w.js(tryPlay, player, `http://bookdoc.localhost/import/${item.item_id}`, kind);
    check(`${name}: WebView2 thử phát trước khi ghi`, item.kind === kind && tried === want, [item, tried]);
    const r = await w.invoke('import_commit', { item_id: item.item_id, allow_duplicate: false, converted: null, failure: want === 'ok' ? null : want });
    check(want === 'ok' ? `thêm ${name}` : `${name} bị từ chối`, want === 'ok' ? !r.error : r.error?.code === 'MEDIA_UNSUPPORTED', r);
  }
  const locked = await addFile(w, section, join(SAMPLES, 'mat-khau.xlsx'));
  check('.xlsx có password bị từ chối', locked.error?.code === 'FILE_PASSWORD', locked);
  check('File gốc nằm trong originals/', readdirSync(join(library, 'originals'), { recursive: true }).length >= 3);

  await w.send('Page.reload');
  await sleep(500);
  await openDoc(w, 'Ghi chú');
  await w.until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  check('đọc .md trên WebView2, qua bookdoc:// thật', await w.js(() => document.querySelector('iframe').contentDocument.querySelectorAll('p').length === 120));
  await w.js(() => void (document.querySelector('.scroll.read').scrollTop = 4000));
  await sleep(300);
  const top = () => w.js(() => {
    const f = document.querySelector('iframe');
    const y = document.querySelector('.scroll.read').getBoundingClientRect().top - f.getBoundingClientRect().top;
    return [...f.contentDocument.querySelectorAll('p')].findLast((p) => p.getBoundingClientRect().top <= y + 1)?.textContent.slice(0, 9);
  });
  const before = await top();

  // Đóng ngay sau khi cuộn: app phải ghi Chỗ đang đọc rồi mới tắt.
  check('bấm đóng cửa sổ thì app tắt', await w.close());
  w = await open();
  // Màn hình chính không có thẻ Đọc tiếp, nút nằm trong Sách.
  await w.until('lưới Sách', () => !!document.querySelector('.book-card'));
  await w.js(() => document.querySelector('.book-card').click());
  await w.until('nút Đọc tiếp', () => [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Đọc tiếp')));
  await w.js(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Đọc tiếp')).click());
  await w.until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  await sleep(300);
  check('mở lại app, bấm Đọc tiếp thì về đúng đoạn', (await top()) === before, [before, await top()]);

  await w.js(() => [...document.querySelectorAll('.row.d')].find((r) => r.textContent.includes('Cũ')).click());
  await w.until('Cũ.txt', () => document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Tiếng Việt'));
  check('.txt bằng Windows-1258 đọc đúng tiếng Việt', true);
  await w.js(() => [...document.querySelectorAll('.row.d')].find((r) => r.textContent.includes('Hình')).click());
  await w.until('ảnh', () => document.querySelector('.image-pane img')?.naturalWidth === 300);
  check('xem ảnh SVG', true);

  const openRow = (name) => w.js((n) => [...document.querySelectorAll('.row.d')].find((r) => r.textContent.includes(n)).click(), name);
  await openRow('Bài có ảnh');
  await w.until('ảnh trong .zip', () => document.querySelector('iframe')?.contentDocument?.querySelector('img')?.naturalWidth === 40);
  check('ảnh trong .zip hiện ra, ảnh thiếu là khung trống', await w.js(() => document.querySelector('iframe').contentDocument.querySelector('.no-image').textContent.includes('thiếu.png')));

  await openRow('Trang lạ');
  await w.until('trang lạ', () => document.querySelector('iframe')?.style.visibility === 'visible' && document.querySelector('iframe').contentDocument?.querySelector('#chu'));
  await w.js(() => {
    const d = document.querySelector('iframe').contentDocument;
    d.querySelector('#chu').click();
    d.querySelector('#js').click();
  });
  await sleep(500);
  const page = await w.js(() => {
    const d = document.querySelector('iframe').contentDocument;
    const s = d.defaultView.getComputedStyle(d.querySelector('#chu'));
    return { color: s.color, size: s.fontSize, hacked: window.__hacked ?? null, left: d.querySelectorAll('script, iframe, form, [onclick], [onerror], [onload]').length };
  });
  check('HTML lạ: giữ màu và cỡ chữ của file', page.color === 'rgb(200, 0, 0)' && page.size === '30px', page);
  check('HTML lạ: không đoạn script nào chạy, không còn thẻ nguy hiểm', page.hacked === null && page.left === 0, page);
  check('HTML lạ: không gọi được command', (await w.invoke('books_list', { tag_id: null })).value.length === 1);
  check('HTML lạ: có dòng báo script đã tắt', await w.js(() => document.querySelector('main').textContent.includes('script đã bị tắt')));

  // Tài liệu trong cột trái: "mau" là .xlsx rồi .docx, theo thứ tự đã thêm.
  const openMau = (i) => w.js((n) => [...document.querySelectorAll('.row.d')].filter((r) => r.textContent.includes('mau'))[n].click(), i);
  await openMau(0);
  await w.until('bảng tính', () => document.querySelectorAll('.sheet-row > div').length > 20);
  const cells = await w.js(() => [...document.querySelectorAll('.sheet-row > div')].map((d) => d.textContent));
  // Dấu ngăn số theo cài đặt Region của máy đang chạy.
  check('Excel: số và phần trăm hiện đúng định dạng của ô', cells.some((c) => /^1[.,]234[.,]567[.,]89$/.test(c)) && cells.includes('26%'), cells);

  await openMau(1);
  await w.until('Word', () => document.querySelector('iframe')?.style.visibility === 'visible' && document.querySelector('iframe').contentDocument?.querySelector('table'));
  await w.until('ảnh trong .docx', () => document.querySelector('iframe').contentDocument.querySelector('img')?.naturalWidth > 0);
  check('Word: tiêu đề, danh sách, bảng, ảnh', await w.js(() => ['h1', 'h2', 'ul', 'ol', 'table', 'img', 'strong', 'em'].every((t) => document.querySelector('iframe').contentDocument.querySelector(t))));

  await w.js(() => [...document.querySelectorAll('.modes button')].find((b) => b.textContent === 'Đúng bố cục').click());
  await w.until('Đúng bố cục của Word', () => document.querySelectorAll('.pdf-page .textLayer span').length > 5);
  check('Word: đổi sang Đúng bố cục thì hiện bản PDF do Word tạo', true);

  await openRow('powerpoint');
  await w.until('slide', () => document.querySelector('.pdf-page')?.textContent.includes('Quyển sách mẫu PowerPoint'));
  check('PowerPoint: hiện slide, ô "Slide 1/1"', await w.js(() => document.querySelector('.page-box').textContent === 'Slide/1'));
  // Bút (US-49): vẽ thật bằng chuột, mở lại vẫn còn.
  const mouse = (type, p, buttons) => w.send('Input.dispatchMouseEvent', { type, ...p, button: buttons === undefined ? 'none' : 'left', buttons: buttons ?? 0, clickCount: buttons === undefined ? 0 : 1 });
  await w.js(() => document.querySelector('.top [aria-label="Bút"]').click());
  await w.until('thanh bút', () => !!document.querySelector('.ink-bar'));
  const slide = await w.js(() => {
    const r = document.querySelector('.pdf-page').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 4), y: Math.round(r.top + r.height / 2) };
  });
  await mouse('mouseMoved', slide);
  await mouse('mousePressed', slide, 1);
  for (const [x, y] of [[40, 30], [90, -20], [150, 10]]) await mouse('mouseMoved', { x: slide.x + x, y: slide.y + y }, 1);
  await mouse('mouseReleased', { x: slide.x + 150, y: slide.y + 10 }, 0);
  await sleep(300);
  await openRow('Bài nghe');
  await openRow('powerpoint');
  await w.until('nét còn đó', () => document.querySelectorAll('.pdf-page .ink path').length === 1);
  check('vẽ lên slide, mở lại vẫn còn nét', true);

  await openRow('Bài nghe');
  await w.until('MP3', () => document.querySelector('audio')?.readyState >= 2);
  const sound = await w.js(async () => {
    const a = document.querySelector('audio');
    const long = a.duration;
    a.currentTime = 3600;
    await new Promise((r) => (a.onseeked = r));
    a.muted = true;
    await a.play();
    await new Promise((r) => setTimeout(r, 1500));
    a.pause();
    return { long, at: a.currentTime };
  });
  check('MP3 60 MB: tua tới phút 60 rồi phát được trên WebView2', Math.abs(sound.long - 3750) < 10 && sound.at > 3600.5, sound);
  await openRow('Bài giảng');
  await w.until('MP4', () => document.querySelector('video')?.readyState >= 2 && document.querySelector('video').videoWidth === 320);
  check('MP4 hiện hình trên WebView2', true);
  await openRow('Bài nghe');
  await w.until('về đúng giây', () => document.querySelector('audio')?.currentTime > 3600);
  check('mở lại MP3 thì đứng ở giây đang dở, không tự phát', await w.js(() => document.querySelector('audio').paused));

  await openRow('Truyện');
  await w.until('EPUB', () => document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Chữ chương hai') && document.querySelector('iframe').contentDocument.querySelector('img')?.naturalWidth === 40);
  await w.js(() => [...document.querySelector('iframe').contentDocument.querySelectorAll('p')].forEach((x) => x.click()));
  check('EPUB: có danh sách chương, script không chạy', await w.js(() => JSON.parse(document.querySelector('iframe').contentDocument.body.dataset.toc).map((c) => c.text).join() === 'Một,Hai' && !window.__hacked));

  // Viết mới, chèn ảnh, app tắt ngang, rồi viết tiếp (US-37, US-39).
  const press = (name) => w.js((n) => [...document.querySelectorAll('main button, aside button')].find((b) => b.textContent.trim() === n).click(), name);
  /** Việc ít dùng nằm trong nút ⋯. */
  const rare = async (name) => {
    await w.js(() => document.querySelector('.write-acts .more button').click());
    await press(name);
  };
  const type = (text) => w.send('Input.insertText', { text });
  await press('Viết mới');
  await w.until('màn hình Viết', () => document.activeElement?.className === 'w-title');
  await type('Bài tự viết');
  await w.js(() => document.querySelector('.ProseMirror').focus());
  await type('Chữ mới viết ');
  await w.js((svg) => {
    const data = new DataTransfer();
    data.items.add(new File([svg], 'cham.svg', { type: 'image/svg+xml' }));
    const input = document.querySelector('main input[type=file]');
    input.files = data.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, DOT_SVG);
  await w.until('ảnh vừa chèn', () => document.querySelector('.pad-img img')?.naturalWidth === 40);
  check('chèn ảnh: byte tới Rust, ảnh hiện qua bookdoc:// thật', true);
  await sleep(2500);
  await w.until('đã lưu', () => /^Đã lưu lúc/.test(document.querySelector('.saved').textContent));
  const died = new Promise((r) => w.app.once('exit', r));
  w.app.kill();
  await died;
  await sleep(1500);
  w = await open();
  await w.until('nhắc bài viết dở', () => document.querySelector('[aria-label="Bài viết dở"]')?.textContent.includes('Bài tự viết'));
  check('tắt ngang khi đang viết: mở lại thì màn hình chính nhắc', true);
  await w.js(() => document.querySelector('[aria-label="Bài viết dở"] .primary').click());
  await w.until('bản nháp', () => document.querySelector('.ProseMirror')?.textContent.includes('Chữ mới viết') && document.querySelector('.pad-img img')?.naturalWidth === 40);
  await press('Xong');
  await w.until('đọc bài vừa viết', () => document.querySelector('iframe')?.contentDocument?.querySelector('img')?.naturalWidth === 40);
  check('viết tiếp rồi Xong: đọc được chữ và ảnh', await w.js(() => document.querySelector('iframe').contentDocument.body.textContent.includes('Chữ mới viết')));

  // Bút khi đang viết (US-53): vẽ thẳng lên bài, đọc ra đúng chỗ, sửa lại vẫn còn.
  const inkFrom = (base) => w.js((b) => { const [p, f] = ['.text-ink path', b].map((s) => document.querySelector(s)?.getBoundingClientRect()); return p && f && [Math.round(p.left - f.left), Math.round(p.top - f.top)]; }, base);
  await press('Sửa');
  await w.until('sửa lại', () => document.querySelector('.pad-img img')?.naturalWidth === 40);
  await w.js(() => document.querySelector('.w-tools [aria-label="Bút"]').click());
  await w.until('thanh bút khi viết', () => !!document.querySelector('.text-ink.inking'));
  const board = await w.js(() => {
    const r = document.querySelector('.ProseMirror p').getBoundingClientRect();
    return { x: Math.round(r.left + 10), y: Math.round(r.top + 14) };
  });
  await mouse('mouseMoved', board);
  await mouse('mousePressed', board, 1);
  for (const [x, y] of [[20, 6], [50, -4], [80, 3]]) await mouse('mouseMoved', { x: board.x + x, y: board.y + y }, 1);
  await mouse('mouseReleased', { x: board.x + 80, y: board.y + 3 }, 0);
  await w.until('nét trên bài', () => document.querySelectorAll('.text-ink path').length === 1);
  const written = await inkFrom('.ProseMirror');
  await w.js(() => document.querySelector('.write .top button.primary').click());
  await w.until('nét khi đọc', () => document.querySelector('iframe')?.style.visibility === 'visible' && document.querySelectorAll('.text-ink path').length === 1);
  await press('Sửa');
  await w.until('nét khi sửa lại', () => !!document.querySelector('.ProseMirror') && document.querySelectorAll('.text-ink path').length === 1);
  await sleep(300);
  const rewritten = await inkFrom('.ProseMirror');
  check('vẽ thẳng lên bài đang viết, sửa lại vẫn đúng chỗ', written?.every((v, i) => Math.abs(v - rewritten[i]) <= 1), [written, rewritten]);
  await press('Xong');
  await w.until('về màn hình Đọc', () => document.querySelector('iframe')?.style.visibility === 'visible' && document.querySelectorAll('.text-ink path').length === 1);

  // Bút trên chữ (US-53): vẽ bằng chuột lên Bài viết, sửa bài rồi đọc lại thì nét vẫn còn.
  await w.until('nút Bút', () => !!document.querySelector('.top [aria-label="Bút"]') && document.querySelector('iframe').style.visibility === 'visible');
  await w.js(() => document.querySelector('.top [aria-label="Bút"]').click());
  await w.until('thanh bút', () => !!document.querySelector('.text-ink.inking'));
  const paper = await w.js(() => {
    const r = document.querySelector('iframe').getBoundingClientRect();
    return { x: Math.round(r.left + 60), y: Math.round(r.top + 60) };
  });
  await mouse('mouseMoved', paper);
  await mouse('mousePressed', paper, 1);
  for (const [x, y] of [[30, 12], [60, -8], [90, 6]]) await mouse('mouseMoved', { x: paper.x + x, y: paper.y + y }, 1);
  await mouse('mouseReleased', { x: paper.x + 90, y: paper.y + 6 }, 0);
  await sleep(300);
  const inkBox = () => w.js(() => { const [p, f] = [[...document.querySelectorAll('.text-ink path')].at(-1), document.querySelector('iframe')].map((e) => e?.getBoundingClientRect()); return p && [Math.round(p.left - f.left), Math.round(p.top - f.top)]; });
  const drawnAt = await inkBox();
  await press('Sửa');
  await w.until('khung soạn lại', () => !!document.querySelector('.ProseMirror'));
  await press('Xong');
  await w.until('nét trên chữ còn đó', () => document.querySelector('iframe')?.style.visibility === 'visible' && document.querySelectorAll('.text-ink path').length === 2);
  const drawnAgain = await inkBox();
  check('vẽ thẳng lên chữ của Bài viết, mở lại vẫn đúng chỗ', drawnAt !== undefined && drawnAt.every((v, i) => Math.abs(v - drawnAgain[i]) <= 1), [drawnAt, drawnAgain]);

  // Sơ đồ (US-52): vẽ, xem, tìm chữ bên trong, sửa lại.
  await w.js(() => document.querySelector('.crumb button').click());
  await w.until('Mục lục', () => !!document.querySelector('[aria-label^="Sơ đồ mới trong Mục"]'));
  await w.js(() => document.querySelector('[aria-label^="Sơ đồ mới trong Mục"]').click());
  await w.until('khung vẽ Sơ đồ', () => !!document.querySelector('.dg-paper'));
  await w.js(() => document.querySelector('[aria-label="Thêm Router"]').click());
  await w.until('ô tên', () => !!document.activeElement?.closest('.dg-panel'));
  await type('Cổng ra ngoài');
  await w.js(() => document.querySelector('.dg-title').focus());
  await type('Mạng nhà');
  await press('Xong');
  await w.until('xem Sơ đồ', () => document.querySelector('.image-pane img')?.naturalWidth > 150);
  const words = await w.invoke('search', { q: 'cong ra ngoai', limit: 10, offset: 0 });
  check('vẽ Sơ đồ, xem được, tìm được chữ bên trong', words.value?.results.some((r) => r.kind === 'diagram' && r.title === 'Mạng nhà'), words);
  await press('Sửa');
  await w.until('sửa Sơ đồ', () => document.querySelector('.dg-paper [data-node] text')?.textContent === 'Cổng ra ngoài');
  await press('Xong');
  await w.until('về xem Sơ đồ', () => !!document.querySelector('.image-pane img'));

  // Đóng app khi đang sửa: coi như bấm Xong, bản trước thành Bản cũ (US-38).
  /** File này giống hệt một File gốc: tên File gốc là mã SHA-256 của nó. */
  const hasOriginal = (path) => {
    const hash = createHash('sha256').update(readFileSync(path)).digest('hex');
    return existsSync(join(library, 'originals', hash.slice(0, 2), hash));
  };
  const originals = () => readdirSync(join(library, 'originals'), { recursive: true }).length;
  const count = originals();
  await openRow('Cũ');
  await w.until('Cũ.txt', () => document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Tiếng Việt'));
  await press('Sửa');
  await w.until('khung chữ', () => document.activeElement?.classList.contains('plain-pad'));
  await type('Thêm. ');
  check('đóng app khi đang sửa', await w.close());
  w = await open();
  await openDoc(w, 'Cũ');
  await w.until('chữ vừa sửa', () => document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Thêm. Tiếng Việt'));
  check('mở lại thì có chữ vừa sửa, File gốc cũ vẫn còn', originals() > count, [count, originals()]);

  // Thay file rồi lấy lại Bản cũ (US-27, US-41). Hộp chọn file là của Windows nên gọi thẳng command.
  const now = await w.invoke('book_get', { book_id: book.value.book?.id ?? book.value.id });
  const cu = now.value.sections.flatMap((s) => s.documents).find((d) => d.title === 'Cũ').id;
  const marks = () => w.js(() => [...document.querySelectorAll('.marks li')].map((li) => li.innerText.replace(/\s*\n\s*/g, ' | ').trim()));
  // Chưa có Bookmark nào thì cột phải không có nút, chỉ có phím tắt.
  await w.js(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true })));
  await w.until('ô ghi chú', () => document.activeElement?.getAttribute('aria-label') === 'Ghi chú của Bookmark');
  await type('Chỗ cần nhớ');
  await w.js(() => document.activeElement.blur());
  await w.until('ghi chú đã lưu', () => document.querySelector('.marks')?.innerText.includes('Chỗ cần nhớ'));
  // Đoạn tô (US-48): bôi đen chữ thật trong Khung đọc rồi Ctrl + H.
  const paints = () => w.js(() => [...(document.querySelector('iframe').contentWindow.CSS.highlights.get('hl-yellow') ?? [])].map(String));
  await w.js(() => {
    const inner = document.querySelector('iframe').contentDocument;
    const walker = inner.createTreeWalker(inner.body, 4);
    let n = walker.nextNode();
    while (!n.data.includes('Tiếng Việt')) n = walker.nextNode();
    const at = n.data.indexOf('Tiếng Việt');
    inner.getSelection().setBaseAndExtent(n, at, n, at + 'Tiếng Việt'.length);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', ctrlKey: true, bubbles: true }));
  });
  await w.until('Đoạn tô trong danh sách', () => document.querySelectorAll('.hl-list li').length === 1);
  check('tô chữ trên app thật', (await paints()).join() === 'Tiếng Việt', await paints());
  writeFileSync(join(files, 'thay.md'), '# Bài thay thế\n\nNội dung khác hẳn.\n');
  const replaceBegin = await w.invoke('import_begin', { target: { document_id: cu }, paths: [join(files, 'thay.md')] });
  const replaced = await w.invoke('import_commit', { item_id: replaceBegin.value?.items[0].item_id, allow_duplicate: false, converted: null, failure: null });
  check('Thay file .txt bằng .md: giữ tên', replaced.value?.document.title === 'Cũ' && replaced.value.document.kind === 'md', replaced);
  check('đổi loại file thì báo 1 Bookmark mất chỗ', replaced.value?.lost_bookmarks === 1, replaced);
  const same = await w.invoke('import_begin', { target: { document_id: cu }, paths: [join(files, 'thay.md')] });
  check('thay bằng đúng file đang dùng thì báo', same.value?.items[0].error?.code === 'SAME_FILE', same);
  await w.js(() => document.querySelectorAll('.crumb button')[0]?.click());
  await openDoc(w, 'Cũ');
  await w.until('bản mới', () => document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Nội dung khác hẳn'));
  check('Bookmark vẫn còn, có dòng báo', (await marks())[0] === 'Chỗ cần nhớ | Không còn đúng vị trí', await marks());
  check('chữ đã tô không còn thì Đoạn tô mất chỗ', (await marks()).at(-1) === 'Tiếng Việt | Không còn đúng vị trí' && (await paints()).length === 0, await marks());
  await rare('Bản cũ');
  await w.until('danh sách Bản cũ', () => document.querySelectorAll('.olds button').length === 2);
  await w.js(() => document.querySelector('.olds button').click());
  await w.until('đọc thử', () => !!document.querySelector('.old-bar') && document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Thêm. Tiếng Việt'));
  await press('Dùng lại bản này');
  await w.until('bản được dùng lại', () => !document.querySelector('.old-bar') && document.querySelector('iframe')?.contentDocument?.body?.textContent.includes('Thêm. Tiếng Việt'));
  check('dùng lại Bản cũ thì Bookmark đúng trở lại', (await marks())[0] === 'Chỗ cần nhớ', await marks());
  await w.until('Đoạn tô vẽ lại', () => document.querySelector('iframe').contentWindow.CSS.highlights.get('hl-yellow')?.size === 1);
  check('dùng lại Bản cũ thì Đoạn tô đúng trở lại', (await marks()).at(-1) === 'Tiếng Việt', await marks());
  const olds = await w.invoke('revisions_list', { document_id: cu });
  check('dùng lại Bản cũ: không mất bản nào', olds.value?.length === 2 && olds.value[0].reason === 'restored', olds);

  // Tìm (US-24): gõ không dấu, chữ vừa sửa trong app, mở ra thấy từ khóa. Bản vừa bị thay không hiện.
  const search = async (q) => {
    await w.js(() => document.querySelector('.side .find').click());
    await w.until('ô tìm', () => document.activeElement?.getAttribute('aria-label') === 'Từ khóa');
    await type(q);
    await sleep(800);
    return w.js(() => [...document.querySelectorAll('.find-row')].map((r) => [r.querySelector('b').textContent, [...r.querySelectorAll('mark')].map((m) => m.textContent).join('|')]));
  };
  const closeSearch = () => w.js(() => document.querySelector('.find-box button').click());
  const gone = await search('"khac han"');
  check('chữ của Bản cũ không hiện khi tìm', gone.length === 0 && (await w.js(() => document.querySelector('.find-note')?.textContent.includes('Không tìm thấy'))), gone);
  await closeSearch();
  const hits = await search('them tieng viet');
  check('gõ không dấu ra chữ vừa sửa, có tô từ khóa', hits[0]?.[0] === 'Cũ' && hits[0][1] === 'Thêm. Tiếng Việt'.replace('. ', '|'), hits);
  await w.js(() => document.querySelector('.find-row').click());
  await w.until('từ khóa được tô trong Tài liệu', () => (document.querySelector('iframe')?.contentWindow.CSS.highlights.get('find')?.size ?? 0) >= 3);
  check('bấm kết quả thì mở Tài liệu, từ khóa được tô', true);

  // Sắp xếp Mục lục (US-25, US-26): kéo thả bằng chuột phải chạy cả khi Tauri giữ bộ nhận kéo thả file của WebView2.
  await w.js(() => [...document.querySelectorAll('.crumb button')].at(-1).click());
  await w.until('màn hình Sách', () => !!document.querySelector('.book-head .more button'));
  await w.js(() => document.querySelector('.book-head .more button').click());
  await w.js(() => [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.includes('Sắp xếp')).click());
  await w.until('Sắp xếp Mục lục', () => document.querySelectorAll('[data-arr-document]').length > 3);
  const titles = () => w.js(() => [...document.querySelectorAll('[data-arr-document] input.inline')].map((i) => i.value));
  const grip = (n) =>
    w.js((i) => {
      const r = document.querySelectorAll('[data-arr-document] .grip')[i].getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height * 0.25) };
    }, n);
  const old = await titles();
  const [from, to] = [await grip(2), await grip(0)];
  await mouse('mouseMoved', from);
  await mouse('mousePressed', from, 1);
  for (let i = 1; i <= 4; i++) await mouse('mouseMoved', { x: from.x, y: Math.round(from.y + ((to.y - from.y) * i) / 4) }, 1);
  await mouse('mouseReleased', to, 0);
  await sleep(400);
  const moved = [old[2], old[0], old[1], ...old.slice(3)];
  check('kéo dòng thứ ba lên đầu bằng chuột, đã ghi vào Thư viện', String(await titles()) === String(moved), [old, await titles()]);
  const stored = (await w.invoke('book_get', { book_id: now.value.book?.id ?? now.value.id })).value.sections[0].documents.map((d) => d.title);
  check('Rust giữ đúng thứ tự mới', String(stored) === String(moved), stored);

  // Lấy ra (US-31, US-32). Hộp chọn chỗ của Windows không bấm từ đây được nên gọi thẳng command.
  const out = join(temp, 'lấy ra');
  mkdirSync(out);
  const bookId = now.value.book?.id ?? now.value.id;
  const sections = (await w.invoke('book_get', { book_id: bookId })).value.sections;
  const picture = sections[0].documents.find((d) => d.title === 'Hình');
  const saved = await w.invoke('document_save_original', { document_id: picture.id, path: join(out, 'Hình lưu ra.bin') });
  check('Lưu file gốc: giống hệt một File gốc trong Thư viện', !saved.error && hasOriginal(join(out, 'Hình lưu ra.bin')), saved.error);
  const exported = (await w.invoke('book_export', { book_id: bookId, folder: out })).value;
  const total = sections.reduce((n, s) => n + s.documents.length, 0);
  check('Xuất sách: đủ số Tài liệu, không cái nào hỏng', exported?.document_count === total && exported.damaged.length === 0, exported);
  const first = join(exported.folder, `01 ${sections[0].title}`);
  const names = readdirSync(first);
  check('Xuất sách: đánh số đúng thứ tự Mục lục', names.length === sections[0].documents.length && names.every((n, i) => n.startsWith(`${String(i + 1).padStart(2, '0')} `)), names);
  check('Xuất sách: từng file giống hệt File gốc', names.every((n) => hasOriginal(join(first, n))));
  check('xuất lần nữa thì ra folder (2)', (await w.invoke('book_export', { book_id: bookId, folder: out })).value.folder.endsWith(' (2)'));
  check('không xuất vào trong Thư viện', (await w.invoke('book_export', { book_id: bookId, folder: library })).error?.code === 'DIR_NOT_WRITABLE');

  // Thùng rác (US-28, US-29, US-30): xóa khi đang đọc, Khôi phục, rồi xóa hẳn thì File gốc mất khỏi đĩa.
  await press('Xong');
  await openDoc(w, 'Hình');
  await w.until('nút Xóa', () => !!document.querySelector('.write-acts'));
  await rare('Xóa');
  const toast = (text) => w.until(`câu báo "${text}"`, (t) => document.querySelector('.toast span')?.textContent.startsWith(t), text);
  await toast('Đã chuyển vào Thùng rác.');
  await press('Hoàn tác');
  await toast('Đã khôi phục vào Kiểm app thật ›');
  await press('Mở');
  await w.until('đọc lại ảnh vừa khôi phục', () => document.querySelector('.crumb b')?.textContent === 'Hình' && !!document.querySelector('.write-acts'));
  await rare('Xóa');
  await toast('Đã chuyển vào Thùng rác.');
  const files2 = originals();
  await w.js(() => [...document.querySelectorAll('.side-foot button')].find((b) => b.textContent.includes('Thùng rác')).click());
  await w.until('dòng vừa xóa', () => document.querySelector('.trash b')?.textContent === 'Hình');
  check('Thùng rác có dòng vừa xóa và Bản cũ của bài đã sửa', await w.js(() => [...document.querySelectorAll('.trash > li b')].some((b) => b.textContent.startsWith('Bản cũ của Cũ'))));
  await press('Xóa hẳn');
  await w.until('câu hỏi xóa hẳn', () => document.querySelector('.dlg h2')?.textContent.startsWith('Xóa hẳn 1 Tài liệu, '));
  await w.js(() => document.querySelector('.dlg .danger').click());
  await toast('Đã xóa hẳn.');
  check('xóa hẳn thì File gốc mất khỏi đĩa, chỉ đúng một file', originals() === files2 - 1, [files2, originals()]);

  await w.invoke('settings_update', { changes: { theme: 'dark' } });
  await sleep(300);
  check('chọn Tối thì WebView2 cũng theo Tối', await w.js(() => matchMedia('(prefers-color-scheme: dark)').matches));
  const blocked = await w.invoke('link_open', { url: 'file:///C:/Windows/notepad.exe' });
  check('link file: bị chặn ở Rust', blocked.error?.code === 'LINK_BLOCKED', blocked);

  if (BIG) {
    const added = await addFile(w, section, BIG, { page_count: 386, texts: [] });
    check('thêm PDF lớn', !added.error, added.error);
    await w.js(() => document.querySelectorAll('.crumb button')[0]?.click());
    await sleep(3000);
    const { mb: base, args } = memory(w.app.pid);
    check('cờ --disable-accelerated-2d-canvas có tới WebView2', args.includes('--disable-accelerated-2d-canvas'), args);
    // Bước Thùng rác ở trên kết thúc ngoài Sách.
    await w.until('Sách hoặc Mục lục', () => !!document.querySelector('.book-card, .doc-row'));
    await w.js(() => document.querySelector('.book-card')?.click());
    const t0 = Date.now();
    await w.until('dòng PDF', () => [...document.querySelectorAll('.doc-row')].some((r) => r.textContent.includes('PDF')));
    check('PDF không có chữ mang dòng "Không tìm được bên trong"', await w.js(() => document.querySelector('main').textContent.includes('Không tìm được bên trong')));
    await w.js(() => [...document.querySelectorAll('.doc-row')].find((r) => r.textContent.includes('PDF')).click());
    await w.until('Trang đầu', () => !!document.querySelector('.pdf-page canvas'));
    console.log(`Mức nền ${JSON.stringify(base)}. Trang đầu sau ${Date.now() - t0} ms.`);
    const max = await w.js(() => {
      const b = document.querySelector('.scroll.read');
      return b.scrollHeight - b.clientHeight;
    });
    let peak = 0;
    for (let i = 0; i <= 386; i++) {
      await w.js((y) => void (document.querySelector('.scroll.read').scrollTop = y), (max * i) / 386);
      await sleep(150);
      if (i % 16 !== 0 && i !== 386) continue;
      const { mb } = memory(w.app.pid);
      peak = Math.max(peak, mb.total - base.total);
      console.log(`  Trang ${await w.js(() => document.querySelector('.page-box input').value)}: +${mb.total - base.total} MB  ${JSON.stringify(mb)}`);
    }
    check(`bộ nhớ tăng không quá 450 MB khi cuộn hết file (cao nhất ${peak})`, peak <= 450);
  }
  // Backup và Khôi phục từ backup (US-33, US-35): lần mở sau app tự backup, rồi dựng lại Thư viện ở thư mục khác và mở lên.
  const [backupDir, restoredDir] = [join(temp, 'usb'), join(temp, 'thu-vien-moi')];
  mkdirSync(backupDir);
  const inside = await w.invoke('settings_update', { changes: { backup_folder: join(library, 'originals') } });
  check('thư mục backup nằm trong Thư viện thì từ chối', inside.error?.code === 'BACKUP_FOLDER_INVALID', inside);
  await w.invoke('settings_update', { changes: { backup_folder: backupDir } });
  check('không có lỗi nào trong trang', w.problems.length === 0, w.problems);
  check('đóng app', await w.close());
  w = await open();
  const backedUp = async () => {
    for (let i = 0; i < 300; i++) {
      const { last } = (await w.invoke('backup_status')).value;
      // Lần trước có thể đóng app đúng lúc vừa backup: lần đó ghi là bị ngắt, app phải tự backup lại.
      if (last && last.status !== 'running' && last.error_code !== 'INTERRUPTED') return last;
      await sleep(100);
    }
    return null;
  };
  const auto = await backedUp();
  check('mở app thì tự backup bản của hôm nay', auto?.status === 'ok' && auto.files_missing === 0, auto);
  await w.until('giờ backup ở cột trái', () => document.querySelector('.side-backup')?.textContent.startsWith('Backup: '));
  await w.js(() => [...document.querySelectorAll('.side-foot button')].find((b) => b.textContent.includes('Cài đặt')).click());
  await w.until('mục Backup', () => !!document.querySelector('.backup'));
  await w.js(() => [...document.querySelectorAll('.backup button')].find((b) => b.textContent === 'Backup ngay').click());
  await w.until('câu báo backup xong', () => document.querySelector('.toast span')?.textContent.startsWith('Đã backup xong.'));

  const snapshots = (await w.invoke('backup_snapshots', { folder: backupDir })).value;
  const books = (await w.invoke('books_list', { tag_id: null })).value;
  check('có hai bản, đủ số Sách', snapshots.length === 2 && snapshots.every((s) => s.book_count === books.length), snapshots);
  /** Mọi file của Thư viện phải có trong bản khôi phục, kèm mã băm. */
  const contents = (dir) =>
    ['originals', 'views', 'drafts'].flatMap((top) =>
      (existsSync(join(dir, top)) ? readdirSync(join(dir, top), { recursive: true, withFileTypes: true }) : [])
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name))
        .map((p) => `${p.slice(dir.length)} ${createHash('sha256').update(readFileSync(p)).digest('hex')}`),
    );
  const kept = contents(library).sort();
  check('không khôi phục đè lên Thư viện đang dùng', (await w.invoke('backup_restore', { snapshot: snapshots[0].path, path: library })).error?.code === 'DIR_NOT_EMPTY');
  const back = await w.invoke('backup_restore', { snapshot: snapshots[0].path, path: restoredDir });
  check('khôi phục xong, không mất gì', back.value?.damaged.length === 0 && back.value.covers.length === 0 && back.value.missing_backup_folder === null, back);
  check('app chuyển sang Thư viện vừa khôi phục', back.value?.state.library_path === restoredDir, back.value?.state);
  check(`${kept.length} file giống hệt Thư viện cũ`, kept.length > 10 && JSON.stringify(contents(restoredDir).sort()) === JSON.stringify(kept));
  check('Thư viện cũ còn nguyên', JSON.stringify(contents(library).sort()) === JSON.stringify(kept));
  check('đóng app sau khi khôi phục', await w.close());
  w = await open();
  const again = (await w.invoke('books_list', { tag_id: null })).value;
  const plain = (list) => JSON.stringify(list.map((b) => [b.title, b.document_count, b.done_count]));
  check('mở lên đủ Sách và Tài liệu', plain(again) === plain(books), again);
  await openDoc(w, 'Cũ');
  await w.until('đọc được Tài liệu trong Thư viện khôi phục', () => document.querySelector('iframe')?.contentDocument?.body?.textContent.trim().length > 0);
  check('không có lỗi nào trong trang sau khi khôi phục', w.problems.length === 0, w.problems);
  check('đóng app lần cuối', await w.close());
  const config = join(temp, 'BokStorage', 'config.json');
  check('cấu hình nằm ở thư mục tạm', existsSync(config) && readFileSync(config, 'utf8').includes('thu-vien-moi'));
} catch (e) {
  check(e.stack, false);
} finally {
  await finish(w);
}
