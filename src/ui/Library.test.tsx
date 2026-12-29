import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { App } from './App';
import { NO_WARNING } from './testBackup';
import type { BookDetail, BookSummary, BooksSort, ContinueReading, OldVersion, ReadStatus, Restored, TrashLine } from './commands';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  convertFileSrc: (_path: string, protocol: string) => `http://${protocol}.localhost/`,
}));
const invokeMock = vi.mocked(invoke);

type FakeSection = { id: number; title: string; docs: { id: number; title: string; status: ReadStatus }[] };
type FakeBook = {
  id: number;
  title: string;
  description: string;
  cover_hash: string | null;
  cover_color: string;
  tags: number[];
  sections: FakeSection[];
};
type Args = Record<string, unknown>;

/**
 * Rust giả giữ Thư viện trong bộ nhớ, đủ để đi hết các luồng của màn hình chính, Sách và Sắp xếp Mục lục.
 * Quy tắc thật (tên 1–200 ký tự, tối đa 10 Nhãn…) test ở phía Rust; ở đây chỉ kiểm giao diện gọi gì và hiện gì.
 */
function fakeRust() {
  const st = {
    books: [] as FakeBook[],
    tags: [] as { id: number; name: string }[],
    sort: 'recent' as BooksSort,
    continueReading: null as ContinueReading | null,
    coverPick: null as string | null,
    /** `back` là khôi phục dòng đó. */
    trash: [] as { line: TrashLine; back: () => Restored }[],
    /** Lỗi trả về cho một command, như Rust báo. */
    fail: {} as Record<string, { code: string; message: string; details: null }>,
    /** Command chờ tới khi gọi `release()`. */
    hold: null as string | null,
    release: () => {},
    nextId: 1,
  };
  const id = () => st.nextId++;
  const tagObjs = (ids: number[]) =>
    ids
      .map((t) => st.tags.find((x) => x.id === t)!)
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  const summary = (b: FakeBook): BookSummary => {
    const docs = b.sections.flatMap((s) => s.docs);
    return {
      id: b.id,
      title: b.title,
      description: b.description,
      cover_hash: b.cover_hash,
      cover_color: b.cover_color,
      tags: tagObjs(b.tags),
      document_count: docs.length,
      done_count: docs.filter((d) => d.status === 'done').length,
      created_at: '2026-12-25T00:00:00.000Z',
      last_read_at: null,
    };
  };
  const detail = (b: FakeBook): BookDetail => ({
    ...summary(b),
    last_document_id: null,
    sections: b.sections.map((s) => ({
      id: s.id,
      title: s.title,
      documents: s.docs.map((d) => ({ kind: null, page_count: null, has_text: false, ...d })),
    })),
  });
  const book = (bookId: unknown) => st.books.find((b) => b.id === bookId)!;
  const resolveTags = (names: string[]) =>
    names.map((n) => {
      const found = st.tags.find((t) => t.name.toLocaleLowerCase('vi') === n.toLocaleLowerCase('vi'));
      if (found) return found.id;
      const t = { id: id(), name: n };
      st.tags.push(t);
      return t.id;
    });
  const sectionOf = (sectionId: unknown) =>
    st.books.flatMap((b) => b.sections.map((s) => ({ b, s }))).find((x) => x.s.id === sectionId)!;
  const documentOf = (documentId: unknown) =>
    st.books.flatMap((b) => b.sections.flatMap((s) => s.docs.map((d) => ({ b, d })))).find((x) => x.d.id === documentId)!;
  /** Thêm một dòng vào Thùng rác giả, xóa lúc này, còn 30 ngày. */
  const trash = (line: Partial<TrashLine>, back: () => Restored): number => {
    const trashId = id();
    const [deleted_at, expires_at] = [0, 30].map((days) => new Date(Date.now() + days * 86_400_000).toISOString());
    const rest = { place: '', document_count: 1, partial: false, versions: [], deleted_at, expires_at };
    st.trash.push({ line: { trash_ids: [trashId], kind: 'document', label: '', ...rest, ...line }, back });
    return trashId;
  };
  const purged = (ids: number[]) => {
    const lines = st.trash.map((t) => t.line).filter((l) => l.trash_ids.some((i) => ids.includes(i)));
    const count = (old: boolean) => lines.filter((l) => (l.kind === 'revision') === old);
    return {
      document_count: count(false).reduce((n, l) => n + l.document_count, 0),
      old_version_count: count(true).reduce((n, l) => n + l.versions.length, 0),
      size_bytes: lines.length * 1024 ** 2,
    };
  };
  const created = new Map<unknown, number>();

  const handlers: Record<string, (a: Args) => unknown> = {
    app_state: () => ({ screen: 'home', library_path: 'C:\\Users\\u\\BokStorage' }),
    window_backdrop: () => 'mica',
    home_get: () => ({ continue_reading: st.continueReading, drafts: [] }),
    backup_status: () => NO_WARNING,
    settings_get: () => ({ books_sort: st.sort, theme: 'system', font_size: 18, pdf_zoom: 'fit-page', play_rate: 1 }),
    settings_update: (a) => {
      st.sort = (a.changes as { books_sort: BooksSort }).books_sort;
      return { books_sort: st.sort, theme: 'system', font_size: 18, pdf_zoom: 'fit-page', play_rate: 1 };
    },
    books_list: (a) => {
      const list = st.books.filter((b) => a.tag_id === null || b.tags.includes(a.tag_id as number)).map(summary);
      return st.sort === 'title' ? list.sort((x, y) => x.title.localeCompare(y.title, 'vi')) : list.reverse();
    },
    book_get: (a) => detail(book(a.book_id)),
    book_create: (a) => {
      if (created.has(a.request_id)) return detail(book(created.get(a.request_id)));
      const b: FakeBook = {
        id: id(),
        title: (a.title as string).trim(),
        description: a.description as string,
        cover_hash: null,
        cover_color: '#B5372E',
        tags: resolveTags(a.tags as string[]),
        sections: [{ id: id(), title: 'Nội dung', docs: [] }],
      };
      st.books.push(b);
      created.set(a.request_id, b.id);
      return detail(b);
    },
    book_update: (a) => {
      const b = book(a.book_id);
      Object.assign(b, { title: a.title, description: a.description, tags: resolveTags(a.tags as string[]) });
      return detail(b);
    },
    cover_pick: () => st.coverPick,
    book_set_cover: (a) => {
      const b = book(a.book_id);
      b.cover_hash = a.path ? 'ab'.repeat(32) : null;
      return detail(b);
    },
    tags_list: () =>
      st.tags.map((t) => ({ ...t, book_count: st.books.filter((b) => b.tags.includes(t.id)).length })),
    tag_rename: (a) => {
      const t = st.tags.find((x) => x.id === a.tag_id)!;
      t.name = a.name as string;
      return t;
    },
    tag_delete: (a) => {
      st.tags = st.tags.filter((t) => t.id !== a.tag_id);
      st.books.forEach((b) => (b.tags = b.tags.filter((t) => t !== a.tag_id)));
      return null;
    },
    section_create: (a) => {
      const b = book(a.book_id);
      b.sections.push({ id: id(), title: a.title as string, docs: [] });
      return detail(b);
    },
    section_rename: (a) => {
      const { b, s } = sectionOf(a.section_id);
      s.title = a.title as string;
      return detail(b);
    },
    sections_reorder: (a) => {
      const b = book(a.book_id);
      b.sections = (a.section_ids as number[]).map((sid) => b.sections.find((s) => s.id === sid)!);
      return detail(b);
    },
    document_rename: (a) => {
      const { b, d } = documentOf(a.document_id);
      d.title = a.title as string;
      return detail(b);
    },
    documents_move: (a) => {
      const ids = a.document_ids as number[];
      const moved = ids.map((i) => documentOf(i).d);
      const { s } = sectionOf(a.section_id);
      const at = a.before_id === null ? s.docs.length : s.docs.findIndex((d) => d.id === a.before_id);
      const stay = (d: { id: number }) => !ids.includes(d.id);
      const next = [...s.docs.slice(0, at).filter(stay), ...moved, ...s.docs.slice(at).filter(stay)];
      st.books.forEach((b) => b.sections.forEach((x) => (x.docs = x.docs.filter(stay))));
      s.docs = next;
      return null;
    },
    book_delete: (a) => {
      const b = book(a.book_id);
      st.books = st.books.filter((x) => x !== b);
      const documents = b.sections.reduce((n, s) => n + s.docs.length, 0);
      return trash({ kind: 'book', label: b.title, document_count: documents }, () => {
        st.books.push(b);
        return { book_id: b.id, section_id: null, document_id: null, place: b.title, lost_bookmarks: 0 };
      });
    },
    documents_delete: (a) => {
      const ids = a.document_ids as number[];
      const at = ids.map((i) => documentOf(i));
      const { b, d } = at[0];
      const s = b.sections.find((x) => x.docs.includes(d))!;
      const before = [...s.docs];
      s.docs = s.docs.filter((x) => !ids.includes(x.id));
      const place = `${b.title} › ${s.title}`;
      return trash({ kind: 'document', label: d.title, place, document_count: ids.length }, () => {
        s.docs = before;
        return { book_id: b.id, section_id: s.id, document_id: d.id, place, lost_bookmarks: 0 };
      });
    },
    trash_list: () => st.trash.map((t) => t.line).reverse(),
    trash_restore: (a) => {
      const t = st.trash.find((x) => x.line.trash_ids.includes(a.trash_id as number));
      if (!t) throw { code: 'NOT_FOUND', message: 'Không còn mục này trong Thùng rác.', details: null };
      st.trash = st.trash.filter((x) => x !== t);
      return t.back();
    },
    trash_purge_preview: (a) => purged(a.trash_ids as number[]),
    trash_purge: (a) => {
      const gone = purged(a.trash_ids as number[]);
      st.trash = st.trash.filter((t) => !t.line.trash_ids.some((i) => (a.trash_ids as number[]).includes(i)));
      return gone;
    },
    section_delete: (a) => {
      const { b, s } = sectionOf(a.section_id);
      const before = b.sections;
      b.sections = b.sections.filter((x) => x !== s);
      return trash({ kind: 'section', label: s.title, place: b.title, document_count: s.docs.length }, () => {
        b.sections = before;
        return { book_id: b.id, section_id: s.id, document_id: null, place: `${b.title} › ${s.title}`, lost_bookmarks: 0 };
      });
    },
  };

  invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
    if (st.fail[cmd]) throw st.fail[cmd];
    if (st.hold === cmd) await new Promise<void>((r) => (st.release = r));
    const handler = handlers[cmd];
    if (!handler) throw { code: 'INTERNAL_ERROR', message: `fake: không có ${cmd}`, details: null };
    return handler((args ?? {}) as Args);
  });

  /** Thêm sẵn một Sách, không qua giao diện. */
  const addBook = (title: string, opts: { tags?: string[]; docs?: ReadStatus[]; sections?: string[]; cover?: string } = {}) => {
    const b: FakeBook = {
      id: id(),
      title,
      description: '',
      cover_hash: opts.cover ?? null,
      cover_color: '#1F4E79',
      tags: resolveTags(opts.tags ?? []),
      sections: (opts.sections ?? ['Nội dung']).map((t, i) => ({
        id: id(),
        title: t,
        docs: i === 0 ? (opts.docs ?? []).map((status, k) => ({ id: id(), title: `Tài liệu ${k + 1}`, status })) : [],
      })),
    };
    st.books.push(b);
    return b;
  };

  return { st, addBook, trash, handlers };
}

const calls = (cmd: string) => invokeMock.mock.calls.filter((c) => c[0] === cmd).map((c) => c[1] as Args);
const button = (name: string | RegExp, root: HTMLElement = document.body) =>
  within(root).findByRole<HTMLButtonElement>('button', { name });
const click = async (name: string | RegExp, root?: HTMLElement) => fireEvent.click(await button(name, root));
const dialog = () => screen.findByRole('dialog');
const main = () => screen.getByRole('main');
const grid = () => screen.findByRole('list', { name: 'Sách' });
const cardTitles = async () =>
  within(await grid())
    .getAllByRole('listitem')
    .map((li) => li.querySelector('strong')!.textContent);
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

async function openBook(title: string) {
  fireEvent.click(within(await grid()).getByRole('button', { name: new RegExp(title) }));
  return screen.findByRole('heading', { level: 1, name: title });
}

describe('Thư viện đang mở', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });
  afterEach(() => cleanup());

  describe('Ẩn, hiện cột trái (US-14)', () => {
    const settings = { books_sort: 'recent', theme: 'system', font_size: 18, pdf_zoom: 'fit-page', play_rate: 1 };
    const side = () => screen.queryByRole('navigation', { name: 'Thư viện' });
    const ctrlBackslash = (more = {}) => fireEvent.keyDown(window, { key: '\\', ctrlKey: true, ...more });

    it('bấm nút thì ẩn, bấm lại thì hiện, mỗi lần đều lưu, nút vẫn giữ focus', async () => {
      const { handlers } = fakeRust();
      handlers.settings_update = (a) => ({ ...settings, ...(a.changes as object) });
      render(<App />);
      const toggle = await button('Ẩn cột trái');
      toggle.focus();
      fireEvent.click(toggle);
      expect(side()).toBeNull();
      expect(document.activeElement).toBe(await button('Hiện cột trái'));
      await click('Hiện cột trái');
      expect(side()).toBeTruthy();
      expect(calls('settings_update')).toEqual([{ changes: { side_hidden: true } }, { changes: { side_hidden: false } }]);
    });

    it('lần trước đã ẩn thì mở app lên vẫn ẩn', async () => {
      const { handlers } = fakeRust();
      handlers.settings_get = () => ({ ...settings, side_hidden: true });
      render(<App />);
      await button('Hiện cột trái');
      expect(side()).toBeNull();
    });

    it('Ctrl + \\ cũng ẩn, hiện; giữ phím hay đang mở hộp thoại thì không', async () => {
      const { handlers } = fakeRust();
      handlers.settings_update = (a) => ({ ...settings, ...(a.changes as object) });
      render(<App />);
      await button('Ẩn cột trái');
      ctrlBackslash();
      expect(side()).toBeNull();
      ctrlBackslash({ repeat: true });
      expect(side()).toBeNull();
      ctrlBackslash();
      expect(side()).toBeTruthy();

      await click('Cài đặt');
      await dialog();
      ctrlBackslash();
      expect(side()).toBeTruthy();
    });

    it('không lưu được thì vẫn ẩn và báo lý do', async () => {
      const { st } = fakeRust();
      st.fail.settings_update = { code: 'INTERNAL_ERROR', message: 'Không ghi được.', details: null };
      render(<App />);
      await click('Ẩn cột trái');
      expect(await screen.findByText('Không ghi được.')).toBeTruthy();
      expect(side()).toBeNull();
    });
  });

  describe('Phím tắt (US-55)', () => {
    /** Trả về `true` khi app đã nhận phím, trình duyệt không làm gì nữa. */
    const ctrl = (key: string, more = {}) => !fireEvent.keyDown(window, { key, ctrlKey: true, ...more });

    it('Ctrl + N ở màn hình chính thì mở hộp Tạo Sách; đang mở hộp thì phím khác không làm gì', async () => {
      fakeRust();
      render(<App />);
      await button('Tạo Sách');
      expect(ctrl('n')).toBe(true);
      const box = await dialog();
      expect(within(box).getByRole('heading', { level: 2 }).textContent).toBe('Tạo Sách');
      expect(ctrl(',')).toBe(true);
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
    });

    it('trong Sách: Ctrl + O thêm file, Ctrl + N viết mới, đều vào Mục đầu', async () => {
      const { addBook, handlers } = fakeRust();
      const b = addBook('Học Docker', { sections: ['Một', 'Hai'] });
      handlers.import_pick = () => [];
      handlers.note_create = () => {
        throw { code: 'INTERNAL_ERROR', message: 'Không tạo được.', details: null };
      };
      render(<App />);
      await openBook('Học Docker');
      await act(async () => void ctrl('o', { repeat: true }));
      expect(calls('import_pick')).toHaveLength(0);
      await act(async () => void ctrl('o'));
      expect(calls('import_pick')).toHaveLength(1);
      ctrl('n');
      expect(await screen.findByText('Không tạo được.')).toBeTruthy();
      expect(calls('note_create')).toEqual([{ target: { section_id: b.sections[0].id } }]);
    });

    it('Ctrl + , mở Cài đặt, từ đó xem được bảng Phím tắt; Ctrl + / mở thẳng', async () => {
      fakeRust();
      render(<App />);
      await button('Tạo Sách');
      ctrl(',');
      await click('Phím tắt', await dialog());
      expect(within(await screen.findByRole('dialog', { name: 'Phím tắt' })).getByText('Ctrl + S')).toBeTruthy();
      await click('Đóng', await dialog());
      expect(screen.queryByRole('dialog')).toBeNull();
      ctrl('/');
      expect(await screen.findByRole('dialog', { name: 'Phím tắt' })).toBeTruthy();
    });

    it('Ctrl + F ở ngoài bài thì mở ô Tìm; F5, Ctrl + P bị chặn', async () => {
      fakeRust();
      render(<App />);
      await button('Tạo Sách');
      expect([ctrl('F5', { ctrlKey: false }), ctrl('p'), ctrl('s')]).toEqual([true, true, true]);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(ctrl('f')).toBe(true);
      expect(await dialog()).toBeTruthy();
    });
  });

  describe('Chuyển màn hình', () => {
    it('Sách mở ra chậm thì màn hình cũ ở lại tới khi có Mục lục, quay về thì thấy lưới Sách ngay', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker', { docs: ['unread'] });
      render(<App />);
      await grid();
      const answer = invokeMock.getMockImplementation() as (c: string, ...rest: unknown[]) => unknown;
      let open = () => {};
      invokeMock.mockImplementation(async (c: string, ...rest: unknown[]) => {
        if (c === 'book_get') await new Promise<void>((r) => (open = r));
        return answer(c, ...rest);
      });
      await act(async () => void fireEvent.click(within(await grid()).getByRole('button', { name: /Học Docker/ })));
      expect(screen.getByRole('list', { name: 'Sách' })).toBeTruthy();
      await act(async () => open());
      expect(await screen.findByRole('heading', { level: 1, name: 'Học Docker' })).toBeTruthy();
      expect(screen.queryByRole('list', { name: 'Sách' })).toBeNull();

      fireEvent.click(within(main()).getByRole('button', { name: 'Tất cả Sách' }));
      // Không chờ command nào trả lời.
      await act(async () => {});
      expect(screen.getByRole('list', { name: 'Sách' })).toBeTruthy();
    });
  });

  describe('Xem danh sách Sách (US-04)', () => {
    it('mỗi Sách hiện bìa, tên và số đã đọc', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker', { docs: ['done', 'done', 'done', 'done', 'done', 'reading', ...Array(6).fill('unread')] });
      addBook('Giấy tờ nhà', { cover: 'cd'.repeat(32) });
      render(<App />);

      const docker = within(await grid()).getByRole('button', { name: /Học Docker/ });
      expect(docker.textContent).toContain('5/12 đã đọc');
      const drawn = docker.querySelector<HTMLElement>('.cover.drawn')!;
      expect(drawn.textContent).toBe('Học Docker');
      expect(drawn.style.background).toBeTruthy();

      const house = within(await grid()).getByRole('button', { name: /Giấy tờ nhà/ });
      expect(house.querySelector('img')!.getAttribute('src')).toMatch(/^http:\/\/bookdoc\.localhost\/cover\/\d+\?v=cdcd/);
      expect(house.textContent).toContain('0/0 đã đọc');
    });

    it('xếp theo cách đã lưu, đổi cách xếp thì lưu lại và xếp lại', async () => {
      const { st, addBook } = fakeRust();
      st.sort = 'title';
      addBook('An toàn');
      addBook('Bếp');
      render(<App />);
      const select = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Xếp Sách' });
      await vi.waitFor(async () => expect(await cardTitles()).toEqual(['An toàn', 'Bếp', 'Tạo Sách']));
      expect(select.value).toBe('title');

      fireEvent.change(select, { target: { value: 'recent' } });
      // Rust giả xếp Mới đọc gần đây theo Sách thêm sau đứng trước.
      await vi.waitFor(async () => expect(await cardTitles()).toEqual(['Bếp', 'An toàn', 'Tạo Sách']));
      expect(calls('settings_update')).toEqual([{ changes: { books_sort: 'recent' } }]);
      expect(select.value).toBe('recent');
    });

    it('chưa có Sách nào thì hiện câu báo và nút Tạo Sách', async () => {
      fakeRust();
      render(<App />);
      expect(await screen.findByText('Chưa có Sách nào.')).toBeTruthy();
      await click('Tạo Sách', main());
      expect(within(await dialog()).getByRole('heading', { name: 'Tạo Sách' })).toBeTruthy();
    });

    it('có nút Đọc tiếp khi đã từng đọc, chưa đọc gì thì không có', async () => {
      const { st, addBook } = fakeRust();
      addBook('Học Docker', { docs: ['reading'] });
      render(<App />);
      await grid();
      expect(screen.queryByRole('region', { name: 'Đọc tiếp' })).toBeNull();
      cleanup();

      st.continueReading = {
        document_id: 3,
        document_title: 'Docker Handbook',
        book_id: 1,
        book_title: 'Học Docker',
        kind: 'pdf',
        page_no: 23,
        page_count: 60,
        time_ms: null,
      };
      render(<App />);
      const card = await screen.findByRole('region', { name: 'Đọc tiếp' });
      expect(card.textContent).toContain('Docker Handbook');
      expect(card.textContent).toContain('Học Docker');
      expect(card.textContent).toContain('Trang 23/60');
      expect(within(card).getByRole('button', { name: /Đọc tiếp/ })).toBeTruthy();
    });

    it('cột trái có mọi Sách, bấm vào thì mở Sách và hiện các Mục bên dưới', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker', { sections: ['Cơ bản', 'Nâng cao'] });
      render(<App />);
      await grid();
      const side = screen.getByRole('navigation', { name: 'Thư viện' });
      fireEvent.click(await button('Học Docker', side));
      expect(await screen.findByRole('heading', { level: 1, name: 'Học Docker' })).toBeTruthy();
      await vi.waitFor(() => expect(side.textContent).toContain('Nâng cao'));
      expect((await button('Học Docker', side)).getAttribute('aria-current')).toBe('page');
    });
  });

  describe('Tạo Sách (US-05)', () => {
    async function openCreate() {
      render(<App />);
      await screen.findByRole('heading', { name: 'Thư viện' });
      await click('Tạo Sách', screen.getByRole('navigation', { name: 'Thư viện' }));
      return dialog();
    }

    it('tên trống hoặc toàn dấu cách thì nút Tạo tắt; có bộ đếm tới 200 ký tự', async () => {
      fakeRust();
      const d = await openCreate();
      const name = within(d).getByLabelText('Tên Sách');
      const create = await button('Tạo', d);
      expect(create.disabled).toBe(true);
      type(name, '    ');
      expect(create.disabled).toBe(true);
      expect(d.textContent).toContain('0/200');
      type(name, 'Học Docker');
      expect(create.disabled).toBe(false);
      expect(d.textContent).toContain('10/200');
      type(name, 'ă'.repeat(201));
      expect(create.disabled).toBe(true);
      expect(d.textContent).toContain('201/200');
    });

    it('mô tả không bắt buộc, quá 500 ký tự thì không tạo được', async () => {
      fakeRust();
      const d = await openCreate();
      type(within(d).getByLabelText('Tên Sách'), 'Học Docker');
      const description = within(d).getByLabelText('Mô tả');
      type(description, 'đ'.repeat(501));
      expect((await button('Tạo', d)).disabled).toBe(true);
      type(description, 'đ'.repeat(500));
      expect((await button('Tạo', d)).disabled).toBe(false);
    });

    it('tên trùng Sách khác thì báo nhưng vẫn tạo được', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker');
      const d = await openCreate();
      type(within(d).getByLabelText('Tên Sách'), '  học docker ');
      expect(d.textContent).toContain('Đã có Sách tên này.');
      expect((await button('Tạo', d)).disabled).toBe(false);
      type(within(d).getByLabelText('Tên Sách'), 'Học Kubernetes');
      expect(d.textContent).not.toContain('Đã có Sách tên này.');
    });

    it('tạo xong thì mở Sách mới, có sẵn Mục Nội dung chưa có Tài liệu', async () => {
      fakeRust();
      const d = await openCreate();
      type(within(d).getByLabelText('Tên Sách'), 'Học Docker');
      type(within(d).getByLabelText('Mô tả'), 'Ghi chép');
      await click('Tạo', d);

      expect(await screen.findByRole('heading', { level: 1, name: 'Học Docker' })).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
      const section = screen.getByRole('region', { name: 'Mục Nội dung' });
      expect(section.textContent).toContain('Chưa có Tài liệu');
      const [args] = calls('book_create');
      expect(args).toMatchObject({ title: 'Học Docker', description: 'Ghi chép', tags: [] });
      expect(typeof args.request_id).toBe('string');
    });

    it('bấm Tạo hai lần thì chỉ gửi một lần', async () => {
      const { st } = fakeRust();
      st.hold = 'book_create';
      const d = await openCreate();
      type(within(d).getByLabelText('Tên Sách'), 'Học Docker');
      const create = await button('Tạo', d);
      fireEvent.click(create);
      fireEvent.click(create);
      await act(async () => st.release());
      await screen.findByRole('heading', { level: 1, name: 'Học Docker' });
      expect(calls('book_create')).toHaveLength(1);
      expect(st.books).toHaveLength(1);
    });

    it('Rust từ chối thì hiện câu báo trong hộp, không đóng hộp', async () => {
      const { st } = fakeRust();
      st.fail.book_create = { code: 'VALIDATION_ERROR', message: 'Tên phải có từ 1 đến 200 ký tự.', details: null };
      const d = await openCreate();
      type(within(d).getByLabelText('Tên Sách'), 'Học Docker');
      await click('Tạo', d);
      expect((await within(d).findByRole('alert')).textContent).toBe('Tên phải có từ 1 đến 200 ký tự.');
      expect(screen.getByRole('dialog')).toBeTruthy();
    });
  });

  describe('Sửa thông tin và bìa Sách (US-06)', () => {
    async function openEdit(title: string) {
      render(<App />);
      await openBook(title);
      await click('Thao tác với Sách');
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Sửa Sách' }));
      return dialog();
    }

    it('sửa tên, mô tả theo quy tắc của Tạo Sách rồi Lưu', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker');
      const d = await openEdit('Học Docker');
      const name = within(d).getByLabelText<HTMLInputElement>('Tên Sách');
      expect(name.value).toBe('Học Docker');
      type(name, ' ');
      expect((await button('Lưu', d)).disabled).toBe(true);
      type(name, 'Docker nâng cao');
      type(within(d).getByLabelText('Mô tả'), 'Phần 2');
      await click('Lưu', d);

      expect(await screen.findByRole('heading', { level: 1, name: 'Docker nâng cao' })).toBeTruthy();
      expect(calls('book_update')[0]).toMatchObject({ title: 'Docker nâng cao', description: 'Phần 2' });
      expect(main().textContent).toContain('Phần 2');
    });

    it('không có ảnh bìa thì bìa tự vẽ đúng màu của Sách', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker');
      render(<App />);
      await openBook('Học Docker');
      const cover = main().querySelector<HTMLElement>('.book-head .cover.drawn')!;
      expect(cover.dataset.color).toBe('#1F4E79');
      expect(cover.textContent).toBe('Học Docker');
    });

    it('chọn ảnh bìa thì đổi ngay, Bỏ ảnh bìa thì về bìa tự vẽ', async () => {
      const { st, addBook } = fakeRust();
      const b = addBook('Học Docker');
      st.coverPick = 'D:\\Anh\\bia.png';
      const d = await openEdit('Học Docker');
      await click('Chọn ảnh bìa', d);
      await vi.waitFor(() => expect(d.querySelector('.cover img')).toBeTruthy());
      expect(calls('book_set_cover')).toEqual([{ book_id: b.id, path: 'D:\\Anh\\bia.png' }]);

      await click('Bỏ ảnh bìa', d);
      await vi.waitFor(() => expect(d.querySelector('.cover.drawn')).toBeTruthy());
      expect(calls('book_set_cover')[1]).toEqual({ book_id: b.id, path: null });
      expect(within(d).queryByRole('button', { name: 'Bỏ ảnh bìa' })).toBeNull();
    });

    it('bấm Hủy ở hộp chọn ảnh thì không đổi gì', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker');
      const d = await openEdit('Học Docker');
      await click('Chọn ảnh bìa', d);
      await act(async () => {});
      expect(calls('book_set_cover')).toHaveLength(0);
    });

    it('ảnh sai loại hoặc quá lớn thì hiện câu báo của Rust', async () => {
      const { st, addBook } = fakeRust();
      addBook('Học Docker');
      st.coverPick = 'D:\\Anh\\bia.gif';
      const message = 'Ảnh bìa phải là PNG, JPG hoặc WEBP, tối đa 10 MB.';
      st.fail.book_set_cover = { code: 'COVER_INVALID', message, details: null };
      const d = await openEdit('Học Docker');
      await click('Chọn ảnh bìa', d);
      expect((await within(d).findByRole('alert')).textContent).toBe(message);
    });
  });

  describe('Nhãn (US-07)', () => {
    async function openCreateWithName(title: string) {
      render(<App />);
      await screen.findByRole('heading', { name: 'Thư viện' });
      await click('Tạo Sách', screen.getByRole('navigation', { name: 'Thư viện' }));
      const d = await dialog();
      type(within(d).getByLabelText('Tên Sách'), title);
      return d;
    }
    const chips = (d: HTMLElement) => [...d.querySelectorAll('.tag-chip')].map((c) => c.textContent);
    const enter = (el: HTMLElement) => fireEvent.keyDown(el, { key: 'Enter' });

    it('gõ thì gợi ý Nhãn đã có, kể cả khi gõ không dấu; bấm gợi ý để thêm', async () => {
      const { addBook } = fakeRust();
      addBook('IELTS', { tags: ['Học', 'Công việc'] });
      const d = await openCreateWithName('Học Docker');
      type(within(d).getByLabelText('Nhãn'), 'hoc');
      const suggest = within(d).getByRole('group', { name: 'Nhãn đã có' });
      expect(within(suggest).getAllByRole('button').map((b) => b.textContent)).toEqual(['Học1 Sách']);
      fireEvent.click(within(suggest).getByRole('button'));
      expect(chips(d)).toEqual(['Học']);
    });

    it('Enter thêm Nhãn mới; gõ khác hoa thường thì dùng lại Nhãn cũ', async () => {
      const { addBook } = fakeRust();
      addBook('IELTS', { tags: ['Học'] });
      const d = await openCreateWithName('Học Docker');
      const input = within(d).getByLabelText('Nhãn');
      type(input, 'học');
      enter(input);
      type(input, 'Công việc');
      enter(input);
      type(input, 'HỌC');
      enter(input);
      expect(chips(d)).toEqual(['Học', 'Công việc']);
      await click('Tạo', d);
      await screen.findByRole('heading', { level: 1, name: 'Học Docker' });
      expect(calls('book_create')[0].tags).toEqual(['Học', 'Công việc']);
    });

    it('Nhãn quá 30 ký tự thì báo, đủ 10 Nhãn thì ô nhập tắt', async () => {
      fakeRust();
      const d = await openCreateWithName('Học Docker');
      const input = within(d).getByLabelText<HTMLInputElement>('Nhãn');
      type(input, 'đ'.repeat(31));
      enter(input);
      expect(within(d).getByRole('alert').textContent).toBe('Nhãn phải có từ 1 đến 30 ký tự.');
      expect(chips(d)).toEqual([]);
      for (let i = 1; i <= 10; i++) {
        type(input, `Nhãn ${i}`);
        enter(input);
      }
      expect(chips(d)).toHaveLength(10);
      expect(input.disabled).toBe(true);
      fireEvent.click(within(d).getByRole('button', { name: 'Gỡ Nhãn Nhãn 3' }));
      expect(input.disabled).toBe(false);
    });

    it('bấm một Nhãn thì chỉ hiện Sách có Nhãn đó, bấm lần nữa thì bỏ lọc', async () => {
      const { st, addBook } = fakeRust();
      addBook('Học Docker', { tags: ['Học'] });
      addBook('Hợp đồng', { tags: ['Công việc'] });
      render(<App />);
      const filter = await screen.findByRole('navigation', { name: 'Lọc theo Nhãn' });
      const hoc = await button('Học', filter);
      fireEvent.click(hoc);
      await vi.waitFor(async () => expect(await cardTitles()).toEqual(['Học Docker', 'Tạo Sách']));
      expect(hoc.getAttribute('aria-pressed')).toBe('true');
      expect(calls('books_list').at(-1)).toEqual({ tag_id: st.tags.find((t) => t.name === 'Học')!.id });

      fireEvent.click(hoc);
      await vi.waitFor(async () => expect(await cardTitles()).toHaveLength(3));
      expect(hoc.getAttribute('aria-pressed')).toBe('false');
    });

    it('đổi tên Nhãn thì Sách đổi theo; đổi thành tên đã có thì báo', async () => {
      const { st, addBook } = fakeRust();
      addBook('Học Docker', { tags: ['Hoc', 'Công việc'] });
      render(<App />);
      await click('Thao tác với Thư viện');
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Sửa Nhãn' }));
      const d = await dialog();
      const field = await within(d).findByLabelText('Tên Nhãn Hoc');
      type(field, 'Học');
      fireEvent.blur(field);
      await vi.waitFor(() => expect(calls('tag_rename')).toHaveLength(1));
      expect(calls('tag_rename')[0]).toMatchObject({ name: 'Học' });
      await vi.waitFor(async () => expect((await grid()).textContent).toContain('Học'));

      const message = 'Đã có Nhãn này.';
      st.fail.tag_rename = { code: 'TAG_EXISTS', message, details: null };
      const again = await within(d).findByLabelText<HTMLInputElement>('Tên Nhãn Học');
      type(again, 'công việc');
      fireEvent.blur(again);
      expect((await within(d).findByRole('alert')).textContent).toBe(message);
      await vi.waitFor(() =>
        expect(within(d).getByLabelText<HTMLInputElement>('Tên Nhãn Học').value).toBe('Học'),
      );
    });

    it('xóa Nhãn hỏi lại, rồi chỉ gỡ Nhãn, Sách giữ nguyên', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker', { tags: ['Học'] });
      render(<App />);
      await screen.findByRole('navigation', { name: 'Lọc theo Nhãn' });
      await click('Thao tác với Thư viện');
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Sửa Nhãn' }));
      const d = await dialog();
      await click('Xóa Nhãn Học', d);
      expect(d.textContent).toContain('Sách giữ nguyên');
      await click('Xóa', d);
      await vi.waitFor(() => expect(calls('tag_delete')).toHaveLength(1));
      expect(await within(d).findByText('Chưa có Nhãn nào.')).toBeTruthy();
      await vi.waitFor(async () => expect(await cardTitles()).toEqual(['Học Docker', 'Tạo Sách']));
    });
  });

  describe('Tạo, đổi tên và xếp thứ tự Mục (US-08)', () => {
    async function openArrange(title: string) {
      render(<App />);
      await openBook(title);
      await click('Thao tác với Sách');
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Sắp xếp Mục lục' }));
      await screen.findByRole('heading', { level: 1, name: 'Sắp xếp Mục lục' });
      return screen.getByRole('list', { name: 'Các Mục' });
    }
    const names = (list: HTMLElement) =>
      within(list)
        .getAllByRole('textbox', { name: /^Tên Mục/ })
        .map((i) => (i as HTMLInputElement).value);

    /** Kéo chấm của dòng `from` rồi thả lên nửa trên của `to`. Có `end` thì bấm phím đó trước khi thả. */
    const drag = (from: Element, to: Element, end?: 'Escape') => {
      document.elementFromPoint = () => to;
      fireEvent.pointerDown(from.querySelector('.grip')!, { button: 0, clientX: 0, clientY: 0 });
      // Trong happy-dom dòng nào cũng cao 0 px ở vị trí 0, nên y âm là nửa trên.
      fireEvent.pointerMove(window, { clientX: 20, clientY: -1 });
      if (end) fireEvent.keyDown(window, { key: end });
      fireEvent.pointerUp(window, { clientX: 20, clientY: -1 });
    };

    it('thêm Mục vào cuối; tên trống thì nút Thêm Mục tắt', async () => {
      const { addBook } = fakeRust();
      const b = addBook('Học Docker');
      const list = await openArrange('Học Docker');
      const add = await button('Thêm Mục');
      expect(add.disabled).toBe(true);
      type(screen.getByLabelText('Tên Mục mới'), '   ');
      expect(add.disabled).toBe(true);
      type(screen.getByLabelText('Tên Mục mới'), 'Nâng cao');
      fireEvent.click(add);
      await vi.waitFor(() => expect(names(list)).toEqual(['Nội dung', 'Nâng cao']));
      expect(calls('section_create')).toEqual([{ book_id: b.id, title: 'Nâng cao' }]);
      expect(screen.getByLabelText<HTMLInputElement>('Tên Mục mới').value).toBe('');
    });

    it('đổi tên Mục ngay tại chỗ', async () => {
      const { addBook } = fakeRust();
      const b = addBook('Học Docker');
      const list = await openArrange('Học Docker');
      const field = within(list).getByLabelText('Tên Mục 1');
      type(field, 'Cơ bản');
      fireEvent.keyDown(field, { key: 'Enter' });
      fireEvent.blur(field);
      await vi.waitFor(() => expect(names(list)).toEqual(['Cơ bản']));
      expect(calls('section_rename')).toEqual([{ section_id: b.sections[0].id, title: 'Cơ bản' }]);
    });

    it('nút Lên, Xuống đổi thứ tự', async () => {
      const { addBook } = fakeRust();
      const b = addBook('Học Docker', { sections: ['Một', 'Hai', 'Ba'] });
      const [one, two, three] = b.sections.map((s) => s.id);
      const list = await openArrange('Học Docker');
      expect((await button('Đưa Mục Một lên', list)).disabled).toBe(true);
      expect((await button('Đưa Mục Ba xuống', list)).disabled).toBe(true);

      await click('Đưa Mục Ba lên', list);
      await vi.waitFor(() => expect(names(list)).toEqual(['Một', 'Ba', 'Hai']));
      expect(calls('sections_reorder')[0]).toEqual({ book_id: b.id, section_ids: [one, three, two] });

      await click('Đưa Mục Một xuống', list);
      await vi.waitFor(() => expect(names(list)).toEqual(['Ba', 'Một', 'Hai']));
    });

    it('kéo thả để đổi thứ tự', async () => {
      const { addBook } = fakeRust();
      const b = addBook('Học Docker', { sections: ['Một', 'Hai', 'Ba'] });
      const [one, two, three] = b.sections.map((s) => s.id);
      const list = await openArrange('Học Docker');
      const rows = within(list).getAllByRole('listitem');
      drag(rows[0], rows[2]);
      await vi.waitFor(() => expect(names(list)).toEqual(['Hai', 'Ba', 'Một']));
      expect(calls('sections_reorder')[0]).toEqual({ book_id: b.id, section_ids: [two, three, one] });
    });

    describe('Tài liệu (US-25, US-26)', () => {
      const setUp = async () => {
        const fake = fakeRust();
        const b = fake.addBook('Học Docker', { sections: ['Một', 'Hai'], docs: ['done', 'unread', 'unread'] });
        const other = fake.addBook('Học Go', { sections: ['Cơ bản', 'Nâng cao'] });
        b.sections[0].docs.forEach((d, i) => (d.title = 'abc'[i]));
        const ids = b.sections[0].docs.map((d) => d.id);
        const list = await openArrange('Học Docker');
        /** Tên các Tài liệu của một Mục, nối liền. */
        const docs = (section: string) => {
          const box = within(list).queryByRole('list', { name: `Tài liệu trong Mục ${section}` });
          return box ? within(box).getAllByRole('textbox').map((i) => (i as HTMLInputElement).value).join('') : '';
        };
        const field = (title: string) => within(list).getByRole('textbox', { name: `Tên Tài liệu ${title}` });
        return { ...fake, b, other, ids, list, docs, field, row: (title: string) => field(title).closest('li')! };
      };

      it('đổi tên tại chỗ; Esc thì bỏ; không đổi được thì báo và hiện lại tên cũ', async () => {
        const { st, ids, docs, field } = await setUp();
        type(field('a'), 'x');
        fireEvent.keyDown(field('a'), { key: 'Escape' });
        fireEvent.blur(field('a'));
        expect(calls('document_rename')).toEqual([]);
        type(field('a'), 'Mở đầu');
        fireEvent.blur(field('a'));
        await vi.waitFor(() => expect(docs('Một')).toBe('Mở đầubc'));
        expect(calls('document_rename')).toEqual([{ document_id: ids[0], title: 'Mở đầu' }]);

        st.fail.document_rename = { code: 'VALIDATION_ERROR', message: 'Tên phải có từ 1 đến 200 ký tự.', details: null };
        type(field('b'), ' ');
        fireEvent.blur(field('b'));
        expect(await screen.findByText('Tên phải có từ 1 đến 200 ký tự.')).toBeTruthy();
        await vi.waitFor(() => expect(docs('Một')).toBe('Mở đầubc'));
      });

      it('nút Lên, Xuống đổi thứ tự trong Mục', async () => {
        const { ids, b, list, docs } = await setUp();
        expect((await button('Đưa a lên', list)).disabled).toBe(true);
        expect((await button('Đưa c xuống', list)).disabled).toBe(true);
        await click('Đưa c lên', list);
        await vi.waitFor(() => expect(docs('Một')).toBe('acb'));
        await click('Đưa a xuống', list);
        await vi.waitFor(() => expect(docs('Một')).toBe('cab'));
        await click('Đưa a xuống', list);
        await vi.waitFor(() => expect(docs('Một')).toBe('cba'));
        const section_id = b.sections[0].id;
        expect(calls('documents_move')).toEqual([
          { document_ids: [ids[2]], section_id, before_id: ids[1] },
          { document_ids: [ids[0]], section_id, before_id: ids[1] },
          { document_ids: [ids[0]], section_id, before_id: null },
        ]);
      });

      it('kéo tới đúng chỗ thả, kể cả sang Mục trống; thả lại chỗ cũ hay bấm Esc thì không ghi', async () => {
        const { ids, b, list, docs, row } = await setUp();
        drag(row('c'), row('a'));
        await vi.waitFor(() => expect(docs('Một')).toBe('cab'));
        drag(row('a'), row('a'));
        drag(row('a'), row('c'), 'Escape');
        drag(row('a'), within(list).getByRole('textbox', { name: 'Tên Mục 2' }).closest('li')!);
        await vi.waitFor(() => expect([docs('Một'), docs('Hai')]).toEqual(['cb', 'a']));
        expect(calls('documents_move')).toEqual([
          { document_ids: [ids[2]], section_id: b.sections[0].id, before_id: ids[0] },
          { document_ids: [ids[0]], section_id: b.sections[1].id, before_id: null },
        ]);
      });

      it('chọn nhiều rồi Chuyển tới Mục của Sách khác, giữ thứ tự Mục lục', async () => {
        const { ids, other, list, docs } = await setUp();
        fireEvent.click(within(list).getByRole('checkbox', { name: 'Chọn c' }));
        fireEvent.click(within(list).getByRole('checkbox', { name: 'Chọn a' }));
        await click('Chuyển tới…');
        const d = await dialog();
        expect(within(d).getByRole('heading').textContent).toBe('Chuyển 2 Tài liệu tới');
        await within(d).findByRole('option', { name: 'Học Go' });
        fireEvent.change(within(d).getByLabelText('Sách'), { target: { value: String(other.id) } });
        await within(d).findByRole('option', { name: 'Nâng cao' });
        fireEvent.change(within(d).getByLabelText('Mục'), { target: { value: String(other.sections[1].id) } });
        await click('Chuyển', d);
        expect((await screen.findByText(/^Đã chuyển/)).textContent).toBe('Đã chuyển 2 Tài liệu tới Học Go › Nâng cao.');
        expect(calls('documents_move')).toEqual([{ document_ids: [ids[0], ids[2]], section_id: other.sections[1].id, before_id: null }]);
        expect(docs('Một')).toBe('b');
        expect(screen.queryByRole('group', { name: 'Tài liệu đã chọn' })).toBeNull();
      });
    });

    it('chỉ còn một Mục thì nút Xóa Mục tắt', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker');
      const list = await openArrange('Học Docker');
      expect((await button('Xóa Mục Nội dung', list)).disabled).toBe(true);
    });

    it('xóa Mục hỏi lại rồi đưa Mục vào Thùng rác, Hoàn tác được ngay', async () => {
      const { addBook } = fakeRust();
      const b = addBook('Học Docker', { sections: ['Cơ bản', 'Nâng cao'] });
      const advanced = b.sections[1].id;
      const list = await openArrange('Học Docker');
      await click('Xóa Mục Nâng cao', list);
      const d = await dialog();
      expect(within(d).getByRole('heading').textContent).toBe('Xóa Mục Nâng cao?');
      expect(d.textContent).toContain('Thùng rác');
      await click('Xóa', d);
      await vi.waitFor(() => expect(names(list)).toEqual(['Cơ bản']));
      expect(calls('section_delete')).toEqual([{ section_id: advanced }]);
      expect((await button('Xóa Mục Cơ bản', list)).disabled).toBe(true);
      await click('Hoàn tác');
      await vi.waitFor(() => expect(names(list)).toEqual(['Cơ bản', 'Nâng cao']));
    });

    it('bấm Xong thì về Sách, Mục lục theo thứ tự mới; Mục trống ghi Chưa có Tài liệu', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker', { sections: ['Một', 'Hai'], docs: ['done', 'unread'] });
      const list = await openArrange('Học Docker');
      await click('Đưa Mục Hai lên', list);
      await vi.waitFor(() => expect(names(list)).toEqual(['Hai', 'Một']));
      await click('Xong');
      await screen.findByRole('heading', { level: 1, name: 'Học Docker' });
      const parts = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));
      expect(parts).toEqual(['Mục Hai', 'Mục Một']);
      expect(screen.getByRole('region', { name: 'Mục Hai' }).textContent).toContain('Chưa có Tài liệu');
      expect(screen.getByRole('region', { name: 'Mục Một' }).textContent).toContain('1/2 đã đọc');
    });
  });

  describe('Xuất sách (US-32)', () => {
    const exportIt = async () => {
      await click('Thao tác với Sách');
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Xuất sách…' }));
    };
    async function start(result: (a: Args) => unknown, docs: ReadStatus[] = ['done', 'unread']) {
      const { st, handlers, addBook } = fakeRust();
      const b = addBook('Học Docker', { docs });
      handlers.folder_pick = () => 'E:\Ra';
      handlers.book_export = result;
      render(<App />);
      await openBook('Học Docker');
      return { st, handlers, b };
    }

    it('chọn nơi lưu, hiện tiến độ, xong thì báo folder; đang xuất thì không xuất thêm', async () => {
      const { st, b } = await start(() => ({ folder: 'E:\Ra\Học Docker (2)', document_count: 2, damaged: [] }));
      st.hold = 'book_export';
      await exportIt();
      expect((await screen.findByRole('status')).textContent).toBe('Đang xuất Học Docker: 0/2 file');
      await click('Thao tác với Sách');
      expect((await screen.findByRole<HTMLButtonElement>('menuitem', { name: 'Xuất sách…' })).disabled).toBe(true);
      await act(async () => st.release());
      await screen.findByText('Đã xuất 2 Tài liệu vào E:\Ra\Học Docker (2).');
      expect(screen.queryByRole('status')).toBeNull();
      expect(calls('book_export')).toEqual([{ book_id: b.id, folder: 'E:\Ra' }]);
    });

    it('bấm Hủy ở hộp chọn thư mục thì không làm gì', async () => {
      const { handlers } = await start(() => null);
      handlers.folder_pick = () => null;
      await exportIt();
      await vi.waitFor(() => expect(calls('folder_pick')).toHaveLength(1));
      expect(calls('book_export')).toEqual([]);
      expect(document.querySelector('.toast')).toBeNull();
    });

    it('File gốc hỏng thì ghi tên Tài liệu bị thiếu; không đủ chỗ thì báo lý do', async () => {
      const { st } = await start(() => ({ folder: 'E:\Ra\Học Docker', document_count: 1, damaged: ['Volume'] }));
      await exportIt();
      await screen.findByText(/^Đã xuất 1 Tài liệu .* Thiếu Volume, vì File gốc bị hỏng\. Hãy khôi phục từ backup\.$/);
      st.fail.book_export = { code: 'DISK_LOW', message: 'Không đủ chỗ. Cần 90 MB, còn 12 MB.', details: null };
      await exportIt();
      await screen.findByText('Không đủ chỗ. Cần 90 MB, còn 12 MB.');
    });

    it('Sách chưa có Tài liệu thì nút tắt', async () => {
      await start(() => null, []);
      await click('Thao tác với Sách');
      expect((await screen.findByRole<HTMLButtonElement>('menuitem', { name: 'Xuất sách…' })).disabled).toBe(true);
    });
  });

  describe('Thùng rác (US-28, US-29, US-30)', () => {
    const side = () => screen.getByRole('navigation', { name: 'Thư viện' });
    const lines = () => [...document.querySelectorAll('.trash > li b')].map((b) => b.textContent);
    const toast = async (text: string) => {
      const span = await screen.findByText(text, { selector: '.toast span' });
      return span.closest<HTMLElement>('.toast')!;
    };
    async function openTrash() {
      // App vừa mở còn vẽ lại cột trái một lần.
      await vi.waitFor(() => fireEvent.click(within(side()).getByRole('button', { name: 'Thùng rác' })));
      await screen.findByRole('heading', { level: 1, name: 'Thùng rác' });
    }
    const deleteBook = async () => {
      await click('Thao tác với Sách');
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Xóa Sách' }));
    };

    it('câu báo có nút Khôi phục tự ẩn sau 10 giây, đang rê chuột vào thì ở lại', async () => {
      const { addBook } = fakeRust();
      addBook('Một');
      addBook('Hai');
      render(<App />);
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        await openBook('Một');
        await deleteBook();
        await toast('Đã chuyển vào Thùng rác.');
        await act(() => vi.advanceTimersByTimeAsync(9000));
        expect(document.querySelector('.toast')).toBeTruthy();
        await act(() => vi.advanceTimersByTimeAsync(2000));
        expect(document.querySelector('.toast')).toBeNull();

        await openBook('Hai');
        await deleteBook();
        fireEvent.pointerEnter(await toast('Đã chuyển vào Thùng rác.'));
        await act(() => vi.advanceTimersByTimeAsync(20_000));
        expect(document.querySelector('.toast')).toBeTruthy();
      } finally {
        vi.useRealTimers();
      }
    });

    it('xóa Sách có Tài liệu thì hỏi trước, về màn hình chính, Hoàn tác được ngay rồi Mở', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker', { docs: ['done', 'unread'] });
      render(<App />);
      await openBook('Học Docker');
      await deleteBook();
      const d = await dialog();
      expect(within(d).getByRole('heading').textContent).toBe('Xóa Sách Học Docker và 2 Tài liệu?');
      expect(calls('book_delete')).toEqual([]);
      await click('Xóa', d);
      const done = await toast('Đã chuyển vào Thùng rác.');
      await vi.waitFor(() => expect(within(side()).queryByRole('button', { name: 'Học Docker' })).toBeNull());
      await click('Hoàn tác', done);
      await click('Mở', await toast('Đã khôi phục Sách Học Docker.'));
      expect(await screen.findByRole('heading', { level: 1, name: 'Học Docker' })).toBeTruthy();
      expect(document.querySelector('.toast')).toBeNull();
    });

    it('Ctrl + Z hoàn tác lần xóa, kể cả khi đã sang màn hình khác; đang gõ trong một ô thì không', async () => {
      const { addBook } = fakeRust();
      addBook('Học Docker', { docs: ['done', 'unread'] });
      render(<App />);
      await openBook('Học Docker');
      await click('Thao tác với Sách');
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Sắp xếp Mục lục' }));
      await click('Xóa Tài liệu 2');
      await toast('Đã chuyển vào Thùng rác.');
      const undo = { key: 'z', ctrlKey: true };
      expect(fireEvent.keyDown(screen.getByRole('textbox', { name: 'Tên Tài liệu Tài liệu 1' }), undo)).toBe(true);
      expect(calls('trash_restore')).toEqual([]);
      await click('Xong');
      await screen.findByRole('heading', { level: 1, name: 'Học Docker' });
      await toast('Đã chuyển vào Thùng rác.');
      expect(fireEvent.keyDown(document.body, undo)).toBe(false);
      await toast('Đã khôi phục vào Học Docker › Nội dung.');
      expect(calls('trash_restore')).toHaveLength(1);
      // Không còn gì để hoàn tác thì phím này không làm gì.
      expect(fireEvent.keyDown(document.body, undo)).toBe(true);
      expect(calls('trash_restore')).toHaveLength(1);
    });

    it('xóa Sách không có Tài liệu thì làm ngay', async () => {
      const { addBook } = fakeRust();
      const b = addBook('Trống');
      render(<App />);
      await openBook('Trống');
      await deleteBook();
      await toast('Đã chuyển vào Thùng rác.');
      expect(calls('book_delete')).toEqual([{ book_id: b.id }]);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('xóa Tài liệu trong Sắp xếp Mục lục: một cái hay nhiều cái đã chọn, làm ngay, một lượt một dòng', async () => {
      const { addBook } = fakeRust();
      const b = addBook('Học Docker', { docs: ['done', 'unread', 'unread'] });
      const ids = b.sections[0].docs.map((d) => d.id);
      render(<App />);
      await openBook('Học Docker');
      await click('Thao tác với Sách');
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Sắp xếp Mục lục' }));
      const docs = () => screen.queryAllByRole('textbox', { name: /^Tên Tài liệu/ }).map((i) => (i as HTMLInputElement).value);
      await click('Xóa Tài liệu 2');
      await toast('Đã chuyển vào Thùng rác.');
      expect(docs()).toEqual(['Tài liệu 1', 'Tài liệu 3']);
      await click('Hoàn tác', await toast('Đã chuyển vào Thùng rác.'));
      await toast('Đã khôi phục vào Học Docker › Nội dung.');
      await vi.waitFor(() => expect(docs()).toEqual(['Tài liệu 1', 'Tài liệu 2', 'Tài liệu 3']));

      fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn Tài liệu 1' }));
      fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn Tài liệu 3' }));
      await click('Xóa', screen.getByRole('group', { name: 'Tài liệu đã chọn' }));
      await toast('Đã chuyển 2 Tài liệu vào Thùng rác.');
      expect(calls('documents_delete')).toEqual([{ document_ids: [ids[1]] }, { document_ids: [ids[0], ids[2]] }]);
      await openTrash();
      expect(lines()).toEqual(['Tài liệu 1 và 1 Tài liệu khác']);
    });

    it('mỗi lượt xóa một dòng: tên, chỗ cũ, ngày xóa, còn mấy ngày; Bản cũ gom theo Tài liệu', async () => {
      const { trash } = fakeRust();
      const nowhere = () => ({ book_id: 1, section_id: null, document_id: null, place: '', lost_bookmarks: 0 });
      const version = (n: number): OldVersion => ({
        revision_id: n, trash_id: n, kind: 'md', file_name: `ban ${n}.md`, size_bytes: 2048, reason: 'edited',
        replaced_at: new Date(2026, 11, n, 9, 5).toISOString(), expires_at: new Date(Date.now() + (n - 0.5) * 86_400_000).toISOString(),
      });
      trash({ kind: 'revision', label: 'Cài đặt', place: 'Học Docker › Cơ bản', trash_ids: [3, 2], versions: [version(3), version(2)] }, nowhere);
      trash({ kind: 'section', label: 'Nâng cao', place: 'Học Docker', document_count: 4, partial: true }, nowhere);
      trash({ kind: 'book', label: 'Học Docker', document_count: 12, deleted_at: new Date(2026, 11, 24, 8, 30).toISOString() }, nowhere);
      render(<App />);
      await openTrash();
      expect(await vi.waitFor(() => (expect(lines()).toHaveLength(3), lines()))).toEqual([
        'Sách Học Docker, 12 Tài liệu',
        'Phần còn lại của Mục Nâng cao, 4 Tài liệu',
        'Bản cũ của Cài đặt, 2 bản',
      ]);
      const text = [...document.querySelectorAll('.trash > li')].map((li) => li.querySelector('small')!.textContent);
      expect(text[0]).toBe('Xóa lúc 08:30, 24/12/2026. Còn 30 ngày thì xóa hẳn.');
      expect(text[1]).toContain('Học Docker. Xóa lúc');

      await click('Xem các bản: Bản cũ của Cài đặt, 2 bản');
      const list = await screen.findByRole('list', { name: 'Bản cũ của Cài đặt, 2 bản' });
      expect(list.textContent).toContain('ban 2.md, 2 KB. Còn 2 ngày thì xóa hẳn.');
      await click('Khôi phục bản bị thay lúc 09:05, 2/12/2026', list);
      await vi.waitFor(() => expect(calls('trash_restore')).toEqual([{ trash_id: 2, document_id: null }]));
    });

    it('Xóa hẳn và Dọn sạch luôn hỏi lại, ghi số Tài liệu và dung lượng, chỉ xóa đúng những dòng đã hỏi', async () => {
      const { st, addBook, trash } = fakeRust();
      addBook('Học Docker', { docs: ['done', 'unread'] });
      render(<App />);
      await openBook('Học Docker');
      await deleteBook();
      await click('Xóa', await dialog());
      await toast('Đã chuyển vào Thùng rác.');
      const nowhere = () => ({ book_id: 1, section_id: 1, document_id: 1, place: '', lost_bookmarks: 0 });
      const other = trash({ kind: 'document', label: 'Lẻ', place: 'A › B' }, nowhere);
      await openTrash();
      await click('Xóa hẳn Lẻ');
      let d = await dialog();
      expect(within(d).getByRole('heading').textContent).toBe('Xóa hẳn 1 Tài liệu, 1 MB?');
      expect(d.textContent).toContain('Không lấy lại được trong app.');
      await click('Hủy', d);
      expect(calls('trash_purge')).toEqual([]);

      await click('Dọn sạch Thùng rác');
      d = await dialog();
      expect(within(d).getByRole('heading').textContent).toBe('Xóa hẳn 3 Tài liệu, 2 MB?');
      // Trong lúc đang hỏi, một Bản cũ mới vào Thùng rác.
      const late = trash({ kind: 'document', label: 'Vào sau', place: 'A › B' }, nowhere);
      await click('Xóa hẳn', d);
      await toast('Đã xóa hẳn. Lấy lại được 2 MB.');
      expect(calls('trash_purge')[0].trash_ids).toContain(other);
      expect(st.trash.map((t) => t.line.trash_ids[0])).toEqual([late]);
      await vi.waitFor(() => expect(lines()).toEqual(['Vào sau']));
    });

    it('dòng không còn thì báo và đọc lại; trống thì không có nút Dọn sạch', async () => {
      const { st, trash } = fakeRust();
      trash({ kind: 'document', label: 'Lẻ', place: 'A › B' }, () => ({ book_id: 1, section_id: 1, document_id: 1, place: '', lost_bookmarks: 0 }));
      render(<App />);
      await openTrash();
      await button('Khôi phục Lẻ');
      st.trash = [];
      await click('Khôi phục Lẻ');
      expect((await screen.findByRole('alert')).textContent).toBe('Không còn mục này trong Thùng rác.');
      expect(await screen.findByText(/Thùng rác đang trống/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Dọn sạch Thùng rác' })).toBeNull();
    });
  });
});
