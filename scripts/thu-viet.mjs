/**
 * Kiểm màn hình Viết trên trình duyệt thật: Edge chạy ẩn, với đúng CSP của bản phát hành.
 * Chạy: npm run build, rồi node scripts/thu-viet.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

const words = 'Docker đóng gói app cùng mọi thứ nó cần thành một image, chạy ở máy nào cũng như nhau. '.repeat(3).trim();
const blocks = ['# Cài đặt', ...Array.from({ length: 80 }, (_, i) => `Đoạn ${i + 1}. ${words}`)];
const LONG = `${blocks.join('\n\n')}\n`;
const MIXED = `## Đủ loại

Chữ **đậm**, *nghiêng*, ~~gạch~~, \`code\`, [link](https://a.vn), <kbd>Ctrl</kbd>.

- một
- hai

- [x] xong
- [ ] chưa

> Trích dẫn

| Cột | Số |
| --- | --- |
| a | 1 |

\`\`\`
npm test
\`\`\`

<details>
<summary>Thêm</summary>
</details>

![mạng](https://b.vn/theo-doi.png)
`;
const TXT = Array.from({ length: 200 }, (_, i) => `dòng ${i + 1} ${i % 7 ? '' : words}`).join('\n');
/** Bản đọc giả, có `data-sourcepos` đếm theo code point như Rust làm. */
const view = (text, separator) => {
  let at = 0;
  return text.split(separator).map((b) => {
    const html = `<p data-sourcepos="${at}-${at + [...b].length}">${b}</p>`;
    at += [...b].length + separator.length;
    return html;
  }).join('\n');
};
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80"><rect width="300" height="80" fill="#1f5c4a"/></svg>';

const app = await openApp({
  docs: [
    { id: 1, title: 'Bài dài', kind: 'md', body: LONG },
    { id: 2, title: 'Đủ loại', kind: 'md', body: MIXED },
    { id: 3, title: 'Nhật ký', kind: 'txt', body: TXT },
  ],
  bookdoc: (url) => {
    if (url.pathname.startsWith('/draft/')) return { type: 'image/svg+xml', body: SVG };
    return { type: 'text/html; charset=utf-8', body: url.pathname.startsWith('/view/3/') ? view(TXT, '\n') : view(LONG, '\n\n') };
  },
  shots: process.argv[2],
});
const { served, outside, problems, send, js, sleep, until, check, shot, centerOf, click, key, calls } = app;

const CTRL = 2;
const type = (text) => send('Input.insertText', { text });
const press = async (name) => {
  await until(`nút ${name}`, (n) => !!document.querySelector(`main button[aria-label="${n}"]`) || [...document.querySelectorAll('main button, aside button')].some((b) => b.textContent.trim() === n), name);
  const at = await js((n) => {
    const b = document.querySelector(`main button[aria-label="${n}"]`) ?? [...document.querySelectorAll('main button, aside button')].find((x) => x.textContent.trim() === n);
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, name);
  await click(at);
  await sleep(60);
};
const openBook = async () => {
  await until('cột trái', () => !!document.querySelector('.side .bk'));
  await js(() => document.querySelector('.side .bk').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
};
const openDoc = async (n) => {
  await openBook();
  await js((i) => document.querySelectorAll('.doc-row')[i].click(), n);
  await until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  await sleep(200);
};
const ready = (selector) => until('khung soạn', (s) => !!document.querySelector(s), selector);
const lastFinish = async (n) => {
  await until('Xong', (c) => JSON.parse(sessionStorage.st).calls.filter((x) => x[0] === 'edit_finish').length >= c, n);
  return (await calls('edit_finish')).at(-1);
};
const readTop = () =>
  js(() => {
    const frame = document.querySelector('iframe');
    const y = document.querySelector('.scroll.read').getBoundingClientRect().top - frame.getBoundingClientRect().top;
    return [...frame.contentDocument.querySelectorAll('[data-sourcepos]')].findLast((e) => e.getBoundingClientRect().top <= y + 1)?.textContent.slice(0, 8);
  });
/** Khối đầu tiên thấy được dưới thanh công cụ. */
const writeTop = () =>
  js(() => {
    const y = document.querySelector('.w-tools').getBoundingClientRect().bottom;
    return [...document.querySelector('.ProseMirror').children].find((e) => e.getBoundingClientRect().bottom > y + 2)?.textContent.slice(0, 8);
  });

try {
  // Viết mới
  await openBook();
  check('chưa viết thì chưa nạp khung soạn', !served.some((p) => /Writer/.test(p)), served);
  await press('Viết mới trong Mục Cơ bản');
  await ready('.ProseMirror');
  await type('Bài đầu tiên');
  await key('Enter', 13);
  check('khung trống có chữ gợi ý', await js(() => getComputedStyle(document.querySelector('.ProseMirror > p'), '::before').content.includes('Viết ở đây')));
  await shot('viet-moi');
  await press('Tiêu đề');
  await type('Ý chính');
  await key('Enter', 13);
  await press('Danh sách');
  await type('một');
  await key('Enter', 13);
  await type('hai');
  await key('Enter', 13);
  await key('Enter', 13);
  await press('Đậm');
  await type('đậm');
  await press('Đậm');
  await type(' thường');
  await until('tự lưu', () => /^Đã lưu lúc/.test(document.querySelector('.saved').textContent));
  const draft = (await calls('edit_save_draft')).at(-1);
  check('tự lưu đúng chữ đã gõ bằng thanh công cụ', draft.title === 'Bài đầu tiên' && draft.body === '## Ý chính\n\n- một\n- hai\n\n**đậm** thường\n', draft);
  check('CSS của khung soạn có hiệu lực', await js(() => getComputedStyle(document.querySelector('.ProseMirror')).whiteSpace === 'break-spaces' && getComputedStyle(document.querySelector('.ProseMirror')).fontFamily.includes('Literata')));

  // Ctrl+Z, Ctrl+Y
  await key('z', 90, CTRL);
  const undone = await js(() => document.querySelector('.ProseMirror').textContent);
  await key('y', 89, CTRL);
  const redone = await js(() => document.querySelector('.ProseMirror').textContent);
  check('Ctrl+Z, Ctrl+Y', !undone.endsWith('thường') && redone.endsWith('đậm thường'), { undone, redone });

  // Bảng
  await key('Enter', 13);
  await press('Bảng');
  await type('Cột');
  await press('Thêm cột');
  await press('Xóa dòng');
  check('bảng: thêm cột, xóa dòng', await js(() => document.querySelectorAll('.ProseMirror tr').length === 2 && document.querySelector('.ProseMirror tr').children.length === 4));
  await shot('viet-bang');
  await press('Xóa bảng');

  // Dán từ Word: danh sách, bảng; script và ảnh mạng không vào
  await js(() => {
    const data = new DataTransfer();
    const item = (t) => `<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·</span>${t}</p>`;
    data.setData('text/html', `<style>p{color:red}</style>${item('Word một')}${item('Word hai')}<img src="https://b.vn/word.png" onerror="window.__hacked=1"><script>window.__hacked=1</script>`);
    data.setData('text/plain', 'Word một Word hai');
    document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  check('dán danh sách từ Word', await js(() => [...document.querySelectorAll('.ProseMirror li')].filter((l) => l.textContent.startsWith('Word')).length === 2));

  // Dán ảnh, kéo thả ảnh vào đúng chỗ
  await js(() => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([1, 2, 3])], 'chup.png', { type: 'image/png' }));
    document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await until('ảnh dán', () => document.querySelector('.ProseMirror .pad-img img')?.naturalWidth === 300);
  await js(() => {
    const r = document.querySelector('.ProseMirror h2').getBoundingClientRect();
    window.__emit('tauri://drag-drop', { paths: ['C:\\a.png'], position: { x: r.left + 2, y: r.top + r.height / 2 } });
  });
  await until('ảnh thả vào tiêu đề', () => document.querySelector('.ProseMirror h2 .pad-img img')?.naturalWidth === 300);
  check('ảnh kéo thả gửi đường dẫn cho Rust', (await calls('edit_add_image')).at(-1)?.path === 'C:\\a.png');
  await press('Xong');
  const made = await lastFinish(1);
  check('Xong gửi cả bài kèm ảnh', /^## !\[\]\(images\/2\.svg\)Ý chính/.test(made.body) && made.body.includes('![](images/1.svg)') && made.body.includes('- Word một\n- Word hai'), made.body);

  // Đủ loại nội dung
  await openDoc(1);
  await press('Sửa');
  await ready('.ProseMirror');
  await sleep(300);
  await shot('viet-du-loai');
  check('mẩu giữ nguyên hiện dạng chữ', await js(() => [...document.querySelectorAll('.raw')].map((e) => e.textContent.split('\n')[0]).join() === '<kbd>Ctrl</kbd>,<details>'));
  check('ô việc bấm được', await js(() => {
    const boxes = document.querySelectorAll('.ProseMirror input[type=checkbox]');
    boxes[1].click();
    return boxes.length === 2 && boxes[0].checked && boxes[1].checked;
  }));
  await press('Xong');
  const mixed = await lastFinish(2);
  check('chỉ chỗ vừa sửa đổi', mixed.body === MIXED.replace('- [ ] chưa', '- [x] chưa').replace('| Cột | Số |', '| Cột | Số  |').replace('| a | 1 |', '| a   | 1   |'), mixed.body);

  // Mở đúng chỗ đang đọc, Xong thì về đúng chỗ đang xem
  await openDoc(0);
  await js(() => {
    const p = document.querySelector('iframe').contentDocument.querySelectorAll('[data-sourcepos]')[40];
    document.querySelector('.scroll.read').scrollTop += p.getBoundingClientRect().top - document.querySelector('iframe').contentWindow.scrollY + document.querySelector('iframe').getBoundingClientRect().top - document.querySelector('.scroll.read').getBoundingClientRect().top + 5;
  });
  await sleep(150);
  const reading = await readTop();
  await press('Sửa');
  await ready('.ProseMirror');
  await sleep(200);
  const opened = await writeTop();
  check('Sửa mở đúng đoạn đang đọc', reading && reading === opened, { reading, opened });
  check('thanh công cụ dính trên đầu', await js(() => Math.abs(document.querySelector('.w-tools').getBoundingClientRect().top - document.querySelector('.write .scroll').getBoundingClientRect().top) < 2));
  await js(() => (document.querySelector('.write .scroll').scrollTop += 1500));
  await sleep(100);
  const left = await writeTop();
  await press('Xong');
  const same = await lastFinish(3);
  check('không sửa gì thì body là null', same.body === null, same);
  await until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  await sleep(300);
  const back = await readTop();
  check('Xong thì đọc tiếp ở chỗ đang xem', left === back, { left, back });

  // .txt
  await openDoc(2);
  await js(() => (document.querySelector('.scroll.read').scrollTop = 2500));
  await sleep(150);
  const line = await readTop();
  await press('Sửa');
  await ready('.plain-pad');
  await sleep(200);
  const caret = await js(() => {
    const t = document.querySelector('.plain-pad');
    return { line: t.value.slice(t.value.lastIndexOf('\n', t.selectionStart - 1) + 1).slice(0, 8), scrolled: document.querySelector('.write .scroll').scrollTop, focused: document.activeElement === t, inner: t.scrollHeight - t.clientHeight };
  });
  check('.txt mở đúng dòng đang đọc, chỉ một thanh cuộn', caret.line === line && caret.scrolled > 500 && caret.focused && caret.inner <= 1, { line, caret });
  await shot('viet-txt');
  await press('Xong');
  const txt = await lastFinish(4);
  const kept = TXT.slice(txt.char_offset, txt.char_offset + 8);
  const number = (s) => Number(/\d+/.exec(s)?.[0]);
  check('.txt Xong giữ chỗ đang xem', txt.body === null && Math.abs(number(kept) - number(line)) <= 1, { kept, line });

  // Cửa sổ hẹp, nền tối
  await send('Emulation.setDeviceMetricsOverride', { width: 800, height: 600, deviceScaleFactor: 1, mobile: false });
  await js(() => (document.documentElement.dataset.theme = 'dark'));
  await openDocNarrow();
  await shot('viet-hep-toi');
  check('cửa sổ hẹp: không tràn ngang', await js(() => {
    const b = document.querySelector('.write .scroll');
    const top = document.querySelector('.write .top');
    return b.scrollWidth <= b.clientWidth && top.scrollWidth <= top.clientWidth;
  }));

  check('CSP không chặn gì của app', (await js(() => window.__blocked)).length === 0, await js(() => window.__blocked));
  check('không script nào từ nội dung dán chạy', (await js(() => window.__hacked ?? null)) === null);
  check('không xin gì ra mạng', outside.length === 0, outside);
  check('không lỗi JavaScript', problems.length === 0, problems);
} catch (e) {
  check(e.message, false);
  await shot('loi');
} finally {
  await app.finish();
}

async function openDocNarrow() {
  await js(() => document.querySelector('.crumb button').click());
  await until('Mục lục', () => !!document.querySelector('.doc-row'));
  await js(() => document.querySelectorAll('.doc-row')[1].click());
  await until('Khung đọc', () => document.querySelector('iframe')?.style.visibility === 'visible');
  await shot('doc-hep');
  await js(() => document.querySelector('.top .write-acts button').click());
  await ready('.ProseMirror');
  await sleep(200);
}
