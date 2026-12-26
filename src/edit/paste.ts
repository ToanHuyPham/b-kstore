/**
 * Dọn HTML dán từ Word hay trang web trước khi đưa vào khung soạn (US-37). Khung soạn chỉ nhận loại nội dung nó hiểu,
 * nên màu, font và script tự mất. Ở đây chỉ sửa những chỗ nó sẽ hiểu sai: danh sách của Word là đoạn văn thường,
 * ô bảng có nhiều đoạn, Google Docs bọc cả bài trong một thẻ `<b>`.
 */
export function cleanPaste(html: string): string {
  // DOMParser không chạy script và không nạp ảnh.
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Ảnh trong HTML dán vào nằm trên mạng hay trong thư mục tạm của Word, app không nạp được. Ảnh chụp thì dán riêng.
  for (const el of doc.querySelectorAll('script, style, title, meta, link, img, svg, iframe, object, template')) el.remove();
  for (const b of doc.querySelectorAll('b, strong')) {
    if (/font-weight:\s*(?:normal|400)/i.test(b.getAttribute('style') ?? '')) b.replaceWith(...b.childNodes);
  }
  wordLists(doc);
  for (const table of doc.querySelectorAll('table')) {
    if (!table.parentElement?.closest('table')) flattenTable(table);
  }
  return doc.body.innerHTML;
}

/** Word ghi mục danh sách là `<p style="mso-list:l0 level2 lfo1">`, dấu đầu dòng là chữ trong `mso-list:Ignore`. */
function wordLists(doc: Document) {
  const items = [...doc.querySelectorAll<HTMLElement>('p, h1, h2, h3, h4, h5, h6')].filter((p) => LEVEL.test(p.getAttribute('style') ?? ''));
  /** Danh sách đang mở ở từng cấp. */
  let open: HTMLElement[] = [];
  let last: Element | null = null;
  for (const p of items) {
    const level = Number(LEVEL.exec(p.getAttribute('style') ?? '')![1]);
    let marker = '';
    for (const span of p.querySelectorAll('span')) {
      if (/mso-list:\s*Ignore/i.test(span.getAttribute('style') ?? '')) {
        marker += span.textContent ?? '';
        span.remove();
      }
    }
    const tag = /^\s*(?:\d+|[a-z]|[ivxlc]+)[.)]/i.test(marker) ? 'ol' : 'ul';
    // Có đoạn thường chen giữa thì là danh sách khác.
    if (!last || previousElement(p) !== last) open = [];
    open = open.slice(0, level);
    if (open.length === level && open[level - 1].tagName.toLowerCase() !== tag) open.pop();
    while (open.length < level) {
      const list = doc.createElement(open.length === level - 1 ? tag : 'ul');
      const parent = open[open.length - 1];
      if (parent) (parent.lastElementChild ?? parent.appendChild(doc.createElement('li'))).append(list);
      else p.before(list);
      open.push(list);
    }
    const li = doc.createElement('li');
    li.append(...p.childNodes);
    open[open.length - 1].append(li);
    p.remove();
    last = open[0];
  }
}

const LEVEL = /mso-list:\s*l\d+\s+level(\d+)/i;

function previousElement(el: Element): Element | null {
  return el.previousElementSibling;
}

/** Bảng của Markdown: mỗi ô một đoạn chữ, không gộp ô, dòng đầu là tiêu đề. */
function flattenTable(table: HTMLTableElement) {
  const doc = table.ownerDocument;
  const cells = [...table.querySelectorAll<HTMLTableCellElement>('td, th')].filter(
    (c) => c.parentElement?.closest('table') === table,
  );
  const firstRow = cells[0]?.parentElement;
  for (const cell of cells) {
    for (const el of [...cell.querySelectorAll('p, div, li, ul, ol, h1, h2, h3, h4, h5, h6, blockquote, pre, table, tbody, thead, tr, td, th')]) {
      if (hasTextBefore(el, cell)) el.before(doc.createElement('br'));
      el.replaceWith(...el.childNodes);
    }
    const next = doc.createElement(cell.parentElement === firstRow ? 'th' : 'td');
    next.append(...cell.childNodes);
    cell.replaceWith(next);
  }
}

/** Trong ô, ngay trước `el` đã có chữ mà chưa xuống dòng. */
function hasTextBefore(el: Element, cell: Element): boolean {
  const walker = el.ownerDocument.createTreeWalker(cell, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let text = false;
  for (let n = walker.nextNode(); n && n !== el; n = walker.nextNode()) {
    if (n.nodeName === 'BR') text = false;
    else if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) text = true;
  }
  return text;
}
