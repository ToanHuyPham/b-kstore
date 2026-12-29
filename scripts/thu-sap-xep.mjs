/**
 * Kiểm Sắp xếp Mục lục trên Edge chạy ẩn (US-08, US-25, US-26): kéo bằng chuột trong Mục, sang Mục khác, nhiều Tài liệu
 * một lúc, tự cuộn khi kéo tới mép; bàn phím; cửa sổ rộng và hẹp.
 * Chạy: npm run build, rồi node scripts/thu-sap-xep.mjs [thư mục lưu ảnh chụp]
 */
import { openApp } from './edge-an.mjs';

const app = await openApp({
  docs: [{ id: 1, title: 'a', kind: 'md' }],
  bookdoc: () => ({ status: 404 }),
  shots: process.argv[2],
  // Sách giả ba Mục, giữ thứ tự trong `sessionStorage` như Rust giữ trong database.
  fake: () => {
    const start = () => [
      { id: 5, title: 'Cơ bản', documents: ['Giới thiệu', 'Cài đặt', 'Image và Container, một tên khá dài để xem có tràn ra ngoài hay không', 'Volume'].map((title, i) => ({ id: i + 1, title })) },
      { id: 6, title: 'Trống', documents: [] },
      { id: 7, title: 'Nâng cao', documents: Array.from({ length: 30 }, (_, i) => ({ id: 100 + i, title: `Bài ${i + 1}` })) },
    ];
    const toc = (st) => (st.toc ??= start());
    const book = (st) => ({
      id: 1, title: 'Học Docker', description: '', cover_hash: null, cover_color: '#1F4E79', tags: [], document_count: 34, done_count: 0, created_at: '', last_read_at: null, last_document_id: null,
      sections: toc(st).map((s) => ({ ...s, documents: s.documents.map((d) => ({ ...d, status: 'unread', kind: 'md', page_count: null, has_text: true })) })),
    });
    return {
      books_list: (st) => [book(st)],
      book_get: book,
      sections_reorder: (st, a) => {
        st.toc = a.section_ids.map((id) => toc(st).find((s) => s.id === id));
        return book(st);
      },
      document_rename: (st, a) => {
        toc(st).flatMap((s) => s.documents).find((d) => d.id === a.document_id).title = a.title;
        return book(st);
      },
      documents_move: (st, a) => {
        const all = toc(st).flatMap((s) => s.documents);
        const to = toc(st).find((s) => s.id === a.section_id);
        const at = a.before_id === null ? to.documents.length : to.documents.findIndex((d) => d.id === a.before_id);
        const stay = (d) => !a.document_ids.includes(d.id);
        const next = [...to.documents.slice(0, at).filter(stay), ...a.document_ids.map((id) => all.find((d) => d.id === id)), ...to.documents.slice(at).filter(stay)];
        for (const s of toc(st)) s.documents = s.documents.filter(stay);
        to.documents = next;
      },
    };
  },
});
const { outside, problems, send, js, sleep, until, check, shot, key, click, mouse } = app;

const size = (width, height = 800) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const order = () => js(() => [...document.querySelectorAll('[data-arr-section]')].map((s) => `${s.dataset.arrSection}: ${[...s.querySelectorAll('[data-arr-document]')].slice(0, 6).map((d) => d.dataset.arrDocument).join(' ')}`.trim()));
/** Tọa độ của một phần tử; `part` là chỗ theo chiều cao, 0 là mép trên. */
const at = (selector, part = 0.5) =>
  js((s, p) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height * p) };
  }, selector, part);
const doc = (id) => `[data-arr-document="${id}"]`;
const hold = async (selector) => {
  const from = await at(`${selector} .grip`);
  await mouse('mouseMoved', from);
  await mouse('mousePressed', from, { button: 'left', clickCount: 1 });
  return from;
};
const moveTo = async (from, to) => {
  for (let i = 1; i <= 5; i++) await mouse('mouseMoved', { x: from.x + ((to.x - from.x) * i) / 5, y: from.y + ((to.y - from.y) * i) / 5 }, { button: 'left', buttons: 1 });
  await sleep(60);
};
const drop = async (to) => {
  await mouse('mouseReleased', to, { button: 'left', clickCount: 1 });
  // Chờ các dòng trượt xong (180 ms) rồi mới đo chỗ.
  await sleep(300);
};
const drag = async (selector, to) => {
  await moveTo(await hold(selector), to);
  await drop(to);
};

try {
  await size(1280);
  await until('Sách', () => !!document.querySelector('.book-card'));
  await js(() => document.querySelector('.book-card').click());
  await until('màn hình Sách', () => !!document.querySelector('.book-head .more button'));
  await js(() => document.querySelector('.book-head .more button').click());
  await js(() => [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.includes('Sắp xếp')).click());
  await until('Sắp xếp Mục lục', () => document.querySelectorAll('[data-arr-section]').length === 3);
  await shot('sap-xep');

  let from = await hold(doc(1));
  await moveTo(from, await at(doc(3), 0.8));
  check('đang kéo: có vạch ở chỗ sẽ thả và tên đi theo chuột', (await js(() => [document.querySelector('.before')?.dataset.arrDocument, document.querySelector('.drag-chip')?.textContent].join())) === '4,Giới thiệu');
  await shot('dang-keo');
  await drop(await at(doc(3), 0.8));
  check('thả nửa dưới một dòng thì đứng sau dòng đó', (await order())[0] === '5: 2 3 1 4', await order());
  await drag(doc(4), await at(doc(2), 0.2));
  check('thả nửa trên thì đứng trước', (await order())[0] === '5: 4 2 3 1', await order());
  await drag(doc(2), await at('[data-arr-section="6"] .arr-head-row'));
  check('kéo vào Mục trống', (await order())[1] === '6: 2', await order());
  await drag(doc(3), await at('[data-arr-section="7"] .arr-head-row small'));
  check('thả lên tên Mục thì đứng đầu Mục', (await order())[2].startsWith('7: 3 100 101'), await order());

  const calls = (await app.calls('documents_move')).length;
  from = await hold(doc(4));
  await moveTo(from, await at(doc(1), 0.8));
  await key('Escape', 27);
  check('Esc thì bỏ kéo', await js(() => !document.querySelector('.drag-chip, .before, .end, .dragging')));
  await drop(await at(doc(1), 0.8));
  await drag(doc(4), await at(doc(4), 0.5));
  check('bỏ kéo và thả lại chỗ cũ thì không ghi gì', (await app.calls('documents_move')).length === calls);

  // Hai dòng đã chọn đi cùng nhau, theo thứ tự Mục lục.
  await js(() => [1, 4].forEach((id) => document.querySelector(`[data-arr-document="${id}"] [type="checkbox"]`).click()));
  from = await hold(doc(1));
  await moveTo(from, await at(doc(2), 0.2));
  check('kéo nhiều: hiện số Tài liệu', (await js(() => document.querySelector('.drag-chip').textContent)) === '2 Tài liệu');
  await drop(await at(doc(2), 0.2));
  check('kéo một dòng đã chọn thì đưa cả nhóm, đúng thứ tự', (await order())[1] === '6: 4 1 2', await order());
  await shot('da-chon');

  // Kéo tới sát mép dưới thì tự cuộn.
  from = await hold(doc(4));
  await moveTo(from, { x: from.x, y: 794 });
  await until('tự cuộn', () => { const b = document.querySelector('.center .scroll'); return b.scrollTop > 0 && b.scrollTop + b.clientHeight >= b.scrollHeight - 2; });
  check('kéo tới mép dưới thì tự cuộn tới cuối', true);
  await key('Escape', 27);
  await drop({ x: from.x, y: 700 });
  await js(() => void (document.querySelector('.center .scroll').scrollTop = 0));
  await js(() => [...document.querySelectorAll('.arr-chosen button')].find((b) => b.textContent === 'Bỏ chọn').click());

  await drag('[data-arr-section="6"]', await at('[data-arr-section="5"] .arr-head-row'));
  check('kéo Mục', (await order()).map((s) => s[0]).join('') === '657', await order());

  // Bàn phím: bấm Lên nhiều lần liền mà không mất chỗ.
  await js(() => document.querySelector('[data-arr-document="102"] [title="Lên"]').focus());
  await key('Enter', 13);
  await send('Input.dispatchKeyEvent', { type: 'char', text: '\r' });
  await sleep(150);
  check('bấm Lên xong bàn phím vẫn ở nút đó', await js(() => document.activeElement === document.querySelector('[data-arr-document="102"] [title="Lên"]')), await js(() => document.activeElement?.outerHTML.slice(0, 80)));

  // Đang gõ tên mà bấm ngay nút khác thì tên vẫn được lưu và nút vẫn chạy.
  await click(await at(`${doc(100)} input.inline`));
  await js(() => document.activeElement.select());
  await send('Input.insertText', { text: 'Tên vừa gõ' });
  await click(await at(`${doc(101)} [title="Lên"]`));
  await sleep(300);
  const after = await js(() => [...document.querySelectorAll('[data-arr-section="7"] input.inline:not(.h)')].slice(0, 4).map((i) => i.value));
  check('gõ tên rồi bấm nút khác: cả hai đều được làm', after.includes('Tên vừa gõ') && (await app.calls('document_rename')).length === 1, after);

  for (const width of [900, 480]) {
    await size(width);
    await js(() => { if (!document.querySelector('.arr-chosen')) document.querySelector('[data-arr-document] [type="checkbox"]').click(); });
    await sleep(200);
    const wide = await js(() => ['.center .scroll', '.arr-list', '.arr-head-row', '.arr-docs > li', '.arr-chosen'].flatMap((s) => [...document.querySelectorAll(s)].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${s} ${e.scrollWidth}/${e.clientWidth}`)));
    check(`rộng ${width} px không tràn ngang`, wide.length === 0, wide);
    await shot(`rong-${width}`);
  }
  await size(1280);
  await js(() => [...document.querySelectorAll('.arr-chosen button')].find((b) => b.textContent.startsWith('Chuyển tới')).click());
  await until('hộp Chuyển tới', () => !!document.querySelector('.dlg select'));
  await shot('chuyen-toi');
  await key('Escape', 27);

  const blocked = await js(() => window.__blocked);
  check('không có lỗi, không gọi ra ngoài, CSP không chặn gì', !problems.length && !outside.length && !blocked.length, { problems, outside, blocked });
} catch (e) {
  await shot('loi');
  check(e.message, false);
}
await app.finish();
