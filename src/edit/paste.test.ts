import { describe, expect, it } from 'vitest';
import { cleanPaste } from './paste';

const li = (level: number, marker: string, text: string) =>
  `<p class="MsoListParagraph" style="mso-list:l0 level${level} lfo1"><span style="mso-list:Ignore">${marker}<span>&nbsp;</span></span>${text}</p>`;

describe('Dán từ Word hay web', () => {
  it('danh sách của Word thành danh sách thật, có cấp', () => {
    const html = li(1, '·', 'a') + li(2, 'o', 'a1') + li(1, '·', 'b') + '<p>xen</p>' + li(1, '1.', 'một') + li(1, '2.', 'hai');
    expect(cleanPaste(html)).toBe('<ul><li>a<ul><li>a1</li></ul></li><li>b</li></ul><p>xen</p><ol><li>một</li><li>hai</li></ol>');
  });

  it('bảng: dòng đầu là tiêu đề, ô nhiều đoạn thành một đoạn, bỏ gộp ô', () => {
    const html = '<table><tr><td colspan="2"><p>A</p></td><td>B</td></tr><tr><td><p>x</p><p>y</p></td><td><ul><li>1</li><li>2</li></ul></td></tr></table>';
    expect(cleanPaste(html).replace(/<\/?tbody>/g, '')).toBe('<table><tr><th>A</th><th>B</th></tr><tr><td>x<br>y</td><td>1<br>2</td></tr></table>');
  });

  it('bỏ script, style, ảnh; thẻ b của Google Docs không làm đậm cả bài', () => {
    const html = '<style>p{}</style><b style="font-weight:normal;"><p>a <b>đậm</b></p></b><script>x()</script><img src="http://x.vn/a.png">';
    expect(cleanPaste(html)).toBe('<p>a <b>đậm</b></p>');
  });
});
