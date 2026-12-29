/**
 * Các loại nội dung khung soạn hiểu, và cách viết chúng ra Markdown (US-37, US-38).
 *
 * Phần Markdown khung soạn không hiểu thành khối hay mẩu chỉ đọc, ghi ra đúng chữ cũ, nên mở rồi lưu không mất gì.
 * Kết quả thử từng loại cú pháp nằm ở `.scratch/v1/issues/04-thu-markdown-di-ve.md`. `@tiptap/markdown` còn beta:
 * nâng phiên bản thì chạy lại `markdown.test.ts`.
 */
import { Node, type AnyExtension, type JSONContent } from '@tiptap/core';
import { Code } from '@tiptap/extension-code';
import { CodeBlock } from '@tiptap/extension-code-block';
import { Image } from '@tiptap/extension-image';
import { Link } from '@tiptap/extension-link';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { ShiftEnter, Spacing } from './spacing';

/**
 * marked hỏi từng loại khối ở mỗi đoạn, kèm chữ từ đó tới hết bài. Cách đọc bảng và danh sách việc của Tiptap cắt hết chỗ chữ
 * đó thành dòng rồi mới xem dòng đầu, nên bài dài gấp đôi thì mở để sửa lâu gấp bốn: 3.000 đoạn mất gần 10 giây.
 * Mấy hàm dưới đây chỉ đưa cho Tiptap phần nó thật sự xem, kết quả không đổi.
 */
const firstLines = (src: string, count: number): string => {
  let end = -1;
  for (let i = 0; i < count; i++) {
    end = src.indexOf('\n', end + 1);
    if (end < 0) return src;
  }
  return src.slice(0, end);
};
const TaskLists = TaskList.extend({
  markdownTokenizer: {
    ...TaskList.config.markdownTokenizer!,
    tokenize: (src, tokens, lexer) => (/^\s*[-+*]\s+\[[ xX]\]\s/.test(src) ? TaskList.config.markdownTokenizer!.tokenize(src, tokens, lexer) : undefined),
  },
});
const tableStart = Table.config.markdownTokenizer!.start as (src: string) => number;

const KEPT = 'Khung soạn giữ nguyên phần này';
const raw = () => ({ raw: { default: '' } });

/** Khối chỉ đọc giữ nguyên chữ `raw`. `token` là loại token của marked mà nó nhận. */
const rawBlock = (name: string, token: string) =>
  Node.create({
    name,
    group: 'block',
    atom: true,
    addAttributes: raw,
    renderHTML: ({ node }) => ['div', { class: 'raw', title: KEPT }, node.attrs.raw as string],
    markdownTokenName: token,
    parseMarkdown: (t) => (t.block === false ? [] : { type: name, attrs: { raw: (t.raw ?? '').replace(/\n+$/, '') } }),
    renderMarkdown: (n) => (n.attrs?.raw as string) ?? '',
  });

/** Khối HTML, ví dụ `<details>`. */
const HtmlBlock = rawBlock('htmlBlock', 'html');
/** Địa chỉ của link tham chiếu: `[ng]: https://…`. Cũng là cách nhiều người viết chú thích ẩn. */
const LinkDef = rawBlock('linkDef', 'def');

/** Định nghĩa chú thích cuối trang: `[^1]: …`, kèm các dòng thụt vào của nó. */
const FootnoteDef = rawBlock('footnoteDef', 'footnoteDef').extend({
  markdownTokenizer: {
    name: 'footnoteDef',
    level: 'block',
    // marked bỏ ký tự đầu trước khi hỏi, nên chỗ bắt đầu luôn đứng sau một dấu xuống dòng.
    // Chỉ cần biết nó có cắt ngang đoạn đang đọc không, nên tìm tới dòng trống đầu tiên là đủ.
    start: (src: string) => (/^[\s\S]*?\n *\n/.exec(src)?.[0] ?? src).search(/\n\[\^[^\]]+\]:/) + 1 || -1,
    tokenize(src: string) {
      const m = /^\[\^[^\]]+\]:[^\n]*(?:\n(?: {4}|\t)[^\n]*)*\n?/.exec(src);
      return m ? { type: 'footnoteDef', raw: m[0] } : undefined;
    },
  },
});

const INLINE = [
  // Cặp thẻ, chú thích HTML, thẻ lẻ.
  /^<([a-zA-Z][\w-]*)\b[^>]*>[\s\S]*?<\/\1\s*>/,
  /^<!--[\s\S]*?-->/,
  /^<\/?[a-zA-Z][\w-]*(?=[\s/>])[^>]*>/,
  // Chỗ gọi chú thích cuối trang.
  /^\[\^[^\]\s]+\](?!:)/,
  // Ảnh có link: `[![ảnh](a.png)](https://…)`.
  /^\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/,
  // Công thức: Tiptap sẽ thêm `\` vào giữa.
  /^\$\$[\s\S]+?\$\$/,
  /^\$(?!\s)[^$\n]*[\\_^][^$\n]*(?<!\s)\$(?!\d)/,
  // `&copy;`: Tiptap chỉ hiểu `&amp;`, `&lt;`, `&gt;`, `&quot;`.
  /^&(?!(?:amp|lt|gt|quot);)(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#[xX][0-9a-fA-F]+);/,
];

/** Mẩu giữ nguyên trong dòng: `<kbd>`, `[^1]`, `$x_1$`… */
const RawInline = Node.create({
  name: 'rawInline',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: raw,
  renderHTML: ({ node }) => ['span', { class: 'raw', title: KEPT }, node.attrs.raw as string],
  markdownTokenizer: {
    name: 'rawInline',
    level: 'inline',
    start: (src: string) => src.search(/<[a-zA-Z/!]|\[\^|\[!\[|\$|&[a-zA-Z#]/),
    tokenize(src: string, tokens) {
      // `&nbsp;` đứng một mình là đoạn trống của Tiptap.
      if (/^&nbsp;$/.test(src) && !tokens.length) return undefined;
      // Xuống dòng trong ô bảng: Tiptap tự hiểu.
      if (/^<br\s*\/?>/i.test(src)) return undefined;
      for (const re of INLINE) {
        const m = re.exec(src);
        if (m) return { type: 'rawInline', raw: m[0] };
      }
      return undefined;
    },
  },
  parseMarkdown: (t) => ({ type: 'rawInline', attrs: { raw: t.raw ?? '' } }),
  renderMarkdown: (n) => (n.attrs?.raw as string) ?? '',
});

/** Đầu dòng trông giống danh sách, tiêu đề hay đường kẻ thì thêm `\`, vì người dùng gõ nó như chữ thường. */
function escapeLineStart(line: string): string {
  return line
    .replace(/^[ \t]+/, '')
    .replace(/^([-+])(?=\s|$)/, '\\$1')
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2')
    .replace(/^(#{1,6})(?=\s|$)/, '\\$1')
    .replace(/^(?=(?:-{2,}|=+)\s*$)/, '\\');
}

const Para = Paragraph.extend({
  // Ảnh nằm trong dòng, nên đoạn văn chỉ có một ảnh vẫn là đoạn văn. Bản gốc của Tiptap bỏ đoạn văn quanh ảnh.
  parseMarkdown(token, helpers) {
    const tokens = token.tokens ?? [];
    if (tokens.length === 1 && tokens[0].type === 'image') {
      return helpers.createNode('paragraph', undefined, helpers.parseInline(tokens));
    }
    const made = this.parent?.(token, helpers) ?? [];
    // `&nbsp;` đứng một mình là dòng trống người dùng cố ý để, khác với chỗ thừa dòng trống trong file.
    return !Array.isArray(made) && 'type' in made && !made.content?.length ? { ...made, attrs: { blank: true } } : made;
  },
  renderMarkdown(node, h, ctx) {
    const text = this.parent?.(node, h, ctx) ?? '';
    return text.split('\n').map(escapeLineStart).join('\n');
  },
});

const LinkMark = Link.extend({
  // Địa chỉ có dấu cách hay ngoặc thì phải nằm trong `<…>`.
  renderMarkdown: (node, h) => {
    const title = node.attrs?.title ? ` "${String(node.attrs.title).replace(/["\\]/g, '\\$&')}"` : '';
    return `[${h.renderChildren(node)}](${address((node.attrs?.href as string | null) ?? '')}${title})`;
  },
});

/** Khối code có chứa ``` thì hàng rào phải dài hơn. */
const Fenced = CodeBlock.extend({
  renderMarkdown: (node, h) => {
    const code = node.content ? h.renderChildren(node.content) : '';
    const longest = Math.max(2, ...[...code.matchAll(/^ *(`{3,})/gm)].map((m) => m[1].length));
    const fence = '`'.repeat(longest + 1);
    return `${fence}${(node.attrs?.language as string | null) ?? ''}\n${code}\n${fence}`;
  },
});

function address(url: string): string {
  return /[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, encodeURIComponent)}>` : url;
}

function imageMarkdown(n: JSONContent): string {
  const { src, alt, title } = (n.attrs ?? {}) as Record<string, string | null>;
  const quoted = title ? ` "${title.replace(/["\\]/g, '\\$&')}"` : '';
  return `![${(alt ?? '').replace(/[[\]\\]/g, '\\$&')}](${address(src ?? '')}${quoted})`;
}

/** Ô bảng chỉ có một đoạn chữ, vì bảng của Markdown không chứa được danh sách hay khối code. */
const cell = { content: 'paragraph' };

/** `image` vẽ ảnh trong khung soạn; không có thì dùng cách của Tiptap, đủ cho việc đổi chữ. */
export function extensions(image: typeof Image = Image): AnyExtension[] {
  return [
    StarterKit.configure({
      paragraph: false,
      codeBlock: false,
      code: false,
      // Markdown không có gạch chân: Tiptap sẽ viết ra `++chữ++`, app khác không hiểu.
      underline: false,
      link: false,
    }),
    LinkMark.configure({ openOnClick: false, defaultProtocol: 'https', HTMLAttributes: { rel: null, target: null } }),
    Para,
    Fenced.configure({ enableTabIndentation: true, tabSize: 4 }),
    // Chữ vừa đậm vừa là code: Markdown viết được, bản gốc của Tiptap thì cấm.
    Code.extend({ excludes: '' }),
    image.extend({ renderMarkdown: imageMarkdown }).configure({ inline: true, allowBase64: true }),
    TaskLists,
    TaskItem.configure({ nested: true }),
    // `<col style>` của Tiptap bị CSP chặn, mà bảng của Markdown cũng không có bề rộng cột.
    Table.extend({
      markdownTokenizer: { ...Table.config.markdownTokenizer!, start: (src: string) => tableStart(firstLines(src, 2)) },
      renderHTML: () => ['table', ['tbody', 0]],
      // Tiptap thêm dòng trống quanh bảng, trong khi giữa hai khối đã có sẵn một dòng trống.
      renderMarkdown(node, h, ctx) {
        return (this.parent?.(node, h, ctx) ?? '').trim();
      },
    }).configure({ resizable: false }),
    TableRow,
    TableHeader.extend(cell),
    TableCell.extend(cell),
    HtmlBlock,
    LinkDef,
    FootnoteDef,
    RawInline,
    Spacing,
    ShiftEnter,
    Markdown,
  ];
}
