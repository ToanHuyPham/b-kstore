# 04. Thử: Markdown đi và về qua Tiptap 3

Status: DONE (2026-12-25)
Spec: `docs/ban-nhap/index.html`. Spec, mục "Cần thử sớm: Markdown đi và về"; US-38

## Việc cần làm

Mở file `.md` bằng Tiptap 3 và `@tiptap/markdown` (đang beta), không sửa gì, lưu lại rồi so với bản đầu. Không được mất nội dung nào.

- Bộ file mẫu phủ: tiêu đề, danh sách lồng, danh sách số, ô đánh dấu việc, bảng, khối code có tên ngôn ngữ, code trong dòng, link, ảnh, trích dẫn, đường kẻ, thẻ HTML, front matter, chữ tiếng Việt.
- Ghi lại chỗ nào khác byte nhưng giữ nghĩa, ví dụ `*` thành `-`, và chỗ nào mất nội dung.
- Thử thêm file `.md` thật của người dùng nếu có.

## Xong khi

- Có bảng kết quả cho từng loại cú pháp: giữ nguyên, đổi cách viết, hay mất.
- Có đề xuất: dùng `@tiptap/markdown`, hay viết bộ chuyển riêng, hay chặn chỗ nào lại.
- Code thử nằm ngoài repo hoặc bị xóa sau khi xong, chỉ giữ kết quả trong ticket.

## Kết quả

Thử ngày 25/12/2026 với `@tiptap/core`, `@tiptap/starter-kit`, `@tiptap/markdown`, `@tiptap/extension-table`, `@tiptap/extension-list`, `@tiptap/extension-image` bản 3.35.3, chạy trong Node với happy-dom. Bộ mẫu 10 file, tự viết, chưa có file thật của người dùng.

| Cú pháp | Tiptap gốc | Thêm phần giữ nguyên |
| --- | --- | --- |
| Tiêu đề, đậm, nghiêng, gạch ngang, code trong dòng, xuống dòng cứng | Giữ nguyên | Giữ nguyên |
| Danh sách lồng 3 cấp, danh sách số, ô đánh dấu việc | Giữ nguyên | Giữ nguyên |
| Khối code có và không có tên ngôn ngữ, khối ASCII | Giữ nguyên | Giữ nguyên |
| Trích dẫn nhiều đoạn, đường kẻ | Giữ nguyên | Giữ nguyên |
| Bảng | Đổi cách viết: căn thẳng cột bằng dấu cách | Như cũ |
| `<https://…>` | Đổi thành `[https://…](https://…)` | Như cũ |
| Link tham chiếu `[a][ng]` | Đổi thành link thường, mất dòng `[ng]: …` | Như cũ |
| `*` đầu dòng, `1)` | Đổi thành `-`, `1.` | Như cũ |
| `\#` giữa câu | Bỏ dấu `\`, vẫn không thành tiêu đề | Như cũ |
| Dòng trống cuối file | Mất | Như cũ |
| Khối HTML: `<details>`, `<figure class="side">` | **Mất**: `details` thành chữ thường, `figure` thành ảnh thường, mất `class` | Giữ nguyên |
| HTML trong dòng: `<kbd>`, `<span style>` | **Mất** thẻ, chỉ còn chữ | Giữ nguyên |
| Front matter `---` ở đầu file | **Sai nghĩa**: thành tiêu đề `## title: …` | Giữ nguyên, chỉ mất một dòng trống |
| Chú thích cuối trang `[^1]` | **Mất**: thành chữ `\[^1\]` | Giữ nguyên |

### Đề xuất

- Dùng `@tiptap/markdown`, không viết bộ chuyển riêng. Thêm ba phần giữ nguyên như code dưới: khối HTML và định nghĩa chú thích thành khối chỉ đọc, HTML trong dòng và `[^1]` thành mẩu chỉ đọc trong dòng, front matter tách ra trước và ghép lại lúc lưu. Khớp với US-38: phần không hỗ trợ nằm trong một khối riêng, không mất.
- "Không đổi gì thì không tạo bản mới" (US-38) phải dựa vào việc người dùng có sửa hay không, không so chữ lưu ra với File gốc, vì mở rồi lưu là đổi cách viết.
- Sửa một chữ thì cả file được viết lại theo kiểu của Tiptap, ví dụ bảng được căn cột. Nghĩa không đổi, nhưng so file bằng git sẽ thấy nhiều dòng khác. Chấp nhận ở bản đầu. Muốn giữ nguyên đoạn không sửa thì cần ghép từng đoạn, để sau.
- Gói `@tiptap/markdown` còn beta: ghim đúng phiên bản, chạy bộ mẫu này mỗi khi nâng.
- Còn thiếu: chạy với file `.md` thật của người dùng.

### Code giữ nguyên

```js
// Ba cách giữ nguyên phần khung soạn không hiểu, để mở rồi lưu không mất gì.
import { Node } from '@tiptap/core';

// Khối HTML và định nghĩa chú thích [^1]: ... → một khối chỉ đọc, ghi ra đúng chữ cũ
export const RawBlock = Node.create({
  name: 'rawBlock', group: 'block', atom: true, selectable: true,
  addAttributes: () => ({ raw: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-raw-block]' }],
  renderHTML: ({ node }) => ['div', { 'data-raw-block': '', class: 'raw' }, node.attrs.raw],
  markdownTokenName: 'html',
  parseMarkdown: (t) => t.block ? { type: 'rawBlock', attrs: { raw: t.raw.replace(/\n+$/, '') } } : null,
  renderMarkdown: (n) => n.attrs.raw,
});
export const FootnoteDef = Node.create({
  name: 'footnoteDef', group: 'block', atom: true,
  addAttributes: () => ({ raw: { default: '' } }),
  renderHTML: ({ node }) => ['div', { class: 'raw' }, node.attrs.raw],
  markdownTokenizer: { name: 'footnoteDef', level: 'block', start: s => s.search(/^\[\^[^\]]+\]:/m),
    tokenize(src) { const m = /^\[\^[^\]]+\]:[^\n]*(?:\n(?: {4}|\t)[^\n]*)*/.exec(src); if (m) return { type: 'footnoteDef', raw: m[0] + (src[m[0].length] === '\n' ? '\n' : '') , text: m[0] }; } },
  parseMarkdown: (t) => ({ type: 'footnoteDef', attrs: { raw: t.text } }),
  renderMarkdown: (n) => n.attrs.raw,
});
// HTML trong dòng (<kbd>, <span>, <br>) và chú thích [^1] → một mẩu chỉ đọc trong dòng
const INL = /^(?:<([a-zA-Z][\w-]*)\b[^>]*>[\s\S]*?<\/\1\s*>|<[a-zA-Z][\w-]*(?=[\s/>])[^>]*>|\[\^[^\]\s]+\](?!:))/;
export const RawInline = Node.create({
  name: 'rawInline', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({ raw: { default: '' } }),
  renderHTML: ({ node }) => ['span', { class: 'raw' }, node.attrs.raw],
  markdownTokenizer: { name: 'rawInline', level: 'inline', start: s => { const i = s.search(/<[a-zA-Z]|\[\^/); return i < 0 ? undefined : i; },
    tokenize(src) { const m = INL.exec(src); if (m) return { type: 'rawInline', raw: m[0], text: m[0] }; } },
  parseMarkdown: (t) => ({ type: 'rawInline', attrs: { raw: t.text } }),
  renderMarkdown: (n) => n.attrs.raw,
});
// Front matter: tách ra trước khi đưa vào khung soạn, ghép lại lúc lưu
export const tachFM = s => { const m = /^---\n[\s\S]*?\n---\n/.exec(s); return m ? [m[0], s.slice(m[0].length)] : ['', s]; };
```

## Comments
