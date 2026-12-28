import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import { MarkdownText } from './markdown';
import { extensions } from './schema';
import { INDENT } from './spacing';

let editor: Editor;
const text = new MarkdownText();
/** Mở `body`, đặt con trỏ ngay sau `after`. */
function open(body: string, after: string) {
  editor = new Editor({ extensions: extensions(), content: text.parse(body)!, injectCSS: false });
  let at = -1;
  editor.state.doc.descendants((n, pos) => {
    if (n.isText && n.text!.includes(after)) at = pos + n.text!.indexOf(after) + after.length;
  });
  editor.commands.setTextSelection(at);
}
/** Trả về `true` khi khung soạn nhận phím, tức là con trỏ không nhảy ra ngoài. */
const press = (key: string, shiftKey = false) => {
  const e = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
  editor.view.dom.dispatchEvent(e);
  return e.defaultPrevented;
};
const type = (s: string) => {
  for (const c of s) {
    const { from, to } = editor.state.selection;
    if (!editor.view.someProp('handleTextInput', (f) => f(editor.view, from, to, c, () => editor.state.tr))) editor.view.dispatch(editor.state.tr.insertText(c));
  }
};
const saved = () => text.write(editor.getJSON());

describe('Tab và dấu cách khi viết', () => {
  afterEach(() => editor.destroy());

  it('Tab lùi đầu dòng, Shift + Tab và Backspace bỏ đi; lưu rồi mở lại vẫn còn', () => {
    open('một\n\nhai\n', '');
    editor.commands.setTextSelection(1);
    expect(press('Tab')).toBe(true);
    expect(saved()).toBe(`${INDENT}một\n\nhai\n`);
    expect(text.write(text.parse(saved())!)).toBe(saved());
    expect(press('Tab', true)).toBe(true);
    expect(saved()).toBe('một\n\nhai\n');
    press('Tab');
    press('Backspace');
    expect(saved()).toBe('một\n\nhai\n');
  });

  it('chọn nhiều đoạn thì Tab lùi cả các đoạn đó', () => {
    open('một\n\nhai\n\nba\n', 'một');
    editor.commands.setTextSelection({ from: 2, to: 8 });
    press('Tab');
    expect(saved()).toBe(`${INDENT}một\n\n${INDENT}hai\n\nba\n`);
    press('Tab', true);
    expect(saved()).toBe('một\n\nhai\n\nba\n');
  });

  it.each([
    ['mục đầu danh sách', '- a\n- b\n', 'a', '- a\n- b\n'],
    ['mục sau thì vào trong', '- a\n- b\n', 'b', '- a\n  - b\n'],
    ['việc đầu', '- [ ] a\n', 'a', '- [ ] a\n'],
    ['tiêu đề', '## a\n', 'a', '## a\n'],
    ['khối code', '```\na\n```\n', 'a', '```\na    \n```\n'],
    ['trích dẫn', '> a\n', 'a', `> a${INDENT}\n`],
  ])('Tab ở %s: con trỏ ở lại trong bài', (_name, body, at, after) => {
    open(body, at);
    expect(press('Tab')).toBe(true);
    if (_name !== 'trích dẫn') expect(saved()).toBe(after);
  });

  it('dấu cách ở đầu dòng và nhiều dấu cách liền nhau không mất khi lưu', () => {
    open('một\n', 'một');
    type(' a   b');
    editor.commands.splitBlock();
    type('  c');
    expect(saved()).toBe('một a \u00a0\u00a0b\n\n\u00a0\u00a0c\n');
    expect(text.write(text.parse(saved())!)).toBe(saved());
  });

  it.each([
    ['đoạn văn', 'MAN:WAN:\n', 'MAN:', 'MAN:\n\nWAN:\n'],
    ['danh sách', '- ab\n', 'a', '- a\n- b\n'],
    ['khối code', '```\nab\n```\n', 'a', '```\na\nb\n```\n'],
  ])('Shift + Enter ở %s làm như Enter', (_name, body, at, after) => {
    for (const shift of [true, false]) {
      open(body, at);
      expect(press('Enter', shift)).toBe(true);
      expect(saved()).toBe(after);
      if (shift) editor.destroy();
    }
  });

  it('Shift + Enter trong ô bảng thì xuống dòng trong ô', () => {
    open('| A |\n| --- |\n| xy |\n', 'x');
    expect(press('Enter', true)).toBe(true);
    expect(saved()).toMatch(/x<br\s*\/?>y/);
    expect(text.write(text.parse(saved())!)).toBe(saved());
  });

  it('ngắt dòng có sẵn trong file thì vẫn còn', () => {
    open('MAN:  \nWAN:\n', 'WAN:');
    type('x');
    expect(saved()).toBe('MAN:  \nWAN:x\n');
  });

  it('dòng trống để giữa hai đoạn thì lúc đọc cũng thấy; thừa dòng trống trong file thì không', () => {
    open('một\n', 'một');
    for (let i = 0; i < 3; i++) editor.commands.splitBlock();
    type('hai');
    expect(saved()).toBe('một\n\n&nbsp;\n\n&nbsp;\n\nhai\n');
    expect(text.parse(saved())!.content).toHaveLength(4);
    expect(text.parse('một\n\n\n\n\nhai\n')!.content).toHaveLength(2);
  });
});
