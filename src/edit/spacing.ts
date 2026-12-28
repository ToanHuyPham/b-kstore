/**
 * Phím Tab, dấu cách và Shift + Enter trong khung soạn. Markdown bỏ dấu cách thường ở đầu dòng và gộp nhiều dấu cách thành một, nên lùi
 * đầu dòng và khoảng trống người dùng gõ được ghi bằng các ký tự khoảng trắng mà Markdown giữ lại: lúc đọc thấy đúng như lúc viết.
 */
import { Extension, type Editor } from '@tiptap/core';
import { Plugin, TextSelection, type EditorState } from '@tiptap/pm/state';

/** Một lần Tab: hai khoảng trắng, mỗi cái rộng bằng cỡ chữ. */
export const INDENT = '\u2003\u2003';
const NBSP = '\u00a0';

/** Đầu các đoạn văn nằm trong vùng chọn, đoạn cuối đứng trước để sửa mà không lệch vị trí. */
function paragraphs({ doc, selection }: EditorState): number[] {
  const starts: number[] = [];
  doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (node.type.name === 'paragraph') starts.unshift(pos + 1);
  });
  return starts;
}

function indent({ state, view }: Editor) {
  const { tr, selection } = state;
  if (selection.empty) {
    if (selection.$from.parent.type.name === 'paragraph') tr.insertText(INDENT);
  } else for (const at of paragraphs(state)) tr.insertText(INDENT, at);
  if (tr.docChanged) view.dispatch(tr.scrollIntoView());
}

function outdent({ state, view }: Editor) {
  const { tr, doc } = state;
  for (const at of paragraphs(state)) {
    const lead = /^[\u2003\u00a0 ]{1,2}/.exec(doc.resolve(at).parent.textContent)?.[0].length;
    if (lead) tr.delete(at, at + lead);
  }
  if (tr.docChanged) view.dispatch(tr.scrollIntoView());
}

/** Backspace ngay sau một lần Tab thì xóa cả lần Tab đó. */
function removeIndent({ state, view }: Editor): boolean {
  const { $from, empty, from } = state.selection;
  if (!empty || $from.parentOffset < INDENT.length || state.doc.textBetween(from - INDENT.length, from) !== INDENT) return false;
  view.dispatch(state.tr.delete(from - INDENT.length, from).scrollIntoView());
  return true;
}

export const Spacing = Extension.create({
  name: 'spacing',
  // Danh sách, bảng, khối code nhận phím Tab trước. Còn lại thì tới đây, để con trỏ không nhảy ra khỏi bài.
  priority: 10,
  addKeyboardShortcuts() {
    const act = (action: (e: Editor) => void) => () => {
      const e = this.editor;
      // Mục đầu danh sách không lùi vào được nữa, tiêu đề thì Markdown không giữ khoảng trắng đầu dòng: đứng yên.
      if (!e.isActive('listItem') && !e.isActive('taskItem') && !e.isActive('table')) action(e);
      return true;
    };
    return { Tab: act(indent), 'Shift-Tab': act(outdent), Backspace: () => removeIndent(this.editor) };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleTextInput(view, from, to, text) {
            if (text !== ' ' || view.composing) return false;
            const $from = view.state.doc.resolve(from);
            const { parent, parentOffset, nodeBefore } = $from;
            if (parent.type.spec.code || $from.marks().some((m) => m.type.name === 'code')) return false;
            const start = parentOffset === 0 || nodeBefore?.type.name === 'hardBreak';
            if (!start && !/[\u2003\u00a0 ]$/.test(nodeBefore?.text ?? '')) return false;
            const tr = view.state.tr.insertText(NBSP, from, to);
            view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + 1)).scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
});

/**
 * Shift + Enter làm như Enter: gõ chữ hoa hay dấu `:` rồi bấm Enter khi tay chưa nhả Shift thì vẫn ra đoạn mới.
 * Trong ô bảng thì để Tiptap xuống dòng, vì ô chỉ chứa được một đoạn.
 */
export const ShiftEnter = Extension.create({
  name: 'shiftEnter',
  // Trước phần xuống dòng của Tiptap.
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      'Shift-Enter': () => {
        const { view } = this.editor;
        if (this.editor.isActive('table')) return false;
        const enter = new KeyboardEvent('keydown', { key: 'Enter' });
        return view.someProp('handleKeyDown', (handle) => handle(view, enter)) ?? false;
      },
    };
  },
});
