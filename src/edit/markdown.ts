/** Đổi chữ Markdown sang nội dung khung soạn và ngược lại, không cần dựng khung soạn. */
import { getSchema, type JSONContent } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { extensions } from './schema';

/** Front matter (`---` ở đầu file) đứng riêng: khung soạn không hiện, lúc lưu ghép lại đúng chữ cũ. */
export function splitFrontMatter(text: string): [front: string, body: string] {
  const m = /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)\n*/.exec(text);
  return m ? [m[0], text.slice(m[0].length)] : ['', text];
}

export class MarkdownText {
  private readonly manager = new MarkdownManager({ extensions: extensions() });
  private readonly schema = getSchema(extensions());

  /**
   * Nội dung khung soạn của `body`. `null` khi khung soạn không giữ được đủ: nội dung sai cấu trúc,
   * hoặc viết ra rồi đọc lại thì khác. Lúc đó sửa thẳng chữ Markdown.
   */
  parse(body: string): JSONContent | null {
    try {
      const doc = this.read(body);
      const again = this.read(this.write(doc));
      return JSON.stringify(doc) === JSON.stringify(again) ? doc : null;
    } catch (e) {
      console.error('Khung soạn không mở được bài này', e);
      return null;
    }
  }

  /** Chữ Markdown của nội dung khung soạn. File chữ kết thúc bằng một dấu xuống dòng. */
  write(doc: JSONContent): string {
    const content = [...(doc.content ?? [])];
    // Đoạn trống cuối bài chỉ là chỗ đặt con trỏ.
    while (content.length && isEmptyParagraph(content[content.length - 1])) content.pop();
    const kept = content.map((n) => (isEmptyParagraph(n) ? BLANK : n));
    // Không bỏ khoảng trắng đầu bài: đó có thể là chỗ lùi đầu dòng.
    const text = this.manager.serialize({ type: 'doc', content: kept }).replace(/^[ \t\n]+|\s+$/g, '');
    return text && `${text}\n`;
  }

  /** Số thứ tự của khối ngoài cùng chứa ký tự `offset` (đếm theo code point) của `body`. */
  blockAt(body: string, offset: number): number {
    const at = [...body].slice(0, offset).join('').length;
    let start = 0;
    for (const token of this.manager.instance.lexer(body)) {
      const end = start + token.raw.length;
      if (at < end) break;
      start = end;
    }
    return start === 0 ? 0 : Math.max(0, this.count(body) - this.count(body.slice(start)));
  }

  /** Ngược lại của `blockAt`: khối ngoài cùng thứ `index` bắt đầu ở ký tự nào (đếm theo code point) của `body`. */
  startOf(body: string, index: number): number {
    if (index <= 0) return 0;
    const starts = [0];
    for (const token of this.manager.instance.lexer(body)) starts.push(starts[starts.length - 1] + token.raw.length);
    const total = this.count(body);
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (total - this.count(body.slice(starts[mid])) < index) lo = mid + 1;
      else hi = mid;
    }
    // Dòng trống đứng trước khối là một token riêng.
    const at = starts[lo] + /^\n*/.exec(body.slice(starts[lo]))![0].length;
    return [...body.slice(0, at)].length;
  }

  /** Số khối ngoài cùng. Luôn đếm phần cuối bài: cắt ngay sau dòng trống thì Tiptap tưởng còn một đoạn trống nữa. */
  private count(text: string): number {
    return this.blocks(text).length;
  }

  /** Các khối ngoài cùng của `text`. Thừa dòng trống giữa hai đoạn thì bỏ, vì lúc đọc cũng không thấy. */
  private blocks(text: string): JSONContent[] {
    return (this.manager.parse(text).content ?? []).filter((n) => !isEmptyParagraph(n) || n.attrs?.blank);
  }

  /** Vị trí ký tự (đếm theo code point) của khối ngoài cùng thứ `index` trong chữ `write` viết ra. */
  offsetOf(doc: JSONContent, index: number): number {
    if (index <= 0) return 0;
    const before = this.write({ type: 'doc', content: (doc.content ?? []).slice(0, index) });
    // Giữa hai khối có một dòng trống.
    return before ? [...before].length + 1 : 0;
  }

  /** Qua schema, để thuộc tính mặc định có đủ và hai nội dung so với nhau được. */
  private read(body: string): JSONContent {
    const content = this.blocks(body);
    const node = this.schema.nodeFromJSON({ type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] });
    node.check();
    return node.toJSON() as JSONContent;
  }
}

/** Dòng trống ghi ra Markdown. */
const BLANK: JSONContent = { type: 'paragraph', content: [{ type: 'rawInline', attrs: { raw: '&nbsp;' } }] };

function isEmptyParagraph(n: JSONContent): boolean {
  return n.type === 'paragraph' && !n.content?.length;
}
