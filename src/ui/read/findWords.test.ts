import { afterEach, describe, expect, it } from 'vitest';
import { findRanges, parseQuery } from './findWords';

afterEach(() => document.body.replaceChildren());

const find = (html: string, q: string, target?: string) => {
  document.body.innerHTML = html;
  const { ranges, focus } = findRanges(document.body, parseQuery(q), 'p,li', target ? document.querySelector(target) : null);
  return { found: ranges.map(String), focus: focus && String(focus) };
};

describe('Tô từ khóa vừa tìm', () => {
  it('không phân biệt dấu và hoa thường, khối phải có đủ mọi từ', () => {
    const html = '<p>Cấu hình máy.</p><p>Cầu bắc qua sông.</p><p>hình <b>CẦU</b> vồng</p>';
    expect(find(html, 'cau hinh').found).toEqual(['Cấu', 'hình', 'CẦU', 'hình']);
    expect(find('<p>Đường dẫn</p>'.normalize('NFD'), 'duong dan').found.map((s) => s.normalize('NFC'))).toEqual(['Đường', 'dẫn']);
  });

  it('khối vừa tìm ra thì có từ nào tô từ đó, và ưu tiên chỗ các từ đứng liền nhau', () => {
    const html = '<p id="a">cầu nào có hình. Rồi cấu <i>hình</i> máy</p><p>cấu khác</p>';
    expect(find(html, 'cau hinh', '#a')).toEqual({ found: ['cầu', 'cấu', 'hình', 'hình'], focus: 'cấu hình' });
    expect(find('<p id="a">chỉ có hình</p>', 'cau hinh', '#a')).toEqual({ found: ['hình'], focus: 'hình' });
    expect(find('<p id="a">không có gì</p>', 'cau hinh', '#a')).toEqual({ found: [], focus: null });
  });

  it('cụm trong ngoặc kép phải liền nhau; từ cuối gõ dở vẫn khớp; dấu câu không tính', () => {
    const html = '<p>bản khuôn, khuôn bản</p>';
    expect(find(html, '"ban khuon"').found).toEqual(['bản khuôn']);
    expect(find(html, 'khu').found).toEqual(['khuôn', 'khuôn']);
    expect(find(html, '"khu"').found).toEqual([]);
    expect(find('<p>192.168.1.10</p>', '192.168.1').found).toEqual(['192.168.1']);
    expect(find(html, '--').found).toEqual([]);
  });
});
