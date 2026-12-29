import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { App } from './App';
import { NO_WARNING } from './testBackup';
import type { Found } from './commands';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  convertFileSrc: (_path: string, protocol: string) => `http://${protocol}.localhost/`,
}));
const invokeMock = vi.mocked(invoke);
type Args = Record<string, unknown>;

const found = (more: Partial<Found>): Found => ({
  type: 'document', book_id: 1, section_id: 10, document_id: 1, kind: 'md', title: 'Tóm tắt', place: 'Học Docker › Cơ bản',
  page_no: null, sheet: null, row: null, char_offset: null, snippet: [], ...more,
});

/** Rust giả: một Sách có hai Tài liệu là ảnh, `search` trả về đúng những gì `st.answer` cho. */
function fakeRust() {
  const st = { lastRead: null as string | null, answer: (_q: string, _cursor: number | null): { results: Found[]; next_cursor: number | null } => ({ results: [], next_cursor: null }) };
  const items = [1, 2].map((id) => ({ id, title: `Bài ${id}`, status: 'unread', kind: 'image', page_count: null, has_text: false }));
  const book = {
    id: 1, title: 'Học Docker', description: '', cover_hash: null, cover_color: '#1F4E79', tags: [], document_count: 2, done_count: 0,
    created_at: '2026-12-25T00:00:00.000Z', last_read_at: null, last_document_id: null,
    sections: [{ id: 10, title: 'Cơ bản', documents: items }, { id: 11, title: 'Nâng cao', documents: [] }],
  };
  const handlers: Record<string, (a: Args) => unknown> = {
    app_state: () => ({ screen: 'home', library_path: 'C:\\BokStorage' }),
    window_backdrop: () => 'mica',
    home_get: () => ({ drafts: [], continue_reading: null }),
    backup_status: () => NO_WARNING,
    settings_get: () => ({ books_sort: 'recent', theme: 'system', font_size: 18, pdf_zoom: 'fit-page', play_rate: 1 }),
    books_list: () => [{ ...book, last_read_at: st.lastRead }],
    book_get: () => book,
    tags_list: () => [],
    document_open: (a) => ({
      ...items.find((d) => d.id === a.document_id)!, book_id: 1, book_title: 'Học Docker', section_title: 'Cơ bản', revision_id: 80, position: {}, old_version: null,
      bookmarks: [], highlights: [], image_pages: 0, file_name: 'a.png', size_bytes: 10, added_at: '2026-12-25T00:00:00.000Z', previous: null, next: null, damaged: false, sheets: [], modes: [],
      view_mode: null, had_script: false, office_app: null, office_session: null,
    }),
    reading_save: () => 'reading',
    search: (a) => st.answer(a.q as string, a.cursor as number | null),
  };
  invokeMock.mockImplementation(async (command, args) => {
    if (command.startsWith('plugin:')) return 0;
    return handlers[command]((args ?? {}) as Args) ?? null;
  });
  return st;
}
const calls = (command: string) => invokeMock.mock.calls.filter(([c]) => c === command).map(([, a]) => a as Args);

beforeEach(() => void vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} })));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  invokeMock.mockReset();
});

async function openSearch() {
  render(<App />);
  await screen.findByRole('list', { name: 'Sách' });
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  return screen.getByRole('combobox', { name: 'Từ khóa' });
}
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const rows = async () => within(await screen.findByRole('listbox', { name: 'Kết quả' })).getAllByRole('option');

describe('Tìm (US-24)', () => {
  it('Ctrl + K mở ô tìm, gõ từ 2 ký tự mới tìm, kết quả có chỗ, số Trang và từ khóa tô đậm', async () => {
    const st = fakeRust();
    st.answer = () => ({
      results: [
        found({ type: 'book', document_id: null, section_id: null, kind: null, title: 'Học Docker', place: '' }),
        found({ kind: 'pdf', page_no: 3, snippet: [['nói về ', false], ['cấu hình', true]] }),
        found({ document_id: 2, kind: 'slide', page_no: 4 }),
        found({ document_id: 3, kind: 'sheet', page_no: 2, sheet: 'Quý 1', row: 7 }),
      ],
      next_cursor: null,
    });
    const input = await openSearch();
    expect(document.activeElement).toBe(input);
    type(input, 'c');
    expect(screen.getByText(/Gõ từ 2 ký tự/)).toBeTruthy();
    type(input, ' cau  hinh ');
    const text = (await rows()).map((r) => r.textContent);
    expect(calls('search')).toEqual([{ q: 'cau hinh', limit: 50, cursor: null }]);
    expect(text).toEqual([
      'Học DockerSách',
      'Tóm tắtPDFHọc Docker › Cơ bản · Trang 3nói về cấu hình',
      'Tóm tắtPowerPointHọc Docker › Cơ bản · Slide 4',
      'Tóm tắtBảng tínhHọc Docker › Cơ bản · Sheet Quý 1',
    ]);
    expect(document.querySelector('mark')?.textContent).toBe('cấu hình');
  });

  it('chưa gõ gì thì gợi ý Sách đọc gần đây, mới nhất trước, Enter là mở', async () => {
    fakeRust().lastRead = '2026-12-28T10:00:00.000Z';
    const input = await openSearch();
    const list = within(await screen.findByRole('listbox', { name: 'Sách đọc gần đây' }));
    expect(list.getAllByRole('option').map((r) => r.textContent)).toEqual(['Học DockerSách']);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Học Docker' })).toBeTruthy();
    expect(calls('search')).toEqual([]);
  });

  it('không ra gì thì báo; Esc đóng; mở lại thì còn từ khóa cũ', async () => {
    fakeRust();
    const input = await openSearch();
    type(input, 'xyz');
    expect(await screen.findByText('Không tìm thấy "xyz".')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Tìm/ }));
    expect((screen.getByRole('combobox', { name: 'Từ khóa' }) as HTMLInputElement).value).toBe('xyz');
  });

  it('phím mũi tên chọn dòng, Enter mở Tài liệu; đang mở hộp thoại khác thì Ctrl + K không làm gì', async () => {
    const st = fakeRust();
    st.answer = () => ({ results: [found({ document_id: 1 }), found({ document_id: 2, title: 'Bài 2' })], next_cursor: null });
    const input = await openSearch();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    type(input, 'bai');
    await rows();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect((await rows()).map((r) => r.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    fireEvent.keyDown(input, { key: 'Enter' });
    await vi.waitFor(() => expect(calls('document_open')).toEqual([{ document_id: 2, revision_id: null }]));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('bấm vào Mục thì mở Sách và cuộn tới Mục đó', async () => {
    const st = fakeRust();
    st.answer = () => ({ results: [found({ type: 'section', section_id: 11, document_id: null, kind: null, title: 'Nâng cao', place: 'Học Docker' })], next_cursor: null });
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) {
      if (this instanceof HTMLElement && this.dataset.sectionId) scrolled(this.dataset.sectionId);
    };
    type(await openSearch(), 'nang cao');
    fireEvent.click((await rows())[0]);
    expect(await screen.findByRole('region', { name: 'Mục Nâng cao' })).toBeTruthy();
    await vi.waitFor(() => expect(scrolled).toHaveBeenLastCalledWith('11'));
  });

  it('cuộn gần cuối thì lấy thêm; kết quả của từ khóa cũ tới muộn thì bỏ', async () => {
    const st = fakeRust();
    const page = (from: number) => Array.from({ length: 50 }, (_, i) => found({ document_id: from + i, title: `Bài ${from + i}` }));
    st.answer = (_q, cursor) => (cursor === null ? { results: page(0), next_cursor: 50 } : { results: page(50).slice(0, 5), next_cursor: null });
    type(await openSearch(), 'bai');
    expect(await rows()).toHaveLength(50);
    const list = screen.getByRole('listbox', { name: 'Kết quả' });
    fireEvent.scroll(list);
    await vi.waitFor(() => expect(within(list).getAllByRole('option')).toHaveLength(55));
    fireEvent.scroll(list);
    expect(calls('search').map((c) => c.cursor)).toEqual([null, 50]);

    // Lần tìm đầu trả lời sau lần tìm thứ hai.
    const later: Record<string, (v: unknown) => void> = {};
    st.answer = (q) => new Promise((r) => (later[q] = r as (v: unknown) => void)) as never;
    const input = screen.getByRole('combobox', { name: 'Từ khóa' });
    type(input, 'mot');
    await vi.waitFor(() => expect(later.mot).toBeTruthy());
    type(input, 'hai');
    await vi.waitFor(() => expect(later.hai).toBeTruthy());
    await act(async () => later.hai({ results: [found({ title: 'Của hai' })], next_cursor: null }));
    await act(async () => later.mot({ results: [found({ title: 'Của mot' })], next_cursor: null }));
    expect((await rows()).map((r) => r.querySelector('b')?.textContent)).toEqual(['Của hai']);
  });
});
