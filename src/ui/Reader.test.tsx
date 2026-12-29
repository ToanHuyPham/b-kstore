import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { App } from './App';
import { asMarkdown } from './Highlights';
import { NO_WARNING } from './testBackup';
import type { BookDetail, Bookmark, DocKind, Highlight, OfficeApp, OldVersion, Position, ReadStatus, Settings, SheetInfo, ViewMode } from './commands';
import type { DocumentChanged } from './windowEvents';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  convertFileSrc: (_path: string, protocol: string) => `http://${protocol}.localhost/`,
}));
const invokeMock = vi.mocked(invoke);

const win = vi.hoisted(() => ({ close: null as null | (() => void), closed: 0, changed: null as null | ((e: unknown) => void) }));
vi.mock('./windowEvents', () => ({
  onJobProgress: () => () => {},
  onBackupDone: () => () => {},
  onDocumentChanged: (h: (e: unknown) => void) => {
    win.changed = h;
    return () => (win.changed = null);
  },
  onFileDrop: () => () => {},
  onCloseRequested: (h: () => void) => {
    win.close = h;
    return () => (win.close = null);
  },
  closeWindow: async () => void win.closed++,
}));

// Khung đọc thật cần trình duyệt thật: scripts/thu-man-hinh-doc.mjs kiểm trên Edge. Ở đây chỉ giữ lại các sự kiện.
type FrameProps = { html: string; title: string; fontSize: number; theme: string; onLink: (h: string) => void; onHover: (h: string | null) => void; onKeyDown: (e: KeyboardEvent) => void };
const frame = vi.hoisted(() => ({ props: null as unknown }));
vi.mock('./ReadingFrame', () => ({
  ReadingFrame: (p: FrameProps) => {
    frame.props = p;
    return <div data-testid="frame">{p.html}</div>;
  },
}));
const frameProps = () => frame.props as FrameProps;

/** PdfPages giả: vẽ thật cần trình duyệt thật, xem scripts/thu-doc-pdf.mjs. */
type Hooks = Record<'onDrawn' | 'onError', () => void> & {
  onCount: (pages: number) => void;
  onShown: (page: number, percent: number) => void;
  onMoved: (page: number, ratio: number) => void;
};
const pdf = vi.hoisted(() => ({ hooks: null as unknown, start: null as unknown, url: '', count: 60, went: [] as number[], selected: [] as unknown[], zooms: [] as unknown[], destroyed: 0 }));
vi.mock('./read/pdfPages', () => ({
  PdfPages: class {
    constructor(_box: unknown, _root: unknown, url: string, start: unknown, zoom: unknown, _finding: unknown, hooks: Hooks) {
      Object.assign(pdf, { hooks, start, url, went: [], zooms: [zoom] });
      hooks.onCount(pdf.count);
      hooks.onDrawn();
    }
    at = { page_no: 1, ratio: 0 };
    here() {
      return this.at;
    }
    goTo(page: number, ratio = 0) {
      pdf.went.push(page);
      this.at = { page_no: page, ratio };
    }
    setHighlights() {}
    setInk() {}
    setTool() {}
    paintInk() {}
    selected() {
      return pdf.selected;
    }
    setZoom(zoom: unknown) {
      if (zoom !== pdf.zooms.at(-1)) pdf.zooms.push(zoom);
    }
    destroy() {
      pdf.destroyed++;
    }
  },
}));

type Doc = { id: number; title: string; kind: DocKind; status: ReadStatus; position: Position; damaged?: boolean; has_text?: boolean; page_count?: number; sheets?: SheetInfo[]; modes?: ViewMode[]; view_mode?: ViewMode; revision?: number; olds?: OldVersion[]; office_app?: OfficeApp; office_session?: string | null; bookmarks?: Bookmark[]; highlights?: Highlight[]; image_pages?: number };
type Args = Record<string, unknown>;

/** Rust giả: một Sách, hai Mục có Tài liệu và một Mục trống ở giữa. */
function fakeRust() {
  const doc = (id: number, title: string, kind: DocKind): Doc => ({ id, title, kind, status: 'unread', position: {} });
  const st = {
    sections: [
      { id: 10, title: 'Cơ bản', docs: [doc(1, 'Tóm tắt', 'md'), doc(2, 'Sơ đồ', 'image')] },
      { id: 11, title: 'Trống', docs: [] as Doc[] },
      { id: 12, title: 'Nâng cao', docs: [doc(3, 'Truyện', 'audio')] },
    ],
    settings: { books_sort: 'recent', theme: 'system', font_size: 18, pdf_zoom: 'fit-page', play_rate: 1 } as Settings,
    last: null as number | null,
    /** File hộp chọn file trả về, và lỗi của `import_begin`, `import_commit`. */
    pick: [] as string[],
    same: false,
    offices: { word: true, excel: true, powerpoint: true } as Record<OfficeApp, boolean>,
    /** Lỗi của `office_take`. `busy` là file đang bị giữ. */
    take: null as null | 'busy' | { code: string; message: string; details: null },
    commitError: null as null | { code: string; message: string; details: null },
    lost: 0,
    marks: 0,
    dropped: null as null | [Doc, Bookmark],
  };
  const docs = () => st.sections.flatMap((s) => s.docs);
  let gone: Highlight | null = null;
  const marked = (id: unknown) => docs().find((d) => d.bookmarks?.some((b) => b.id === id))!;
  const find = (id: unknown) => docs().find((d) => d.id === id)!;
  const detail = (): BookDetail => ({
    id: 1,
    title: 'Học Docker',
    description: '',
    cover_hash: null,
    cover_color: '#1F4E79',
    tags: [],
    document_count: docs().length,
    done_count: docs().filter((d) => d.status === 'done').length,
    created_at: '2026-12-25T00:00:00.000Z',
    last_read_at: null,
    last_document_id: st.last,
    sections: st.sections.map((s) => ({
      id: s.id,
      title: s.title,
      documents: s.docs.map((d) => ({ id: d.id, title: d.title, status: d.status, kind: d.kind, page_count: null, has_text: d.has_text ?? false })),
    })),
  });
  const handlers: Record<string, (a: Args) => unknown> = {
    app_state: () => ({ screen: 'home', library_path: 'C:\\BokStorage' }),
    window_backdrop: () => 'mica',
    home_get: () => ({
      drafts: [],
      continue_reading: st.last && {
        document_id: st.last,
        document_title: find(st.last).title,
        book_id: 1,
        book_title: 'Học Docker',
        kind: find(st.last).kind,
        page_no: null,
        page_count: null,
        time_ms: find(st.last).position.time_ms ?? null,
      },
    }),
    backup_status: () => NO_WARNING,
    settings_get: () => st.settings,
    settings_update: (a) => (st.settings = { ...st.settings, ...(a.changes as Partial<Settings>) }),
    books_list: () => [detail()],
    book_get: detail,
    tags_list: () => [],
    document_open: (a) => {
      const all = docs();
      const i = all.findIndex((d) => d.id === a.document_id);
      const d = all[i];
      const old = a.revision_id ? d.olds!.find((o) => o.revision_id === a.revision_id)! : null;
      if (!d.damaged && !old) {
        st.last = d.id;
        if (d.status === 'unread') d.status = 'reading';
      }
      const near = (x?: Doc) => (x ? { id: x.id, title: x.title } : null);
      return {
        ...d,
        book_id: 1,
        book_title: 'Học Docker',
        section_title: 'Cơ bản',
        revision_id: old?.revision_id ?? d.revision ?? d.id + 80,
        kind: old?.kind ?? d.kind,
        position: old ? {} : d.position,
        old_version: old,
        bookmarks: old ? [] : (d.bookmarks ?? []),
        highlights: old ? [] : (d.highlights ?? []),
        image_pages: old ? 0 : (d.image_pages ?? 0),
        file_name: `${d.title}.${d.kind}`,
        page_count: d.page_count ?? null,
        size_bytes: 1536,
        added_at: '2026-12-25T00:00:00.000Z',
        previous: near(all[i - 1]),
        next: near(all[i + 1]),
        damaged: d.damaged ?? false,
        sheets: d.sheets ?? [],
        modes: d.modes ?? [],
        view_mode: d.view_mode ?? d.modes?.[0] ?? null,
      };
    },
    sheet_rows: (a) =>
      Array.from({ length: Math.min(a.count as number, 3) }, (_, i) => [
        [0, `S${a.sheet} dòng ${(a.from as number) + i + 1}`, false],
        [2, '1.234,5', true],
      ]),
    reading_save: (a) => {
      const d = find(a.document_id);
      if (a.position) d.position = a.position as Position;
      if (a.finished) d.status = 'done';
      return d.status;
    },
    strokes_list: () => [],
    highlight_add: (a) => {
      const d = find(a.document_id);
      const h: Highlight = { id: 700 + (d.highlights?.length ?? 0), position: a.position as Position, quote: a.quote as string, color: a.color as Highlight['color'], note: '', is_lost: false };
      d.highlights = [...(d.highlights ?? []), h];
      return { id: h.id, highlights: d.highlights };
    },
    highlight_delete: (a) => {
      const d = docs().find((x) => x.highlights?.some((h) => h.id === a.highlight_id))!;
      gone = d.highlights!.find((h) => h.id === a.highlight_id)!;
      return (d.highlights = d.highlights!.filter((h) => h !== gone));
    },
    highlight_restore: () => (find(1).highlights = [...find(1).highlights!, gone!]),
    book_highlights: () => docs().filter((d) => d.highlights?.length).map((d) => ({ document_id: d.id, title: d.title, section_title: 'Cơ bản', kind: d.kind, highlights: d.highlights })),
    bookmark_add: (a) => {
      const d = find(a.document_id);
      const b = { id: ++st.marks, position: a.position as Position, quote: '', note: '', is_lost: false };
      d.bookmarks = [...(d.bookmarks ?? []), b];
      return { id: b.id, bookmarks: d.bookmarks };
    },
    bookmark_update: (a) => {
      const d = marked(a.bookmark_id);
      return (d.bookmarks = d.bookmarks!.map((b) => (b.id === a.bookmark_id ? { ...b, note: a.note as string } : b)));
    },
    bookmark_delete: (a) => {
      const d = marked(a.bookmark_id);
      st.dropped = [d, d.bookmarks!.find((b) => b.id === a.bookmark_id)!];
      return (d.bookmarks = d.bookmarks!.filter((b) => b.id !== a.bookmark_id));
    },
    bookmark_restore: () => {
      const [d, b] = st.dropped!;
      return (d.bookmarks = [...d.bookmarks!, b]);
    },
    reading_set_view: (a) => {
      find(a.document_id).view_mode = a.mode as ViewMode;
      return null;
    },
    reading_set_status: (a) => (find(a.document_id).status = a.status as ReadStatus),
    revisions_list: (a) => find(a.document_id).olds ?? [],
    documents_delete: (a) => {
      const [gone] = a.document_ids as number[];
      st.sections.forEach((s) => (s.docs = s.docs.filter((d) => d.id !== gone)));
      return 44;
    },
    trash_restore: (a) => {
      const d = docs().find((x) => x.olds?.some((o) => o.trash_id === a.trash_id))!;
      const back = d.olds!.find((o) => o.trash_id === a.trash_id)!;
      const now = oldVersion(d.revision ?? d.id + 80, 'restored', d.kind);
      d.olds = [now, ...d.olds!.filter((o) => o !== back)];
      Object.assign(d, { revision: back.revision_id, kind: back.kind, position: {} });
      return { book_id: 1, section_id: 10, document_id: d.id, place: 'Học Docker › Cơ bản', lost_bookmarks: st.lost };
    },
    import_pick: () => st.pick,
    import_begin: (a) => {
      const file_name = (a.paths as string[])[0].split('\\').pop()!;
      const item = { item_id: 'i1', file_name, kind: 'md', state: 'ready', found_in: null, in_trash: null, error: null };
      const error = { code: 'SAME_FILE', message: 'File này giống hệt bản đang dùng.', details: null };
      return { items: [st.same ? { ...item, item_id: null, kind: null, state: 'rejected', error } : item] };
    },
    office_status: () => st.offices,
    edit_begin: (a) => {
      const d = find(a.document_id);
      d.office_session = 'o1';
      return { app: d.office_app, session_id: 'o1' };
    },
    edit_discard: () => {
      for (const d of docs()) d.office_session = null;
      return null;
    },
    office_take: () => {
      if (st.take === 'busy') return null;
      const item = { item_id: 'i9', file_name: 'so.xlsx', kind: 'sheet', state: 'ready', found_in: null, in_trash: null, error: null };
      return st.take ? { ...item, item_id: null, kind: null, state: 'rejected', error: st.take } : item;
    },
    import_layout: () => ({ ready: true, note: null }),
    import_commit: (a) => {
      if (st.commitError) throw st.commitError;
      if (a.item_id === 'i9') {
        find(1).revision = 600;
        return { document: { id: 1 }, lost_bookmarks: st.lost, missing_images: [] };
      }
      const d = find((calls('import_begin').at(-1)!.target as { document_id: number }).document_id);
      d.olds = [oldVersion(d.revision ?? d.id + 80, 'replaced', d.kind), ...(d.olds ?? [])];
      Object.assign(d, { revision: 500, kind: 'md', position: {} });
      return { document: { id: d.id }, lost_bookmarks: st.lost, missing_images: [] };
    },
    import_cancel: () => null,
    link_open: (a) => {
      if (!/^(https?|mailto):/.test(a.url as string)) {
        throw { code: 'LINK_BLOCKED', message: 'Link này không mở được.', details: null };
      }
      return null;
    },
  };
  invokeMock.mockImplementation(async (command, args) => {
    const h = handlers[command];
    if (!h) throw new Error(`thiếu command giả ${command}`);
    return h((args ?? {}) as Args);
  });
  vi.stubGlobal('fetch', async () => new Response('Bản đọc', { status: 200 }));
  return { st, find, handlers };
}

const oldVersion = (revision_id: number, reason: OldVersion['reason'], kind: DocKind = 'md'): OldVersion => ({
  revision_id,
  trash_id: revision_id + 1000,
  kind,
  file_name: `ban ${revision_id}.${kind}`,
  size_bytes: 2048,
  reason,
  replaced_at: new Date(2026, 11, 25, 14, 3).toISOString(),
  expires_at: new Date(Date.now() + 11.5 * 86_400_000).toISOString(),
});

const calls = (command: string) => invokeMock.mock.calls.filter(([c]) => c === command).map(([, a]) => a as Args);
const side = () => screen.getByRole('navigation', { name: 'Thư viện' });
const crumb = () => screen.getByRole('navigation', { name: 'Đang ở' }).textContent;
/** Việc ít dùng nằm trong nút ⋯, chưa mở thì mở ra. */
const rare = (name: string) => {
  if (!screen.queryByRole('menu')) fireEvent.click(screen.getByRole('button', { name: 'Bản cũ, Thay file, Lưu file gốc, Xóa' }));
  return screen.getByRole('menuitem', { name });
};
const ends = async () => within(await screen.findByRole('navigation', { name: 'Tài liệu trước và sau' }));
const key = (k: string) => act(async () => void fireEvent.keyDown(document.body, { key: k, ctrlKey: true }));

/** Mở Sách rồi mở Tài liệu `title` từ Mục lục. */
async function read(title: string) {
  render(<App />);
  fireEvent.click(await within(await screen.findByRole('list', { name: 'Sách' })).findByRole('button', { name: /Học Docker/ }));
  const main = screen.getByRole('main');
  fireEvent.click(await within(main).findByRole('button', { name: new RegExp(`^(Chưa đọc|Đang đọc|Đã đọc) ?${title}`) }));
  await vi.waitFor(() => expect(crumb()).toContain(title));
  await ends();
}

/** Đặt vùng cuộn cao `height`, đang ở `top`, thấy được 500 px. */
function scrollTo(top: number, height: number) {
  const box = document.querySelector<HTMLElement>('.scroll.read')!;
  Object.defineProperties(box, {
    scrollHeight: { value: height, configurable: true },
    clientHeight: { value: 500, configurable: true },
  });
  box.scrollTop = top;
  fireEvent.scroll(box);
}

describe('Đọc', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    win.close = null;
    win.closed = 0;
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.theme;
  });

  it('mở từ Mục lục: thành Đang đọc, cột trái tô đậm Tài liệu đang đọc, cột phải có thông tin', async () => {
    fakeRust();
    await read('Tóm tắt');
    expect(screen.getByTestId('frame').textContent).toBe('Bản đọc');
    await vi.waitFor(() => {
      const row = within(side()).getByRole('button', { current: 'page' });
      expect(row.textContent).toContain('Tóm tắt');
      expect(within(row).getByRole('img', { name: 'Đang đọc' })).toBeTruthy();
    });
    const info = screen.getByRole('complementary', { name: 'Thông tin Tài liệu' });
    expect(info.textContent).toContain('Markdown');
    expect(info.textContent).toContain('1,5 KB');
  });

  it('Tiếp và Trước qua ranh giới Mục, bỏ qua Mục trống; đầu Sách tắt Trước, cuối Sách là Hết Sách (US-14)', async () => {
    const { find } = fakeRust();
    await read('Tóm tắt');
    expect(((await ends()).getByRole('button', { name: /Trước/ }) as HTMLButtonElement).disabled).toBe(true);
    await key('ArrowLeft');
    expect(crumb()).toContain('Tóm tắt');

    await key('ArrowRight');
    await vi.waitFor(() => expect(crumb()).toContain('Sơ đồ'));
    fireEvent.click(await (await ends()).findByRole('button', { name: /Tiếp ?Truyện/ }));
    await vi.waitFor(() => expect(crumb()).toContain('Truyện'));
    expect(await screen.findByLabelText('Truyện', { selector: 'audio' })).toBeTruthy();
    vi.useFakeTimers();
    scrollTo(1500, 2000);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    vi.useRealTimers();
    expect(find(3).status).toBe('reading');

    fireEvent.click(await (await ends()).findByRole('button', { name: /Hết Sách/ }));
    expect(await screen.findByRole('region', { name: 'Mục Cơ bản' })).toBeTruthy();
  });

  it('phím tắt khi đọc chữ: Ctrl + = và - đổi cỡ chữ, Ctrl + 0 về 18, Ctrl + F để thanh tìm của WebView2 (US-55)', async () => {
    const { st } = fakeRust();
    await read('Tóm tắt');
    await key('=');
    await key('=');
    expect(frameProps().fontSize).toBe(24);
    await key('=');
    expect(calls('settings_update')).toHaveLength(2);
    await key('0');
    await key('-');
    expect(frameProps().fontSize).toBe(16);
    expect(st.settings.font_size).toBe(16);
    expect(fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true })).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('phím bấm trong Khung đọc cũng tới app: Ctrl + / mở bảng Phím tắt, F5 bị chặn (US-55)', async () => {
    fakeRust();
    await read('Tóm tắt');
    const inFrame = (init: KeyboardEventInit) => {
      const e = new KeyboardEvent('keydown', { cancelable: true, ...init });
      Object.defineProperty(e, 'target', { value: document.createElement('p') });
      act(() => frameProps().onKeyDown(e));
      return e.defaultPrevented;
    };
    expect(inFrame({ key: 'F5' })).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(inFrame({ key: '/', ctrlKey: true })).toBe(true);
    expect(screen.getByRole('dialog', { name: 'Phím tắt' })).toBeTruthy();
  });

  it('Ctrl + E: có app Office thì Sửa bằng Office; loại không sửa được thì không làm gì (US-55)', async () => {
    const { find } = fakeRust();
    Object.assign(find(1), { kind: 'sheet', office_app: 'excel', sheets: [{ name: 'Tổng', rows: 3, widths: [60, 60, 60], cut: false }] });
    await read('Tóm tắt');
    await key('e');
    expect(calls('edit_begin')).toEqual([{ document_id: 1 }]);
    await key('ArrowRight');
    await vi.waitFor(() => expect(crumb()).toContain('Sơ đồ'));
    await key('e');
    expect(calls('edit_begin')).toHaveLength(1);
  });

  it('đang mở hộp Cài đặt thì Ctrl + → không đổi Tài liệu', async () => {
    fakeRust();
    await read('Tóm tắt');
    fireEvent.click(screen.getByRole('button', { name: 'Cỡ chữ, sáng tối' }));
    await key('ArrowRight');
    expect(crumb()).toContain('Tóm tắt');
  });

  it('ở cuối đủ 3 giây thì thành Đã đọc, rời ra trước đó thì không (US-20)', async () => {
    const { find } = fakeRust();
    await read('Tóm tắt');
    vi.useFakeTimers();
    scrollTo(1500, 2000);
    await act(() => vi.advanceTimersByTimeAsync(2900));
    scrollTo(100, 2000);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(find(1).status).toBe('reading');
    scrollTo(1500, 2000);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(find(1).status).toBe('done');
    expect(screen.getByRole('radio', { name: /Đã đọc/ }).getAttribute('aria-checked')).toBe('true');
  });

  it('đổi trạng thái bằng tay thì lần mở này không tự đổi lại nữa', async () => {
    const { find } = fakeRust();
    await read('Tóm tắt');
    fireEvent.click(screen.getByRole('radio', { name: /Chưa đọc/ }));
    await vi.waitFor(() => expect(find(1).status).toBe('unread'));
    vi.useFakeTimers();
    scrollTo(1500, 2000);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(find(1).status).toBe('unread');
  });

  it('File gốc hỏng thì báo, không có Trạng thái đọc, vẫn sang được Tài liệu khác', async () => {
    const { find } = fakeRust();
    find(1).damaged = true;
    await read('Tóm tắt');
    expect(screen.getByRole('main').textContent).toContain('File gốc bị hỏng. Hãy khôi phục từ backup.');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    await key('ArrowRight');
    await vi.waitFor(() => expect(crumb()).toContain('Sơ đồ'));
  });

  describe('Nghe MP3, xem MP4 (US-45)', () => {
    /** Trình phát thật cần trình duyệt thật, xem scripts/thu-am-thanh.mjs. Ở đây chỉ có trạng thái. */
    async function play(kind: DocKind, position: Position = {}) {
      const rust = fakeRust();
      Object.assign(rust.find(3), { title: 'Bài nghe', kind, position });
      await read('Bài nghe');
      const el = (await screen.findByLabelText('Bài nghe', { selector: kind })) as HTMLVideoElement;
      let paused = true;
      let ended = false;
      Object.defineProperties(el, {
        paused: { get: () => paused, configurable: true },
        ended: { get: () => ended, configurable: true },
        currentTime: { value: 0, writable: true, configurable: true },
        play: { value: vi.fn(async () => void (paused = false)), configurable: true },
        pause: { value: vi.fn(() => void (paused = true)), configurable: true },
      });
      const at = (seconds: number, end = false) => {
        ended = end;
        el.currentTime = seconds;
        fireEvent.timeUpdate(el);
      };
      return { ...rust, el, at };
    }

    it('đứng ở giây đang dở, không tự phát; phím cách phát rồi dừng, kể cả khi vừa bấm tốc độ', async () => {
      const { el } = await play('video', { time_ms: 725_000 });
      expect(el.getAttribute('src')).toBe('http://bookdoc.localhost/original/83');
      fireEvent.loadedMetadata(el);
      expect(el.currentTime).toBe(725);
      expect(el.play).not.toHaveBeenCalled();
      expect(el.autoplay).toBe(false);

      fireEvent.keyDown(document.body, { key: ' ' });
      expect(el.play).toHaveBeenCalledTimes(1);
      fireEvent.keyDown(screen.getByRole('radio', { name: '1,5' }), { key: ' ' });
      expect(el.pause).toHaveBeenCalledTimes(1);
      // Nút ngoài trình phát, hay ô nhập, vẫn dùng phím cách như thường.
      fireEvent.keyDown(screen.getByRole('button', { name: 'Cỡ chữ, sáng tối' }), { key: ' ' });
      expect(el.play).toHaveBeenCalledTimes(1);
    });

    it('năm tốc độ, chọn thì đổi ngay và được nhớ', async () => {
      const { el, st } = await play('audio');
      const rates = within(screen.getByRole('radiogroup', { name: 'Tốc độ phát' })).getAllByRole('radio');
      expect(rates.map((b) => b.textContent)).toEqual(['0,75', '1', '1,25', '1,5', '2']);
      fireEvent.click(rates[2]);
      await vi.waitFor(() => expect(el.playbackRate).toBe(1.25));
      expect(st.settings.play_rate).toBe(1.25);
    });

    it('ghi giây đang nghe; hết bài đủ 3 giây thì Đã đọc, cuộn trang không tính', async () => {
      const { at, find } = await play('audio');
      vi.useFakeTimers();
      at(12.3456);
      await act(() => vi.advanceTimersByTimeAsync(1500));
      expect(find(3).position).toEqual({ time_ms: 12_345 });
      scrollTo(1500, 2000);
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(find(3).status).toBe('reading');
      at(60, true);
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(find(3).status).toBe('done');
    });

    it('sang Tài liệu khác hoặc về Mục lục thì dừng, ghi giây cuối cùng', async () => {
      const { el, at, find } = await play('audio');
      at(33);
      await key('ArrowLeft');
      await vi.waitFor(() => expect(crumb()).toContain('Sơ đồ'));
      expect(el.pause).toHaveBeenCalled();
      expect(el.hasAttribute('src')).toBe(false);
      await vi.waitFor(() => expect(find(3).position).toEqual({ time_ms: 33_000 }));
    });

    it('file hỏng thì báo', async () => {
      const { el } = await play('video');
      fireEvent.error(el);
      expect(await screen.findByText('Không phát được file này. File có thể đã hỏng.')).toBeTruthy();
    });
  });

  describe('Đúng bố cục và slide (US-16, US-42, US-43)', () => {
    const mode = (name: string) => screen.findByRole('radio', { name });

    it('Word đổi qua lại giữa Dễ đọc và Đúng bố cục, nhớ chế độ và chỗ của từng chế độ', async () => {
      const { find } = fakeRust();
      Object.assign(find(3), { title: 'Báo cáo', kind: 'word', modes: ['flow', 'layout'], position: { char_offset: 40, page_no: 2, ratio: 0.5 } });
      await read('Báo cáo');
      expect((await screen.findByTestId('frame')).textContent).toBe('Bản đọc');
      expect((await mode('Dễ đọc')).getAttribute('aria-checked')).toBe('true');

      pdf.hooks = null;
      fireEvent.click(await mode('Đúng bố cục'));
      await vi.waitFor(() => expect(pdf.hooks).not.toBeNull());
      expect([pdf.url, pdf.start]).toEqual(['http://bookdoc.localhost/layout/83', { page: 2, ratio: 0.5 }]);
      expect(find(3).view_mode).toBe('layout');
      expect(screen.queryByTestId('frame')).toBeNull();
      expect((await screen.findByRole('textbox', { name: /Trang/ })).closest('label')!.textContent).toContain('/60');

      act(() => (pdf.hooks as Hooks).onMoved(7, 0.1));
      fireEvent.click(await mode('Dễ đọc'));
      expect(await screen.findByTestId('frame')).toBeTruthy();
      expect(find(3).position).toEqual({ page_no: 7, ratio: 0.1 });
      fireEvent.click(await mode('Đúng bố cục'));
      await vi.waitFor(() => expect(pdf.start).toEqual({ page: 7, ratio: 0.1 }));
    });

    it('bảng tính sang Đúng bố cục thì không lấy thứ tự sheet làm số Trang', async () => {
      const { find } = fakeRust();
      const sheets = [1, 2].map((n) => ({ name: `T${n}`, rows: 3, widths: [5], truncated: false }));
      Object.assign(find(3), { title: 'Chi tiêu', kind: 'sheet', sheets, modes: ['flow', 'layout'], position: { page_no: 2, ratio: 0.5 } });
      await read('Chi tiêu');
      await screen.findByText('S2 dòng 1');
      fireEvent.click(await mode('Đúng bố cục'));
      await vi.waitFor(() => expect(pdf.start).toEqual({ page: 1, ratio: 0 }));
    });

    it('slide có ô "Slide 4/18", không có nút đổi chế độ; .docx chỉ có Dễ đọc thì cũng không', async () => {
      const { find } = fakeRust();
      Object.assign(find(3), { title: 'Bài giảng', kind: 'slide', page_count: 18, modes: ['layout'], position: { page_no: 4 } });
      pdf.count = 18;
      await read('Bài giảng');
      const box = (await screen.findByRole('textbox', { name: /Slide/ })) as HTMLInputElement;
      pdf.count = 60;
      expect(box.value + box.closest('label')!.textContent).toBe('4Slide/18');
      expect(screen.queryByRole('radiogroup', { name: 'Chế độ xem' })).toBeNull();
      expect(screen.getByRole('complementary').textContent).toContain('PowerPoint, 18 slide');
    });
  });

  describe('Bảng tính (US-42)', () => {
    async function readSheets(sheets: SheetInfo[], position: Position = {}) {
      const rust = fakeRust();
      Object.assign(rust.find(3), { title: 'Chi tiêu', kind: 'sheet', page_count: sheets.length, sheets, position });
      await read('Chi tiêu');
      return rust;
    }
    const sheet = (name: string, more: Partial<SheetInfo> = {}): SheetInfo => ({ name, rows: 3, widths: [10, 5, 8], truncated: false, ...more });

    it('mỗi sheet một thẻ; đổi thẻ thì hiện sheet đó và được nhớ; số căn phải; bấm ô thì hiện đủ chữ', async () => {
      const { find } = await readSheets([sheet('Tháng 1'), sheet('Tháng 2')]);
      expect(await screen.findByText('S1 dòng 2')).toBeTruthy();
      expect(screen.getAllByText('1.234,5')[0].className).toContain('number');
      fireEvent.click(screen.getByText('S1 dòng 3'));
      expect(document.querySelector('.sheet-cell')!.textContent).toBe('S1 dòng 3');

      fireEvent.click(screen.getByRole('tab', { name: 'Tháng 2' }));
      expect(await screen.findByText('S2 dòng 1')).toBeTruthy();
      expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Tháng 2');
      expect(document.querySelector('.sheet-cell')).toBeNull();
      await vi.waitFor(() => expect(find(3).position).toEqual({ page_no: 2, ratio: 0 }), { timeout: 2000 });
    });

    it('mở lại thì về sheet đang đọc dở; một sheet thì không có thẻ', async () => {
      await readSheets([sheet('A'), sheet('B')], { page_no: 2, ratio: 0 });
      expect(await screen.findByText('S2 dòng 1')).toBeTruthy();
      cleanup();
      await readSheets([sheet('A')]);
      expect(await screen.findByText('S1 dòng 1')).toBeTruthy();
      expect(screen.queryByRole('tab')).toBeNull();
    });

    it('quá 50.000 dòng thì báo, sheet trống thì nói trống', async () => {
      await readSheets([sheet('Lớn', { rows: 50_000, truncated: true }), sheet('Trống', { rows: 0, widths: [] })]);
      expect(await screen.findByText('Chỉ hiện 50.000 dòng đầu. Lưu file gốc để xem đủ.')).toBeTruthy();
      expect(screen.getAllByRole('row').length).toBeLessThan(100);
      fireEvent.click(screen.getByRole('tab', { name: 'Trống' }));
      expect(await screen.findByText('Sheet này trống.')).toBeTruthy();
    });

    it('cuối sheet đầu chưa phải là Đã đọc, cuối sheet cuối mới phải (US-20)', async () => {
      const { find } = await readSheets([sheet('A'), sheet('B')]);
      await screen.findByText('S1 dòng 1');
      vi.useFakeTimers();
      scrollTo(1500, 2000);
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(find(3).status).toBe('reading');
      fireEvent.click(screen.getByRole('tab', { name: 'B' }));
      scrollTo(1500, 2000);
      await act(() => vi.advanceTimersByTimeAsync(3500));
      expect(find(3).status).toBe('done');
    });
  });

  describe('PDF (US-15)', () => {
    async function readPdf(position: Position = {}) {
      const rust = fakeRust();
      const d = rust.find(3);
      Object.assign(d, { title: 'Handbook', kind: 'pdf', page_count: 60, position });
      await read('Handbook');
      const box = (await screen.findByRole('textbox', { name: /Trang/ })) as HTMLInputElement;
      await vi.waitFor(() => expect(pdf.hooks).not.toBeNull());
      return { ...rust, box, hooks: pdf.hooks as Hooks };
    }
    const type = (box: HTMLInputElement, value: string) => {
      fireEvent.change(box, { target: { value } });
      fireEvent.keyDown(box, { key: 'Enter' });
    };

    it('mở ở Trang đang đọc dở, ô số Trang đổi theo khi cuộn, Chỗ đang đọc được ghi', async () => {
      const { box, hooks, find } = await readPdf({ page_no: 23, ratio: 0.5 });
      expect(pdf.start).toEqual({ page: 23, ratio: 0.5 });
      expect(box.value).toBe('23');
      act(() => {
        hooks.onShown(47, 100);
        hooks.onMoved(47, 0.25);
      });
      expect(box.value).toBe('47');
      expect(box.closest('label')!.textContent).toContain('/60');
      await vi.waitFor(() => expect(find(3).position).toEqual({ page_no: 47, ratio: 0.25 }), { timeout: 2000 });
    });

    it('gõ số rồi Enter thì nhảy tới; số ngoài khoảng thì ô trở về số cũ', async () => {
      const { box } = await readPdf({ page_no: 5 });
      for (const wrong of ['0', '61', 'abc', '-3', '']) {
        type(box, wrong);
        expect(box.value).toBe('5');
      }
      expect(pdf.went).toEqual([]);
      type(box, '60');
      expect(pdf.went).toEqual([60]);
    });

    it('phóng to, thu nhỏ, Vừa khung, và được nhớ', async () => {
      const { st, hooks } = await readPdf();
      expect(pdf.zooms).toEqual(['fit-page']);
      act(() => hooks.onShown(1, 88));
      fireEvent.click(screen.getByRole('button', { name: 'Phóng to' }));
      await vi.waitFor(() => expect(pdf.zooms).toEqual(['fit-page', 100]));
      expect(st.settings.pdf_zoom).toBe(100);
      act(() => hooks.onShown(1, 300));
      expect((screen.getByRole('button', { name: 'Phóng to' }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Vừa khung' }));
      await vi.waitFor(() => expect(pdf.zooms.at(-1)).toBe('fit-page'));
      // Phím tắt làm cùng việc với nút (US-55).
      act(() => hooks.onShown(1, 88));
      await key('=');
      await vi.waitFor(() => expect(pdf.zooms.at(-1)).toBe(100));
      await key('0');
      await vi.waitFor(() => expect(pdf.zooms.at(-1)).toBe('fit-page'));
    });

    it('PDF hỏng thì báo và dọn phần đang vẽ', async () => {
      const { hooks } = await readPdf();
      const before = pdf.destroyed;
      act(() => hooks.onError());
      expect(await screen.findByText('Không hiện được PDF này. File có thể đã hỏng.')).toBeTruthy();
      expect(pdf.destroyed).toBe(before + 1);
    });

    it('trong Mục lục, PDF scan mang dòng "Không tìm được bên trong"', async () => {
      const { find } = fakeRust();
      Object.assign(find(3), { title: 'Scan', kind: 'pdf' });
      Object.assign(find(1), { title: 'Có chữ', kind: 'pdf', has_text: true });
      render(<App />);
      fireEvent.click(await within(await screen.findByRole('list', { name: 'Sách' })).findByRole('button', { name: /Học Docker/ }));
      const row = await within(screen.getByRole('main')).findByRole('button', { name: /^Chưa đọc ?Scan/ });
      expect(row.textContent).toContain('Không tìm được bên trong');
      expect(screen.getAllByText('Không tìm được bên trong')).toHaveLength(1);
    });
  });

  it('ảnh hỏng thì báo thay cho khung ảnh trống (US-18)', async () => {
    fakeRust();
    await read('Sơ đồ');
    const img = screen.getByRole('main').querySelector('.image-pane img')!;
    expect(img.getAttribute('src')).toBe('http://bookdoc.localhost/original/82');
    fireEvent.error(img);
    expect(await screen.findByText('Không hiện được ảnh này. File có thể đã hỏng.')).toBeTruthy();
  });

  it('link: hiện địa chỉ khi rê chuột, bấm thì nhờ Windows mở, loại lạ thì báo (US-23)', async () => {
    fakeRust();
    await read('Tóm tắt');
    act(() => frameProps().onHover('https://docs.docker.com'));
    expect(screen.getByText('https://docs.docker.com')).toBeTruthy();
    await act(async () => frameProps().onLink('https://docs.docker.com'));
    expect(calls('link_open')).toEqual([{ url: 'https://docs.docker.com' }]);
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => frameProps().onLink('file:///C:/a.exe'));
    expect(screen.getByRole('alert').textContent).toContain('Link này không mở được.');
  });

  it('sáng tối và cỡ chữ đổi ngay (US-22)', async () => {
    fakeRust();
    await read('Tóm tắt');
    fireEvent.click(within(side()).getByRole('button', { name: 'Cài đặt' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Tối' }));
    fireEvent.click(screen.getByRole('radio', { name: '24' }));
    await vi.waitFor(() => expect(frameProps()).toMatchObject({ theme: 'dark', fontSize: 24 }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    fireEvent.click(screen.getByRole('radio', { name: 'Theo Windows' }));
    await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBeUndefined());
  });

  it('Đọc tiếp ở màn hình chính và ở Sách mở đúng Tài liệu', async () => {
    const { st } = fakeRust();
    st.last = 2;
    render(<App />);
    const now = await screen.findByRole('region', { name: 'Đọc tiếp' });
    fireEvent.click(within(now).getByRole('button', { name: /Đọc tiếp/ }));
    await vi.waitFor(() => expect(crumb()).toContain('Sơ đồ'));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Đang ở' })).getByRole('button', { name: 'Học Docker' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Đọc tiếp: Sơ đồ' }));
    await vi.waitFor(() => expect(crumb()).toContain('Sơ đồ'));
  });

  it('bấm đóng cửa sổ lúc đang đọc thì đóng được', async () => {
    fakeRust();
    await read('Tóm tắt');
    await act(async () => win.close!());
    await vi.waitFor(() => expect(win.closed).toBe(1));
  });

  it('Xóa: ghi Chỗ đang đọc trước, chuyển vào Thùng rác không hỏi, rồi về Sách (US-28)', async () => {
    fakeRust();
    await read('Tóm tắt');
    fireEvent.click(rare('Xóa'));
    expect((await screen.findByRole('alert')).textContent).toContain('Đã chuyển vào Thùng rác.');
    expect(screen.getByRole('heading', { level: 1, name: 'Học Docker' })).toBeTruthy();
    expect(calls('documents_delete')).toEqual([{ document_ids: [1] }]);
    await vi.waitFor(() => expect(within(side()).queryByRole('button', { name: /Tóm tắt/ })).toBeNull());
    expect(screen.getByRole('button', { name: 'Khôi phục' })).toBeTruthy();
  });

  it('Lưu file gốc: chọn chỗ rồi chép, bấm Hủy thì thôi, File gốc hỏng thì báo (US-31)', async () => {
    const { handlers } = fakeRust();
    let picked: string | null = null;
    handlers.document_save_pick = () => picked;
    handlers.document_save_original = () => null;
    await read('Tóm tắt');
    const save = async () => {
      const item = rare('Lưu file gốc…');
      await act(async () => void fireEvent.click(item));
    };
    await save();
    expect(calls('document_save_pick')).toEqual([{ document_id: 1 }]);
    expect(calls('document_save_original')).toEqual([]);
    expect(screen.queryByRole('alert')).toBeNull();

    picked = 'E:\Ra\a.md';
    await save();
    expect((await screen.findByRole('alert')).textContent).toContain('Đã lưu vào E:\Ra\a.md.');
    expect(calls('document_save_original')).toEqual([{ document_id: 1, path: 'E:\Ra\a.md' }]);

    handlers.document_save_original = () => {
      throw { code: 'ORIGINAL_DAMAGED', message: 'File gốc bị hỏng. Hãy khôi phục từ backup.', details: null };
    };
    await save();
    await screen.findByText('File gốc bị hỏng. Hãy khôi phục từ backup.');
  });

  describe('Bản cũ (US-41)', () => {
    async function openList() {
      fireEvent.click(rare('Bản cũ'));
      return within(await screen.findByRole('dialog', { name: 'Bản cũ' }));
    }

    it('danh sách ghi ngày giờ, vì sao bị thay, còn mấy ngày; chưa có thì nói rõ', async () => {
      const { find } = fakeRust();
      await read('Tóm tắt');
      expect(await (await openList()).findByText(/Chưa có Bản cũ/)).toBeTruthy();
      cleanup();

      find(1).olds = [oldVersion(70, 'edited'), oldVersion(60, 'replaced', 'pdf')];
      await read('Tóm tắt');
      const rows = await (await openList()).findAllByRole('listitem');
      expect(rows[0].textContent).toContain('14:03');
      expect(rows[0].textContent).toContain('25/12/2026');
      expect(rows[0].textContent).toContain('khi sửa trong app');
      expect(rows[0].textContent).toContain('Còn 12 ngày');
      expect(rows[1].textContent).toContain('khi Thay file');
    });

    it('bấm vào thì đọc thử, không ghi Chỗ đang đọc, không tự thành Đã đọc, Ctrl + → không đi đâu', async () => {
      const { find } = fakeRust();
      find(1).olds = [oldVersion(70, 'edited')];
      await read('Tóm tắt');
      fireEvent.click(await (await openList()).findByRole('button', { name: /14:03/ }));
      const note = await screen.findByRole('note');
      expect(note.textContent).toContain('Bạn đang xem Bản cũ');
      expect(calls('document_open').at(-1)).toEqual({ document_id: 1, revision_id: 70 });
      expect(screen.queryByRole('button', { name: 'Sửa' })).toBeNull();
      expect(screen.queryByRole('radiogroup', { name: 'Trạng thái đọc' })).toBeNull();

      vi.useFakeTimers();
      scrollTo(1500, 2000);
      await act(() => vi.advanceTimersByTimeAsync(5000));
      vi.useRealTimers();
      await key('ArrowRight');
      expect(calls('reading_save')).toEqual([]);
      expect(crumb()).toContain('Tóm tắt');

      fireEvent.click(within(note).getByRole('button', { name: 'Về bản đang dùng' }));
      await ends();
      expect(screen.queryByText('Bạn đang xem Bản cũ')).toBeNull();
      expect(calls('trash_restore')).toEqual([]);
    });

    it('Dùng lại bản này: bản đó lên thay và mở ra đọc, bản vừa rồi vào danh sách Bản cũ', async () => {
      const { find } = fakeRust();
      find(1).olds = [oldVersion(70, 'edited')];
      await read('Tóm tắt');
      fireEvent.click(await (await openList()).findByRole('button', { name: /14:03/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Dùng lại bản này' }));
      expect((await screen.findByRole('alert')).textContent).toContain('Đã dùng lại bản này.');
      await ends();
      expect(calls('trash_restore')).toEqual([{ trash_id: 1070, document_id: null }]);
      expect(calls('document_open').at(-1)).toEqual({ document_id: 1, revision_id: null });
      const rows = await (await openList()).findAllByRole('listitem');
      expect(rows.map((r) => r.textContent).join()).toContain('khi dùng lại bản khác');
    });
  });

  describe('Thay file (US-27)', () => {
    const tray = () => screen.findByRole('status', { name: 'Thay file' });

    it('chọn một file: thay xong thì mở lại bản mới và báo số Bookmark không còn đúng', async () => {
      const { st } = fakeRust();
      st.pick = ['D:\\Tai\\moi.md'];
      st.lost = 1;
      await read('Tóm tắt');
      fireEvent.click(rare('Thay file…'));
      await vi.waitFor(async () =>
        expect((await tray()).querySelector('header')!.textContent).toContain('Đã thay file. 1 Bookmark không còn đúng vị trí.'),
      );
      expect(calls('import_pick')).toEqual([{ multiple: false }]);
      expect(calls('import_begin')).toEqual([{ target: { document_id: 1 }, paths: ['D:\\Tai\\moi.md'] }]);
      await vi.waitFor(() => expect(calls('document_open')).toHaveLength(2));
      await ends();
    });

    it('giống hệt bản đang dùng, hay lỗi lúc ghi: báo lý do, không mở lại', async () => {
      const { st } = fakeRust();
      st.pick = ['D:\\Tai\\moi.md'];
      st.same = true;
      await read('Tóm tắt');
      fireEvent.click(rare('Thay file…'));
      await vi.waitFor(async () => expect((await tray()).textContent).toContain('File này giống hệt bản đang dùng.'));
      expect((await tray()).textContent).toContain('Chưa thay file.');

      st.same = false;
      st.commitError = { code: 'DOCUMENT_EDITING', message: 'Tài liệu này đang được sửa.', details: null };
      fireEvent.click(rare('Thay file…'));
      await vi.waitFor(async () => expect((await tray()).textContent).toContain('đang được sửa'));
      expect(calls('document_open')).toHaveLength(1);
    });

    it('bấm Hủy ở hộp chọn file thì không làm gì', async () => {
      fakeRust();
      await read('Tóm tắt');
      fireEvent.click(rare('Thay file…'));
      await vi.waitFor(() => expect(calls('import_pick')).toHaveLength(1));
      expect(screen.queryByRole('status', { name: 'Thay file' })).toBeNull();
    });
  });

  describe('Sửa bằng Office (US-40)', () => {
    const excel = () => {
      const rust = fakeRust();
      Object.assign(rust.find(1), { kind: 'sheet', office_app: 'excel', sheets: [{ name: 'Tổng', rows: 3, widths: [60, 60, 60], cut: false }] });
      return rust;
    };
    const emit = (change: DocumentChanged['change'], kept_dir: string | null = null) =>
      act(async () => win.changed!({ document_id: 1, app: 'excel', change, kept_dir } satisfies DocumentChanged));
    const bar = () => document.querySelector('.old-bar');

    it('bấm Sửa bằng Excel thì hiện dải báo, đang sửa thì không Thay file; đóng file thì hết', async () => {
      excel();
      await read('Tóm tắt');
      expect(screen.queryByRole('button', { name: 'Sửa' })).toBeNull();
      fireEvent.click(await screen.findByRole('button', { name: 'Sửa bằng Excel' }));
      await vi.waitFor(() => expect(bar()?.textContent).toBe('Đang sửa bằng Excel.Lưu trong Excel thì bản mới tự về đây.'));
      expect(calls('edit_begin')).toEqual([{ document_id: 1 }]);
      const replace = rare('Thay file…') as HTMLButtonElement;
      expect([replace.disabled, replace.title]).toEqual([true, 'Tài liệu đang được sửa bằng Excel. Hãy đóng file trong Excel trước.']);

      await emit('closed');
      expect(bar()).toBeNull();
      expect(replace.disabled).toBe(false);
      expect(calls('document_open')).toHaveLength(1);
    });

    it('máy không có app thì nút tắt kèm lời giải thích', async () => {
      excel().st.offices.excel = false;
      await read('Tóm tắt');
      expect(await screen.findByText('Máy này không có Excel nên chưa sửa được loại file này.')).toBeTruthy();
      expect((screen.getByRole('button', { name: 'Sửa bằng Excel' }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('lưu trong Excel thì lấy bản mới về rồi mở lại; file đang bị giữ thì chờ lần báo sau', async () => {
      const { st, find } = excel();
      find(1).office_session = 'o1';
      st.take = 'busy';
      await read('Tóm tắt');
      await emit('saved');
      expect([calls('office_take').length, calls('import_commit').length]).toEqual([1, 0]);

      st.take = null;
      await emit('saved');
      await vi.waitFor(() => expect(calls('document_open')).toHaveLength(2));
      expect(calls('import_commit')).toEqual([{ item_id: 'i9', allow_duplicate: true, converted: null, failure: null }]);
      expect(calls('import_layout')).toEqual([{ item_id: 'i9' }]);
      await vi.waitFor(() => expect(bar()?.textContent).toContain('Đang sửa bằng Excel.'));
    });

    it('bản lưu có password: giữ bản đang dùng, báo lý do, Mở lại được và bỏ được', async () => {
      const { st, find } = excel();
      find(1).office_session = 'o1';
      st.take = { code: 'FILE_PASSWORD', message: 'File này có password.', details: null };
      await read('Tóm tắt');
      await emit('saved');
      expect(bar()?.textContent).toContain('Không lấy được bản mới.File này có password. Hãy bỏ password trong Excel rồi lưu lại.');
      expect(calls('document_open')).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: 'Mở lại bằng Excel' }));
      await vi.waitFor(() => expect(calls('edit_begin')).toHaveLength(1));

      fireEvent.click(screen.getByRole('button', { name: 'Bỏ bản chưa lấy được' }));
      await vi.waitFor(() => expect(bar()).toBeNull());
      expect(calls('edit_discard')).toEqual([{ session_id: 'o1' }]);
      fireEvent.click(screen.getByRole('button', { name: 'Sửa bằng Excel' }));
      await vi.waitFor(() => expect(bar()?.textContent).toContain('Đang sửa bằng Excel.'));
    });

    it('lưu trong lúc đang ở màn hình khác vẫn lấy về; file lưu thành tên khác thì báo chỗ', async () => {
      const { find } = excel();
      render(<App />);
      await screen.findAllByText('Học Docker');
      find(1).office_session = 'o1';
      await emit('saved');
      await vi.waitFor(() => expect(calls('import_commit')).toHaveLength(1));
      expect(calls('document_open')).toHaveLength(0);
      await emit('closed', 'D:\\BokStorage\\drafts\\o1');
      expect(screen.getByRole('alert').textContent).toContain('File đó nằm ở D:\\BokStorage\\drafts\\o1.');
    });
  });

  describe('Đoạn tô (US-48)', () => {
    const opened = () => vi.waitFor(() => expect(document.querySelector('.page-box')?.textContent).toContain('/60'));
    const paint = (id: number, quote: string, more: Partial<Highlight> = {}): Highlight => ({ id, position: { page_no: id, ratio: 0.5 }, quote, color: 'yellow', note: '', is_lost: false, ...more });
    const rows = () => [...document.querySelectorAll('.hl-list li .mark')].map((b) => b.textContent);
    beforeEach(() => void (pdf.selected = []));

    it('bôi đen rồi Ctrl + H là tô, qua hai Trang thì thành hai Đoạn tô; bỏ tô thì Hoàn tác được', async () => {
      const { find } = fakeRust();
      Object.assign(find(1), { kind: 'pdf', page_count: 60 });
      await read('Tóm tắt');
      await opened();
      await key('h');
      expect(calls('highlight_add')).toEqual([]);
      pdf.selected = [
        { position: { page_no: 4, ratio: 0.9 }, quote: 'cuối Trang' },
        { position: { page_no: 5, ratio: 0 }, quote: 'đầu Trang' },
      ];
      await key('h');
      await vi.waitFor(() => expect(rows()).toEqual(['cuối TrangTrang 4', 'đầu TrangTrang 5']));
      expect(calls('highlight_add')[0]).toEqual({ document_id: 1, revision_id: 81, position: { page_no: 4, ratio: 0.9 }, quote: 'cuối Trang', color: 'yellow' });
      fireEvent.click(screen.getByRole('button', { name: 'Bỏ tô: cuối Trang' }));
      await screen.findByText('Đã bỏ tô.');
      expect(rows()).toEqual(['đầu TrangTrang 5']);
      fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }));
      await vi.waitFor(() => expect(rows()).toHaveLength(2));
    });

    it('danh sách của cả Sách: lọc theo màu, bấm vào thì mở đúng Tài liệu, đúng Trang', async () => {
      const { find } = fakeRust();
      Object.assign(find(1), { kind: 'pdf', page_count: 60, highlights: [paint(7, 'Một'), paint(9, 'Hai', { color: 'pink', note: 'Xem lại' })] });
      await read('Tóm tắt');
      await opened();
      fireEvent.click(screen.getByRole('button', { name: 'Đoạn tô của cả Sách' }));
      await vi.waitFor(() => expect(rows()).toEqual(['MộtTrang 7', 'HaiXem lạiTrang 9']));
      fireEvent.click(screen.getByRole('button', { name: 'Hồng' }));
      expect(rows()).toEqual(['HaiXem lạiTrang 9']);
      expect(screen.queryByRole('button', { name: 'Xanh lá' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /^Hai/ }));
      await opened();
      expect(pdf.start).toEqual({ page: 9, ratio: 0.4 });
    });

    it('Đoạn tô không còn đúng vị trí thì mở đầu Tài liệu và báo', async () => {
      const { find } = fakeRust();
      Object.assign(find(1), { kind: 'pdf', page_count: 60, highlights: [paint(7, 'Mất', { is_lost: true })] });
      await read('Tóm tắt');
      await opened();
      expect(rows()).toEqual(['MấtTrang 7Không còn đúng vị trí']);
      fireEvent.click(document.querySelector('.hl-list .mark')!);
      expect(await screen.findByText('Đoạn tô này không còn đúng vị trí, nên mở ở đầu Tài liệu.')).toBeTruthy();
      expect(pdf.went).toEqual([1]);
    });

    it('chép ra Markdown: trích dẫn rồi ghi chú', () => {
      const doc = { document_id: 1, title: 'Tóm tắt', section_title: '', kind: 'md' as const, highlights: [paint(1, 'Một', { note: 'a\nb' }), paint(2, 'Hai')] };
      expect(asMarkdown([doc])).toBe('## Tóm tắt\n\n> Một\n\na\nb\n\n> Hai');
    });
  });

  describe('Bookmark (US-21)', () => {
    const marks = () => [...document.querySelectorAll('.marks li')].map((li) => li.textContent);
    const note = () => screen.queryByRole<HTMLInputElement>('textbox', { name: 'Ghi chú của Bookmark' });
    /** PDF giả đã mở xong. */
    const opened = () => vi.waitFor(() => expect(document.querySelector('.page-box')?.textContent).toContain('/60'));
    const toast = () => document.querySelector('.toast')?.textContent;

    it('Ctrl + B đánh dấu Trang đang xem, gõ ghi chú rồi Enter là lưu', async () => {
      const { find } = fakeRust();
      Object.assign(find(1), { kind: 'pdf', page_count: 60 });
      await read('Tóm tắt');
      await opened();
      expect(screen.getByText('Chưa có Bookmark. Bấm Ctrl + B để đánh dấu chỗ đang xem.')).toBeTruthy();
      await key('b');
      expect(calls('bookmark_add')).toEqual([{ document_id: 1, revision_id: 81, position: { page_no: 1, ratio: 0 } }]);
      expect(document.activeElement).toBe(note());
      expect(note()!.maxLength).toBe(200);
      fireEvent.change(note()!, { target: { value: 'Compose mẫu' } });
      await act(async () => void fireEvent.keyDown(note()!, { key: 'Enter' }));
      expect(calls('bookmark_update')).toEqual([{ bookmark_id: 1, note: 'Compose mẫu' }]);
      expect(marks()).toEqual(['Compose mẫuTrang 1']);
      expect(document.activeElement).toBe(document.querySelector('.scroll.read'));
    });

    it('Esc thì vẫn có Bookmark, không có ghi chú', async () => {
      const { find } = fakeRust();
      Object.assign(find(1), { kind: 'pdf', page_count: 60 });
      await read('Tóm tắt');
      await opened();
      await key('b');
      fireEvent.change(note()!, { target: { value: 'bỏ' } });
      await act(async () => void fireEvent.keyDown(note()!, { key: 'Escape' }));
      expect(calls('bookmark_update')).toEqual([]);
      expect(marks()).toEqual(['Trang 1']);
    });

    it('bấm vào thì nhảy tới đúng chỗ; không còn đúng vị trí thì mở đầu Tài liệu và báo', async () => {
      const at = (id: number, page_no: number, is_lost = false) => ({ id, position: { page_no, ratio: 0.5 }, quote: '', note: `Ghi ${id}`, is_lost });
      const { find } = fakeRust();
      Object.assign(find(1), { kind: 'pdf', page_count: 60, bookmarks: [at(1, 47), at(3, 80), at(2, 90, true)] });
      await read('Tóm tắt');
      await vi.waitFor(() => expect(marks()).toEqual(['Ghi 1Trang 47', 'Ghi 3Trang 80', 'Ghi 2Trang 90Không còn đúng vị trí']));
      await opened();
      const press = (n: number) => act(async () => void fireEvent.click(document.querySelector(`[data-id="${n}"] .mark`)!));
      await press(1);
      expect(pdf.went).toEqual([47]);
      expect(toast()).toBeUndefined();
      await press(2);
      expect(pdf.went).toEqual([47, 1]);
      expect(toast()).toContain('Bookmark này không còn đúng vị trí, nên mở ở đầu Tài liệu.');
      // Bản PDF do Office tạo có thể ngắn đi mà Rust không biết số Trang.
      await press(3);
      expect(pdf.went).toEqual([47, 1, 1]);
    });

    it('bấm lúc PDF chưa mở xong thì PDF mở ra ở đúng chỗ đó', async () => {
      const { find } = fakeRust();
      Object.assign(find(1), { kind: 'pdf', page_count: 60, bookmarks: [{ id: 1, position: { page_no: 47, ratio: 0.5 }, quote: '', note: '', is_lost: false }] });
      pdf.start = null;
      await read('Tóm tắt');
      fireEvent.click(await vi.waitFor(() => document.querySelector('.marks .mark')!));
      await opened();
      expect(pdf.went.length ? pdf.went : [(pdf.start as unknown as { page: number }).page]).toEqual([47]);
      expect(toast()).toBeUndefined();
    });

    it('xóa thì có Hoàn tác ngay trong câu báo', async () => {
      const { find } = fakeRust();
      Object.assign(find(1), { bookmarks: [{ id: 5, position: { char_offset: 9 }, quote: 'Đoạn hai nói', note: '', is_lost: false }] });
      await read('Tóm tắt');
      await vi.waitFor(() => expect(marks()).toEqual(['Đoạn hai nói']));
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Xóa Bookmark: Đoạn hai nói' })));
      expect(marks()).toEqual([]);
      expect(toast()).toContain('Đã xóa Bookmark.');
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' })));
      expect(calls('bookmark_restore')).toEqual([{ bookmark_id: 5 }]);
      expect(marks()).toEqual(['Đoạn hai nói']);
      expect(toast()).toBeUndefined();
    });

    it('Word: Bookmark ở chế độ xem kia thì đổi chế độ rồi nhảy tới', async () => {
      const { find } = fakeRust();
      Object.assign(find(1), { kind: 'word', modes: ['flow', 'layout'], bookmarks: [{ id: 5, position: { page_no: 6, ratio: 0.25 }, quote: '', note: '', is_lost: false }] });
      await read('Tóm tắt');
      await vi.waitFor(() => expect(marks()).toEqual(['Đúng bố cục, Trang 6']));
      await act(async () => void fireEvent.click(document.querySelector('.marks .mark')!));
      await vi.waitFor(() => expect(pdf.start).toEqual({ page: 6, ratio: 0.25 }));
      expect(calls('reading_set_view')).toEqual([{ document_id: 1, mode: 'layout' }]);
    });

    it.each(['image', 'sheet'] as const)('%s không có Bookmark', async (kind) => {
      const { find } = fakeRust();
      Object.assign(find(1), { kind, sheets: [{ name: 'A', rows: 1, widths: [80], truncated: false }] });
      await read('Tóm tắt');
      await key('b');
      expect(calls('bookmark_add')).toEqual([]);
      expect(screen.queryByRole('button', { name: 'Đánh dấu chỗ này' })).toBeNull();
    });

    it('đọc thử Bản cũ thì không đánh dấu được', async () => {
      const { find } = fakeRust();
      Object.assign(find(1), { olds: [oldVersion(70, 'edited')] });
      await read('Tóm tắt');
      fireEvent.click(rare('Bản cũ'));
      fireEvent.click(await screen.findByRole('button', { name: /14:03/ }));
      await screen.findByText('Bạn đang xem Bản cũ');
      await key('b');
      expect(calls('bookmark_add')).toEqual([]);
    });
  });
});
