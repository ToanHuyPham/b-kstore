/**
 * Kiểm những thứ khung web phải có để app chạy đúng, trên WebKitGTK thật: `node scripts/thu-webkit.mjs <bokstorage>`.
 * Chỉ dùng trên Linux. WebView2 thì các script khác đã kiểm.
 */
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOKDOC, addFile, check, files, finish, library, mediaRoot, open, openDoc, sleep } from './app-that.mjs';
import { silentMp3, tryPlay, unknownCodec } from './mau-am-thanh.mjs';

let w;
try {
  w = await open();
  console.log(await w.js(() => navigator.userAgent));
  await w.invoke('library_create', { path: library });
  const book = await w.invoke('book_create', { request_id: crypto.randomUUID(), title: 'Kiểm WebKitGTK', description: '', tags: [] });
  const section = book.value.sections[0].id;
  const css = await w.js(() =>
    ['color: light-dark(red, blue)', 'height: 1dvh', 'field-sizing: content', 'scrollbar-width: thin', '-webkit-user-select: none', 'zoom: 2', 'color: color-mix(in srgb, red, blue)', 'text-wrap: balance', 'inset: 0', 'overflow: clip'].filter((d) => !CSS.supports(d)),
  );
  // Thiếu field-sizing thì ô nhập chỉ không tự giãn.
  check('CSS app dùng đều có', css.filter((d) => !/field-sizing|text-wrap/.test(d)).length === 0, css);
  console.log('   Không có:', css.join(' · ') || 'không thiếu gì');
  const missing = await w.js(() => {
    const need = {
      highlights: 'highlights' in CSS,
      ':has()': CSS.supports('selector(:has(a))'),
      '::highlight()': CSS.supports('selector(::highlight(a))'),
      adoptedStyleSheets: 'adoptedStyleSheets' in document,
      replaceSync: 'replaceSync' in CSSStyleSheet.prototype,
      getCoalescedEvents: 'getCoalescedEvents' in PointerEvent.prototype,
      showModal: 'showModal' in HTMLDialogElement.prototype,
      inert: 'inert' in HTMLElement.prototype,
      Segmenter: 'Segmenter' in Intl,
      'Promise.withResolvers': 'withResolvers' in Promise,
      'Uint8Array.toHex': 'toHex' in Uint8Array.prototype,
      'Map.getOrInsertComputed': 'getOrInsertComputed' in Map.prototype,
      'Math.sumPrecise': 'sumPrecise' in Math,
      'ReadableStream asyncIterator': Symbol.asyncIterator in ReadableStream.prototype,
      OffscreenCanvas: 'OffscreenCanvas' in window,
    };
    return Object.keys(need).filter((k) => !need[k]);
  });
  console.log('   JS không có:', missing.join(' · ') || 'không thiếu gì');
  check('đủ phần app bắt buộc phải có', !missing.some((m) => ['highlights', ':has()', '::highlight()', 'adoptedStyleSheets', 'replaceSync', 'inert'].includes(m)), missing);

  const sample = join(import.meta.dirname, '../src-tauri/mau/mau.mp4');
  copyFileSync(sample, join(files, 'a.mp4'));
  writeFileSync(join(files, 'a.mp3'), silentMp3(60));
  writeFileSync(join(files, 'la.mp4'), unknownCodec(readFileSync(sample)));
  const player = readdirSync(join(import.meta.dirname, '../dist/assets')).find((f) => /^media-.*\.js$/.test(f));
  for (const [name, kind, want] of [['a.mp3', 'audio', 'ok'], ['a.mp4', 'video', 'ok'], ['la.mp4', 'video', 'unsupported']]) {
    const begin = await w.invoke('import_begin', { target: { section_id: section }, paths: [join(files, name)] });
    const url = `${BOOKDOC}import/${begin.value.items[0].item_id}`;
    const read = await w.js((u) => fetch(u, { headers: { Range: 'bytes=0-9' } }).then(async (r) => [r.status, r.headers.get('Content-Range'), (await r.arrayBuffer()).byteLength], String), url);
    check(`${name}: đọc một đoạn bằng Range`, read[0] === 206 && read[2] === 10, read);
    const media = `${await mediaRoot(w)}import/${begin.value.items[0].item_id}`;
    const t = Date.now();
    const got = await w.js(tryPlay, player, media, kind);
    const why = await w.js((u, k) => new Promise((r) => { const e = document.createElement(k); e.onerror = () => r([e.error?.code, e.error?.message]); e.onloadeddata = () => r('phát được'); setTimeout(() => r('chờ mãi'), 8000); e.src = u; }), media, kind);
    check(`${name}: thử phát`, got === want, [got, why, Date.now() - t]);
  }
  writeFileSync(join(files, 'Bài.md'), '# Bài đọc thử\n\nChữ tiếng Việt có dấu: ắ ằ ẳ ẵ ặ.\n\n- một\n- hai\n\n| A | B |\n|---|---|\n| 1 | 2 |\n');
  const md = await addFile(w, section, join(files, 'Bài.md'));
  check('thêm .md', !md.error, md.error);
  await w.send('Page.reload');
  await w.until('Sách', () => !!document.querySelector('.book-card, .doc-row'));
  await w.js(() => document.querySelector('.book-card')?.click());
  await w.until('Mục lục', () => !!document.querySelector('.doc-row'));
  await w.js(() => [...document.querySelectorAll('.doc-row')].find((r) => r.textContent.includes('Bài')).click());
  await w.until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible').catch(async (e) => {
    const state = await w.js(() => {
      const [f, d] = [document.querySelector('iframe'), document.querySelector('iframe')?.contentDocument];
      return { style: f?.getAttribute('style'), url: d?.URL, ready: d?.readyState, height: d?.body?.getBoundingClientRect().height, text: d?.body?.textContent.slice(0, 40) };
    });
    throw new Error(`${e.message} ${JSON.stringify(state)}`);
  });
  const read = await w.js(() => {
    const d = document.querySelector('iframe').contentDocument;
    const s = d.defaultView.getComputedStyle(d.querySelector('h1'));
    return { h1: d.querySelector('h1').textContent, font: s.fontFamily, size: s.fontSize, height: document.querySelector('iframe').clientHeight, sheets: d.styleSheets.length };
  });
  check('Khung đọc có chữ và CSS của app', read.h1 === 'Bài đọc thử' && read.sheets > 0 && read.height > 100, read);
  console.log(JSON.stringify(read));
  if (process.env.ANH_LOI) writeFileSync(process.env.ANH_LOI, await w.shot());

  // Chỗ đang đọc sau khi đóng app: lặp lại nhiều lần vì sai thì chỉ sai khi vừa đúng lúc.
  writeFileSync(join(files, 'Dài.md'), Array.from({ length: 120 }, (_, i) => `Đoạn ${i + 1}. ${'Chữ để cuộn. '.repeat(20)}`).join('\n\n'));
  const long = (await addFile(w, section, join(files, 'Dài.md'))).value.document.id;
  await w.send('Page.reload');
  await openDoc(w, 'Dài');
  const visible = () => document.querySelector('iframe')?.style.visibility === 'visible';
  const top = () => w.js(() => {
    const [f, box] = [document.querySelector('iframe'), document.querySelector('.scroll.read')];
    const y = box.getBoundingClientRect().top - f.getBoundingClientRect().top;
    const p = [...f.contentDocument.querySelectorAll('p')].findLast((x) => x.getBoundingClientRect().top <= y + 1);
    return [p?.textContent.slice(0, 9) ?? null, Math.round(box.scrollTop), f.clientHeight];
  });
  for (let i = 1; i <= 10; i++) {
    await w.until('Khung đọc', visible);
    // Nửa số lần nạp lại trang trước, và đóng ngay sau khi cuộn.
    if (i % 2) {
      await w.send('Page.reload');
      await openDoc(w, 'Dài');
      await w.until('Khung đọc', visible);
    }
    await w.js((y) => {
      const box = document.querySelector('.scroll.read');
      window.__heard = [];
      const from = performance.now();
      box.addEventListener('scroll', (e) => window.__heard.push([Math.round(performance.now() - from), Math.round(box.scrollTop), e.isTrusted]));
      box.scrollTop = y;
    }, 3000 + i * 500);
    await sleep(i % 3 ? 300 : 0);
    const heard = await w.js(() => window.__heard);
    const before = await top();
    check(`lần ${i}: đóng app`, await w.close());
    w = await open();
    await w.until('nút Đọc tiếp', () => [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Đọc tiếp')));
    const saved = (await w.invoke('document_open', { document_id: long })).value?.position;
    await w.js(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Đọc tiếp')).click());
    await w.until('Khung đọc', visible);
    const at = [await top()];
    for (const ms of [300, 1200]) {
      await sleep(ms);
      at.push(await top());
    }
    check(`lần ${i}: mở lại thì về đúng đoạn`, at[1][0] === before[0] && at[2][0] === before[0], { before, heard, saved, at });
  }
  check('đóng app', await w.close());
} catch (e) {
  check(e.stack, false);
} finally {
  await finish(w);
}
