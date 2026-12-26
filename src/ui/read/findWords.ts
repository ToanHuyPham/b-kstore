/**
 * Tô từ khóa vừa tìm trong nội dung đang đọc (US-24). Tô bằng CSS Custom Highlight, không đụng tới cây DOM, nên chạy
 * được cả trong Khung đọc, lớp chữ của PDF và bảng tính. Cách tách từ và bỏ dấu giống `services/search.rs`.
 */
import { fold } from '../text';

/** Các từ đã gõ. Mỗi phần tử là một từ, hoặc một cụm phải đứng liền nhau. */
export type FindQuery = { terms: string[][]; /** Từ cuối có thể còn gõ dở. */ open: boolean };

/** Tìm gì, và chỗ cần tới lúc mở ra. `seek` là còn phải cuộn tới từ khóa ở chỗ đó. */
export type Finding = { query: FindQuery; seek: boolean; /** Dòng trong sheet, đếm từ 0. */ row?: number; sheet?: number };

const WORD = /[\p{L}\p{N}\p{M}]+/gu;
/** Nhiều hơn thì thôi không tô thêm. */
const MAX_RANGES = 5000;

export function parseQuery(q: string): FindQuery {
  const terms: string[][] = [];
  const parts = q.split(/["“”„]/);
  let open = true;
  const add = (s: string) => {
    const words = (s.match(WORD) ?? []).map(fold);
    if (words.length) terms.push(words);
  };
  parts.forEach((part, i) => {
    if (!part.trim()) return;
    if (i % 2 === 1) add(part);
    else part.split(/\s+/).forEach(add);
    open = !(i % 2 === 1 && i < parts.length - 1);
  });
  return { terms, open };
}

type Token = { node: Text; start: number; end: number; word: string };

/**
 * Các chỗ khớp trong `root`. Như lúc tìm, một khối phải có đủ mọi từ mới tính; riêng khối `target` thì có từ nào tô từ
 * đó. `focus` là chỗ nên cuộn tới trong `target`: chỗ các từ đứng liền nhau, không có thì chỗ khớp đầu tiên.
 */
export function findRanges(root: Element, query: FindQuery, blocks: string | null, target: Element | null) {
  const groups = new Map<Element, Token[]>();
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const block = (blocks && node.parentElement?.closest(blocks)) || root;
    for (const m of node.data.matchAll(WORD)) {
      let list = groups.get(block);
      if (!list) groups.set(block, (list = []));
      list.push({ node, start: m.index, end: m.index + m[0].length, word: fold(m[0]) });
    }
  }
  const all = query.terms.flat();
  const ranges: Range[] = [];
  let focus: Range | null = null;
  let together = false;
  for (const [block, tokens] of groups) {
    const same = (i: number, word: string, last: boolean) =>
      last && query.open ? tokens[i].word.startsWith(word) : tokens[i].word === word;
    /** Các từ `words` đứng liền nhau từ chỗ `i`. `ends` là cụm này nằm cuối câu đã gõ. */
    const run = (i: number, words: string[], ends: boolean) =>
      i + words.length <= tokens.length && words.every((w, j) => same(i + j, w, ends && j === words.length - 1));
    const range = (i: number, n: number) => {
      const r = root.ownerDocument.createRange();
      r.setStart(tokens[i].node, tokens[i].start);
      r.setEnd(tokens[i + n - 1].node, tokens[i + n - 1].end);
      return r;
    };
    const hits = query.terms.map((words, t) => {
      const ends = t === query.terms.length - 1;
      return tokens.flatMap((_, i) => (run(i, words, ends) ? [i] : []));
    });
    const here = target?.contains(block) ?? false;
    if (!here && hits.some((h) => h.length === 0)) continue;
    hits.forEach((list, t) => {
      for (const i of list) if (ranges.length < MAX_RANGES) ranges.push(range(i, query.terms[t].length));
    });
    if (!here || together) continue;
    const at = tokens.findIndex((_, i) => run(i, all, true));
    if (at >= 0) {
      together = true;
      focus = range(at, all.length);
    } else if (!focus) {
      const first = Math.min(...hits.flatMap((list) => list.slice(0, 1)));
      if (Number.isFinite(first)) focus = range(first, 1);
    }
  }
  return { ranges, focus };
}

/** Các chỗ đang tô trong một cửa sổ. Màu nằm ở `::highlight(find)`. */
export class FindMarks {
  private readonly win: Window & typeof globalThis;
  private readonly marks: Highlight | null = null;

  constructor(win: Window) {
    this.win = win as Window & typeof globalThis;
    // happy-dom không có.
    if (!this.win.CSS?.highlights) return;
    this.marks = new this.win.Highlight();
    // Nằm trên Đoạn tô.
    this.marks.priority = 1;
    this.win.CSS.highlights.set('find', this.marks);
  }

  add(ranges: Range[]) {
    for (const r of ranges) this.marks?.add(r);
  }

  remove(ranges: Range[]) {
    for (const r of ranges) this.marks?.delete(r);
  }

  clear() {
    this.marks?.clear();
  }

  close() {
    if (this.marks && this.win.CSS.highlights.get('find') === this.marks) this.win.CSS.highlights.delete('find');
  }
}
