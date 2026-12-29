import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import type { Editor } from '@tiptap/core';
import { App } from './App';
import { NO_WARNING } from './testBackup';
import type { BookDetail, Draft, EditSession, ReadStatus } from './commands';
import { linkAddress } from './Writer';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  convertFileSrc: (_path: string, protocol: string) => `http://${protocol}.localhost/`,
}));
const invokeMock = vi.mocked(invoke);

type Drop = { type: 'over' | 'drop' | 'leave'; x: number; y: number; paths: string[] };
const win = vi.hoisted(() => ({ close: null as null | (() => void), closed: 0, drop: null as null | ((e: unknown) => void) }));
vi.mock('./windowEvents', () => ({
  onJobProgress: () => () => {},
  onBackupDone: () => () => {},
  onDocumentChanged: () => () => {},
  onFileDrop: (h: (e: unknown) => void) => {
    win.drop = h;
    return () => (win.drop = null);
  },
  onCloseRequested: (h: () => void) => {
    win.close = h;
    return () => (win.close = null);
  },
  closeWindow: async () => void win.closed++,
}));
vi.mock('./ReadingFrame', () => ({ ReadingFrame: (p: { html: string }) => <div data-testid="frame">{p.html}</div> }));

type Args = Record<string, unknown>;
type Doc = { id: number; title: string; kind: 'md' | 'txt' | 'image'; status: ReadStatus; body: string };
const FULL = { code: 'DISK_LOW', message: 'Ổ đĩa sắp đầy.', details: null };

/** Rust giả: một Sách có một Mục chứa Tài liệu và một Mục trống. Quy tắc thật được test ở services/edit/tests.rs. */
function fakeRust(body = '# A\n\nchữ cũ\n') {
  const st = {
    docs: [
      { id: 1, title: 'Tóm tắt', kind: 'md', status: 'done', body },
      { id: 2, title: 'Nhật ký', kind: 'txt', status: 'unread', body: 'dòng một\ndòng hai' },
      { id: 3, title: 'Sơ đồ', kind: 'image', status: 'unread', body: '' },
    ] as Doc[],
    session: null as EditSession | null,
    drafts: [] as Draft[],
    /** Các lần Xong kế tiếp báo lỗi. */
    failFinish: 0,
    failSave: false,
  };
  const items = () => st.docs.map((d) => ({ id: d.id, title: d.title, status: d.status, kind: d.kind, page_count: null, has_text: true }));
  const detail = (): BookDetail => ({
    id: 1, title: 'Học Docker', description: '', cover_hash: null, cover_color: '#1F4E79', tags: [], document_count: st.docs.length, done_count: 0,
    created_at: '2026-12-25T00:00:00.000Z', last_read_at: null, last_document_id: null,
    sections: [{ id: 10, title: 'Cơ bản', documents: items() }, { id: 11, title: 'Trống', documents: [] }],
  });
  const begin = (d: Doc, more: Partial<EditSession>): EditSession =>
    (st.session = {
      session_id: `s${d.id}`, document_id: d.id, book_id: 1, book_title: 'Học Docker', section_title: 'Cơ bản', kind: d.kind as 'md' | 'txt', is_new: false,
      title: d.title, body: d.body, changed: false, strokes: [], drawn: false, saved_at: null, char_offset: 0, draft_save_seconds: 2, ...more,
    });
  const handlers: Record<string, (a: Args) => unknown> = {
    app_state: () => ({ screen: 'home', library_path: 'C:\\BokStorage' }),
    window_backdrop: () => 'mica',
    home_get: () => ({ continue_reading: null, drafts: st.drafts }),
    backup_status: () => NO_WARNING,
    settings_get: () => ({ books_sort: 'recent', theme: 'system', font_size: 20, pdf_zoom: 'fit-page', play_rate: 1 }),
    settings_update: (a) => a,
    books_list: () => [detail()],
    book_get: detail,
    tags_list: () => [],
    document_open: (a) => ({
      ...st.docs.find((d) => d.id === a.document_id)!,
      book_id: 1, book_title: 'Học Docker', section_title: 'Cơ bản', revision_id: 9, file_name: 'a', page_count: null, size_bytes: 9,
      added_at: '2026-12-25T00:00:00.000Z', position: {}, had_script: false, previous: null, next: null, damaged: false, sheets: [], modes: [], view_mode: null, bookmarks: [], highlights: [], image_pages: 0,
    }),
    reading_save: () => 'reading',
    note_create: () => {
      const d: Doc = { id: 7, title: 'Chưa đặt tên', kind: 'md', status: 'done', body: '' };
      st.docs.push(d);
      return begin(d, { is_new: true, title: '' });
    },
    edit_begin: (a) => {
      const found = st.docs.find((d) => d.id === a.document_id)!;
      return st.drafts.length ? st.session! : begin(found, {});
    },
    edit_save_draft: () => {
      if (st.failSave) throw FULL;
      return { saved_at: '2026-12-25T13:14:00.000Z' };
    },
    edit_add_image: () => ({ src: 'images/ab.png' }),
    edit_finish: (a) => {
      if (st.failFinish-- > 0) throw FULL;
      const d = st.docs.find((x) => x.id === st.session!.document_id)!;
      if (st.session!.is_new && !a.title && !a.body) {
        st.docs = st.docs.filter((x) => x !== d);
        return { document: null, old_revision: null, lost_bookmarks: 0 };
      }
      d.title = (a.title as string) || 'Dòng đầu';
      if (a.body !== null) d.body = a.body as string;
      st.drafts = [];
      return { document: { id: d.id, title: d.title, kind: d.kind, status: d.status }, old_revision: null, lost_bookmarks: 0 };
    },
    edit_discard: () => {
      if (st.session!.is_new) st.docs = st.docs.filter((d) => d.id !== st.session!.document_id);
      st.drafts = [];
      return null;
    },
  };
  invokeMock.mockImplementation(async (command, args) => {
    const h = handlers[command];
    if (!h) throw new Error(`thiếu command giả ${command}`);
    return h((args ?? {}) as Args);
  });
  vi.stubGlobal('fetch', async () => new Response('Bản đọc', { status: 200 }));
  return { st, begin };
}

const calls = (command: string) => invokeMock.mock.calls.filter(([c]) => c === command).map(([, a]) => a as Args);
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const click = async (name: string | RegExp) => fireEvent.click(await button(name));
const titleBox = () => screen.findByRole('textbox', { name: 'Tên bài' }) as Promise<HTMLTextAreaElement>;
const crumb = () => screen.getByRole('navigation', { name: 'Đang ở' }).textContent;
/** Khung soạn đang mở; Tiptap gắn nó vào phần tử. */
const editor = () => (document.querySelector('.ProseMirror') as unknown as { editor: Editor }).editor;
const type = (text: string) => act(async () => void editor().commands.insertContentAt(editor().state.doc.content.size - 1, text));

async function openBook() {
  render(<App />);
  fireEvent.click(await within(await screen.findByRole('list', { name: 'Sách' })).findByRole('button', { name: /Học Docker/ }));
  await button('Viết mới trong Mục Trống');
}
async function read(title: string) {
  await openBook();
  fireEvent.click(await within(screen.getByRole('main')).findByRole('button', { name: new RegExp(`^(Chưa đọc|Đang đọc|Đã đọc) ?${title}`) }));
  await screen.findByRole('navigation', { name: 'Tài liệu trước và sau' });
}

describe('Viết', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    Object.assign(win, { close: null, closed: 0, drop: null });
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.theme;
  });

  it('Viết mới ở mỗi Mục, kể cả Mục trống; bấm Xong thì đọc bài vừa viết (US-37)', async () => {
    fakeRust();
    await openBook();
    await button('Viết mới trong Mục Cơ bản');
    await click('Viết mới trong Mục Trống');
    const title = await titleBox();
    expect(calls('note_create')).toEqual([{ target: { section_id: 11 } }]);
    await vi.waitFor(() => expect(document.activeElement).toBe(title));
    expect(crumb()).toContain('Bài viết mới');
    fireEvent.change(title, { target: { value: 'Ghi chú' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    await type('Xin chào');
    await click('Xong');
    await screen.findByTestId('frame');
    expect(calls('edit_finish')).toEqual([{ session_id: 's7', title: 'Ghi chú', body: 'Xin chào\n', char_offset: 0 }]);
    expect(calls('document_open')).toEqual([{ document_id: 7, revision_id: null }]);
  });

  it('Viết mới ở màn hình Đọc: đặt ngay sau Tài liệu đang đọc; loại không sửa được thì chỉ có Viết mới', async () => {
    fakeRust();
    await read('Sơ đồ');
    expect(screen.queryByRole('button', { name: 'Sửa' })).toBeNull();
    await click('Viết mới');
    await titleBox();
    expect(calls('note_create')).toEqual([{ target: { after_document_id: 3 } }]);
  });

  it('phím tắt: Ctrl + E mở sửa, Ctrl + S báo đã lưu cả khi không có gì mới, Ctrl + Enter là Xong và không thêm dòng (US-55)', async () => {
    fakeRust();
    await read('Tóm tắt');
    fireEvent.keyDown(document.body, { key: 'e', ctrlKey: true });
    await screen.findByRole('toolbar', { name: 'Định dạng' });
    const pad = document.querySelector('.ProseMirror')!;
    expect(fireEvent.keyDown(pad, { key: 's', ctrlKey: true })).toBe(false);
    await screen.findByText('Đã lưu');
    expect(calls('edit_save_draft')).toHaveLength(0);
    await type(' thêm');
    fireEvent.keyDown(pad, { key: 's', ctrlKey: true });
    await screen.findByText(/^Đã lưu lúc/);
    expect(calls('edit_save_draft')).toHaveLength(1);
    // Ctrl + F để thanh tìm của WebView2 tìm trong bài.
    expect(fireEvent.keyDown(pad, { key: 'f', ctrlKey: true })).toBe(true);
    fireEvent.keyDown(pad, { key: 'Enter', ctrlKey: true });
    await screen.findByTestId('frame');
    expect(calls('edit_finish').map((a) => a.body)).toEqual(['# A\n\nchữ cũ thêm\n']);
  });

  it.each([['Tóm tắt'], ['Nhật ký']])('nút A− và A+ khi sửa %s: đổi cỡ chữ cả bài, tới mức cuối thì mờ đi, bài không tính là đã sửa (US-22)', async (name) => {
    fakeRust();
    await read(name);
    await click('Sửa');
    const size = () => document.querySelector<HTMLElement>('.w-in')!.style.fontSize;
    await button('Chữ to hơn');
    expect(size()).toBe('20px');
    await click('Chữ to hơn');
    expect(size()).toBe('24px');
    expect((await button('Chữ to hơn') as HTMLButtonElement).disabled).toBe(true);
    for (let i = 0; i < 4; i++) await click('Chữ nhỏ hơn');
    expect(size()).toBe('14px');
    expect((await button('Chữ nhỏ hơn') as HTMLButtonElement).disabled).toBe(true);
    expect(JSON.stringify(calls('settings_update').at(-1))).toContain('"font_size":14');
    await click('Xong');
    await screen.findByTestId('frame');
    expect(calls('edit_finish')[0].body).toBeNull();
  });

  it('Ctrl + N khi đọc: viết mới ngay sau Tài liệu đang đọc (US-55)', async () => {
    fakeRust();
    await read('Tóm tắt');
    fireEvent.keyDown(document.body, { key: 'n', ctrlKey: true });
    await titleBox();
    expect(calls('note_create')).toEqual([{ target: { after_document_id: 1 } }]);
  });

  it('chưa gõ gì mà rời đi thì không còn Bài viết nào (US-37)', async () => {
    const { st } = fakeRust();
    await openBook();
    await click('Viết mới trong Mục Trống');
    await titleBox();
    await click('Tất cả Sách');
    await screen.findByRole('list', { name: 'Sách' });
    expect(calls('edit_finish')).toEqual([{ session_id: 's7', title: '', body: null, char_offset: 0 }]);
    expect(st.docs).toHaveLength(3);
    await waitFor(() => expect(screen.queryByText('Chưa đặt tên')).toBeNull());
  });

  it('Sửa .md: không đổi gì thì gửi body null; đổi rồi hoàn tác cũng vậy (US-38)', async () => {
    fakeRust();
    await read('Tóm tắt');
    await click('Sửa');
    await screen.findByRole('toolbar', { name: 'Định dạng' });
    expect(crumb()).toContain('Đang sửa');
    await type(' thêm');
    expect((await button('Lùi lại') as HTMLButtonElement).disabled).toBe(false);
    await click('Lùi lại');
    await click('Làm lại');
    expect(editor().getText()).toContain('chữ cũ thêm');
    await click('Lùi lại');
    await click('Xong');
    await screen.findByTestId('frame');
    expect(calls('edit_finish')[0].body).toBeNull();
  });

  it('thanh công cụ đổi định dạng ở chỗ con trỏ, và báo cái đang bật', async () => {
    fakeRust('chữ\n');
    await read('Tóm tắt');
    await click('Sửa');
    await click('Tiêu đề');
    await waitFor(async () => expect((await button('Tiêu đề')).getAttribute('aria-pressed')).toBe('true'));
    await click('Văn bản');
    await click('Trích dẫn');
    await act(async () => void editor().commands.selectAll());
    await click('Đậm');
    await click('Link');
    const dialog = within(await screen.findByRole('dialog', { name: 'Link' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Địa chỉ' }), { target: { value: 'docker.com' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Đặt link' }));
    await click('Xong');
    await screen.findByTestId('frame');
    expect(calls('edit_finish')[0].body).toMatch(/^> (\*\*\[chữ\]\(https:\/\/docker\.com\)\*\*|\[\*\*chữ\*\*\]\(https:\/\/docker\.com\))\n$/);
  });

  it('.txt chỉ có chữ thường', async () => {
    fakeRust();
    await read('Nhật ký');
    await click('Sửa');
    await screen.findByText('File .txt chỉ có chữ thường, không có định dạng.');
    expect(screen.queryByRole('toolbar')).toBeNull();
    const box = screen.getByRole('textbox', { name: 'Nội dung' }) as HTMLTextAreaElement;
    expect(box.value).toBe('dòng một\ndòng hai');
    fireEvent.input(box, { target: { value: '# không phải tiêu đề' } });
    await click('Xong');
    await screen.findByTestId('frame');
    expect(calls('edit_finish')[0].body).toBe('# không phải tiêu đề');
  });

  it('Markdown khung soạn không giữ được đủ thì mở dạng chữ', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakeRust('- ```\n  x\n  ```\n');
    await read('Tóm tắt');
    await click('Sửa');
    await screen.findByText(/mở dạng chữ Markdown/);
    expect((screen.getByRole('textbox', { name: 'Nội dung' }) as HTMLTextAreaElement).value).toBe('- ```\n  x\n  ```\n');
  });

  it('chèn ảnh bằng nút và kéo thả; ảnh trên mạng không nạp', async () => {
    fakeRust('![](https://x.vn/a.png)\n');
    await read('Tóm tắt');
    await click('Sửa');
    await screen.findByText('Ảnh không nạp: https://x.vn/a.png');
    const file = new File([new Uint8Array([1, 2])], 'a.png', { type: 'image/png' });
    fireEvent.change(await screen.findByLabelText('Chọn ảnh'), { target: { files: [file] } });
    await waitFor(() => expect(document.querySelectorAll('.pad-img img')).toHaveLength(1));
    const sent = invokeMock.mock.calls.find(([c]) => c === 'edit_add_image')!;
    expect(sent.slice(1)).toEqual([new Uint8Array([1, 2]), { headers: { 'x-session-id': 's1' } }]);
    expect(document.querySelector('.pad-img img')!.getAttribute('src')).toBe('http://bookdoc.localhost/draft/s1/images%2Fab.png');

    await act(async () => win.drop!({ type: 'drop', x: 5, y: 5, paths: ['C:\\b.png'] } satisfies Drop));
    await waitFor(() => expect(document.querySelectorAll('.pad-img img')).toHaveLength(2));
    expect(calls('edit_add_image').at(-1)).toEqual({ session_id: 's1', path: 'C:\\b.png' });
  });

  it('bấm chỗ khác thì coi như Xong; ghi lỗi thì ở lại và báo (US-39)', async () => {
    const { st } = fakeRust();
    st.failFinish = 1;
    await read('Tóm tắt');
    await click('Sửa');
    await screen.findByRole('toolbar', { name: 'Định dạng' });
    await type(' mới');
    await click('Tất cả Sách');
    await screen.findByText('Chưa lưu được. Ổ đĩa sắp đầy.');
    expect(crumb()).toContain('Đang sửa');
    await click('Tất cả Sách');
    await screen.findByRole('list', { name: 'Sách' });
    expect(st.docs[0].body).toBe('# A\n\nchữ cũ mới\n');
  });

  it('đóng app khi đang viết: Xong rồi mới đóng; Xong lỗi mà còn bản nháp thì vẫn đóng; lỗi cả hai thì không đóng', async () => {
    const { st } = fakeRust();
    await read('Tóm tắt');
    await click('Sửa');
    await screen.findByRole('toolbar', { name: 'Định dạng' });
    await type(' mới');
    Object.assign(st, { failFinish: 1, failSave: true });
    await act(async () => win.close!());
    await screen.findByText('Chưa lưu được. Ổ đĩa sắp đầy.');
    expect(win.closed).toBe(0);
    Object.assign(st, { failFinish: 1, failSave: false });
    await act(async () => win.close!());
    await waitFor(() => expect(win.closed).toBe(1));
    expect(calls('edit_save_draft').at(-1)).toEqual({ session_id: 's1', title: 'Tóm tắt', body: '# A\n\nchữ cũ mới\n' });
    st.failFinish = 0;
    await act(async () => win.close!());
    await waitFor(() => expect(win.closed).toBe(2));
    expect(st.docs[0].body).toBe('# A\n\nchữ cũ mới\n');
  });

  it('Bỏ thay đổi hỏi lại rồi về chỗ cũ; chưa đổi gì thì không hỏi', async () => {
    fakeRust();
    await read('Tóm tắt');
    await click('Sửa');
    await screen.findByRole('toolbar', { name: 'Định dạng' });
    await click('Bỏ thay đổi');
    await screen.findByTestId('frame');
    await click('Sửa');
    fireEvent.change(await titleBox(), { target: { value: 'Tên khác' } });
    await click('Bỏ thay đổi');
    const dialog = within(await screen.findByRole('dialog', { name: 'Bỏ mọi thay đổi trong lần sửa này?' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Bỏ thay đổi' }));
    await screen.findByTestId('frame');
    expect(calls('edit_discard')).toHaveLength(2);
    expect(calls('edit_finish')).toEqual([]);
  });

  it('mở app sau khi tắt giữa chừng: màn hình chính nhắc, Viết tiếp mở lại bản nháp, Bỏ thay đổi thì hết nhắc (US-39)', async () => {
    const { st, begin } = fakeRust();
    begin(st.docs[0], { title: 'Tóm tắt', body: '# A\n\nviết dở\n', changed: true, saved_at: '2026-12-25T13:14:00.000Z' });
    st.drafts = [{ session_id: 's1', document_id: 1, book_id: 1, title: 'Tóm tắt' }];
    render(<App />);
    const box = within(await screen.findByRole('region', { name: 'Bài viết dở' }));
    expect(box.getByText('Tóm tắt')).toBeTruthy();
    fireEvent.click(box.getByRole('button', { name: /Viết tiếp/ }));
    await screen.findByRole('toolbar', { name: 'Định dạng' });
    expect(screen.getByRole('status').textContent).toMatch(/^Đã lưu lúc \d\d:14$/);
    expect(editor().getText()).toContain('viết dở');
    await click('Xong');
    await screen.findByTestId('frame');
    // Không gõ thêm gì, nhưng bản nháp đã khác bản trước.
    expect(calls('edit_finish')[0].body).toBe('# A\n\nviết dở\n');

    cleanup();
    st.drafts = [{ session_id: 's1', document_id: 1, book_id: 1, title: 'Tóm tắt' }];
    render(<App />);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Bài viết dở' })).getByRole('button', { name: 'Bỏ thay đổi' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Bỏ thay đổi' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Bài viết dở' })).toBeNull());
    expect(calls('edit_discard')).toEqual([{ session_id: 's1' }]);
  });

  it('địa chỉ link: thêm https, nhận email, từ chối loại khác', () => {
    expect(['docker.com/a', ' https://a.vn ', 'a@b.vn', 'localhost:3000', 'a.vn:8080/x'].map(linkAddress)).toEqual([
      'https://docker.com/a', 'https://a.vn', 'mailto:a@b.vn', 'http://localhost:3000', 'https://a.vn:8080/x',
    ]);
    expect(['', 'chữ', 'javascript:alert(1)', 'file:///C:/a', 'C:\\a.txt', '#x'].map(linkAddress)).toEqual(Array(6).fill(null));
  });
});
