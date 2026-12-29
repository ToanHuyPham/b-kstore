import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarkdownText, splitFrontMatter } from './markdown';

const FILES = import.meta.glob<string>('./mau/*.md', { query: '?raw', import: 'default', eager: true });
const text = new MarkdownText();

/** Mở file rồi lưu ra lại. */
function roundTrip(source: string): string | null {
  const [front, body] = splitFrontMatter(source);
  const doc = text.parse(body);
  return doc && front + text.write(doc);
}

const paragraph = (...content: object[]) => ({ type: 'paragraph', content });
const chars = (s: string) => ({ type: 'text', text: s });

describe('Markdown đi và về', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(Object.entries(FILES))('%s mở được trong khung soạn, lưu hai lần thì như nhau', (_name, raw) => {
    const once = roundTrip(raw.replaceAll('\r\n', '\n'));
    expect(once).not.toBeNull();
    expect(roundTrip(once!)).toBe(once);
  });

  it.each(['01-tieu-de-chu', '02-danh-sach', '04-code', '06-trich-ke', '07-html', '08-front-matter'])('%s giữ nguyên từng chữ', (name) => {
    const raw = FILES[`./mau/${name}.md`].replaceAll('\r\n', '\n');
    expect(roundTrip(raw)).toBe(raw);
  });

  it.each([
    ['ảnh trong dòng', 'Trước ![a](b.png) sau.\n'],
    ['địa chỉ có dấu cách', '![a b](<anh so 1.png>)\n'],
    ['ảnh có link', '[![a](b.png)](http://x.vn)\n'],
    ['công thức', '$x_1 + x_2$ và $$\\frac{a}{b}$$\n'],
    ['khối code có ``` bên trong', '````md\n```\nx\n```\n````\n'],
    ['chữ đậm là code', '**`x`**\n'],
    ['ký hiệu HTML', 'a &copy; b, giá $5 và $6\n'],
    ['chú thích cuối trang', 'Chữ[^1].\n\n[^1]: Ghi chú\n'],
  ])('giữ nguyên %s', (_name, source) => expect(roundTrip(source)).toBe(source));

  it.each(['- a', '1. a', '# a', '> a', '---', '```', '[x](y)', '<b>x</b>', '&copy;', '**a**', '`a`', '===', '\\', 'C:\\Users\\a', '[^1]: x', '~~a~~'])(
    'chữ gõ %j mở lại vẫn là chữ thường',
    (typed) => {
      const doc = { type: 'doc', content: [paragraph(chars('x')), paragraph(chars(typed))] };
      expect(text.parse(text.write(doc))).toEqual(doc);
    },
  );

  it('khung soạn không giữ được đủ thì báo null, để mở dạng chữ', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(text.parse('- ```\n  x\n  ```\n')).toBeNull();
  });

  it('bài rất dài vẫn mở nhanh: mỗi đoạn không đọc lại cả phần còn lại của bài', () => {
    const body = Array.from({ length: 6000 }, (_, i) => `Đoạn ${i}. ${'chữ '.repeat(40).trim()}.`).join('\n\n');
    const start = performance.now();
    expect(text.parse(body)?.content).toHaveLength(6000);
    // Bình thường dưới 0,3 giây. Cách cũ mất trên 10 giây.
    expect(performance.now() - start).toBeLessThan(4000);
  });

  it('chú thích cuối trang dính liền đoạn văn vẫn tách ra được', () => {
    expect(text.parse('một\n[^1]: hai\n\nba\n')?.content?.map((n) => n.type)).toEqual(['paragraph', 'footnoteDef', 'paragraph']);
  });

  it('bài trống, và đoạn trống cuối bài không ghi ra', () => {
    expect(roundTrip('')).toBe('');
    expect(text.write({ type: 'doc', content: [paragraph(chars('a')), { type: 'paragraph' }] })).toBe('a\n');
  });

  it('tìm khối theo ký tự và ngược lại, đếm theo code point', () => {
    const body = '# Đầu 😀\n\nmột\n\n- a\n- b\n\ncuối\n';
    const doc = text.parse(body)!;
    const at = (s: string) => [...body.slice(0, body.indexOf(s))].length;
    expect([0, at('một'), at('- b'), at('cuối')].map((n) => text.blockAt(body, n))).toEqual([0, 1, 2, 3]);
    expect([0, 1, 2, 3].map((i) => text.offsetOf(doc, i))).toEqual([0, at('một'), at('- a'), at('cuối')]);
    expect([0, 1, 2, 3].map((i) => text.startOf(body, i))).toEqual([0, at('một'), at('- a'), at('cuối')]);
  });
});
