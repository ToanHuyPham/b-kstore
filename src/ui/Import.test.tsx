import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { App } from './App';
import { NO_WARNING } from './testBackup';
import type { BookDetail, DocKind, FolderPlan, ImportItem } from './commands';
import type { FileDrop } from './windowEvents';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  convertFileSrc: (_path: string, protocol: string) => `http://${protocol}.localhost/`,
}));
const invokeMock = vi.mocked(invoke);

// Event của cửa sổ: test tự phát kéo thả và bấm đóng.
const win = vi.hoisted(() => ({
  drop: null as ((e: FileDrop) => void) | null,
  close: null as (() => void) | null,
  closed: 0,
}));
vi.mock('./windowEvents', () => ({
  onJobProgress: () => () => {},
  onBackupDone: () => () => {},
  onDocumentChanged: () => () => {},
  onFileDrop: (h: (e: FileDrop) => void) => {
    win.drop = h;
    return () => (win.drop = null);
  },
  onCloseRequested: (h: () => void) => {
    win.close = h;
    return () => (win.close = null);
  },
  closeWindow: async () => {
    win.closed++;
  },
}));

// pdf.js giả: file tên có "password" thì cần password, "hong" thì hỏng.
vi.mock('../convert/pdfText', () => ({
  readPdfText: async (url: string) => {
    read.push(url);
    const name = pdfNames.get(url.split('/').pop()!) ?? '';
    if (name.includes('password')) throw Object.assign(new Error('pw'), { reason: 'password' });
    if (name.includes('hong')) throw Object.assign(new Error('x'), { reason: 'corrupt' });
    return { page_count: 3, texts: [{ page_no: 1, body: 'Docker' }] };
  },
}));
// mammoth.js giả: Web Worker cần trình duyệt thật.
vi.mock('../convert/word', () => ({
  readWord: async (url: string) => {
    if (pdfNames.get(url.split('/').pop()!)?.includes('hong')) throw new Error('x');
    return { html: '<p>Docker</p>' };
  },
}));
/** Địa chỉ pdf.js giả đã đọc. */
const read: string[] = [];
/** WebView2 giả: file tên có "la" thì không phát được. */
vi.mock('../convert/media', () => ({
  checkMedia: async (url: string) => {
    if (pdfNames.get(url.split('/').pop()!)?.includes('la')) throw { reason: 'unsupported' };
  },
}));
const pdfNames = new Map<string, string>();

type Args = Record<string, unknown>;
type Doc = { id: number; title: string; kind: DocKind; page_count: number | null };

/** Ảnh thiếu Rust giả báo, theo tên file. */
const MISSING: Record<string, string[]> = { 'thiếu 3': ['images/so-do.png', 'b.png', 'c.png'], 'thiếu 1': ['a b.png'] };
const KINDS: Record<string, DocKind> = { pdf: 'pdf', md: 'md', txt: 'txt', png: 'image', svg: 'image', docx: 'word', doc: 'word', pptx: 'slide', xlsx: 'sheet', mp3: 'audio', mp4: 'video' };

/**
 * Rust giả: một Sách "Học Docker". File tên có "exe" bị từ chối, "trung" là file đã có,
 * "rac" là file chỉ còn trong Thùng rác. Quy tắc thật test ở `services/import`.
 */
function fakeRust(sectionTitles = ['Nội dung']) {
  const st = {
    sections: sectionTitles.map((title, i) => ({ id: 10 + i, title, docs: [] as Doc[] })),
    title: 'Học Docker',
    pick: [] as string[],
    /** Các thư mục đang có, theo đường dẫn. */
    folders: {} as Record<string, FolderPlan>,
    pending: new Map<string, { name: string; sectionId: number; dup: boolean }>(),
    hold: null as string | null,
    release: () => {},
    nextId: 100,
  };
  const detail = (): BookDetail => ({
    id: 1,
    title: st.title,
    description: '',
    cover_hash: null,
    cover_color: '#1F4E79',
    tags: [],
    document_count: st.sections.reduce((n, s) => n + s.docs.length, 0),
    done_count: 0,
    created_at: '2026-12-25T00:00:00.000Z',
    last_read_at: null,
    last_document_id: null,
    sections: st.sections.map((s) => ({
      id: s.id,
      title: s.title,
      documents: s.docs.map((d) => ({ ...d, status: 'unread' as const, has_text: d.title !== 'scan' })),
    })),
  });
  const handlers: Record<string, (a: Args) => unknown> = {
    app_state: () => ({ screen: 'home', library_path: 'C:\\Users\\u\\BokStorage' }),
    window_backdrop: () => 'mica',
    home_get: () => ({ continue_reading: null, drafts: [] }),
    backup_status: () => NO_WARNING,
    settings_get: () => ({ books_sort: 'recent', theme: 'system', font_size: 18, pdf_zoom: 'fit-page', play_rate: 1 }),
    books_list: () => {
      const { sections: _, ...summary } = detail();
      return [summary];
    },
    book_get: () => detail(),
    tags_list: () => [],
    import_pick: () => st.pick,
    folder_pick: () => st.pick[0] ?? null,
    folder_scan: (a) => st.folders[a.path as string] ?? null,
    book_create: (a) => {
      st.title = a.title as string;
      st.sections = [{ id: 10, title: 'Nội dung', docs: [] }];
      return detail();
    },
    section_create: (a) => {
      st.sections.push({ id: st.nextId++, title: a.title as string, docs: [] });
      return detail();
    },
    section_rename: (a) => {
      st.sections.find((s) => s.id === a.section_id)!.title = a.title as string;
      return detail();
    },
    import_begin: (a) => {
      const path = (a.paths as string[])[0];
      const name = path.split('\\').pop()!;
      const ext = name.split('.').pop()!;
      const sectionId = (a.target as { section_id: number }).section_id;
      if (name.includes('exe')) {
        const error = { code: 'FILE_TYPE_MISMATCH', message: 'File này không phải PDF.', details: null };
        return { items: [{ item_id: null, file_name: name, kind: null, state: 'rejected', found_in: null, in_trash: null, error }] };
      }
      const itemId = `item-${st.nextId++}`;
      const trung = name.includes('trung');
      const rac = name.includes('rac');
      st.pending.set(itemId, { name, sectionId, dup: trung || rac });
      if (['pdf', 'docx', 'mp3', 'mp4'].includes(ext)) pdfNames.set(itemId, name);
      const item: ImportItem = {
        item_id: itemId,
        file_name: name,
        kind: KINDS[ext],
        state: trung || rac ? 'duplicate' : 'ready',
        found_in: trung ? { book: 'Ghi chú công việc', section: 'Nội dung' } : null,
        in_trash: rac
          ? { trash_id: 70, document_id: name.includes('cu') ? null : 90, old_version_of: name.includes('cu') ? 'Cài đặt' : null }
          : null,
        error: null,
      };
      return { items: [item] };
    },
    // Office giả: tên có "loi" thì không chuyển được, "may in" thì thiếu máy in.
    import_layout: (a) => {
      const { name } = st.pending.get(a.item_id as string)!;
      if (name.includes('loi')) throw { code: 'OFFICE_FAILED', message: 'PowerPoint không chuyển được file này.', details: null };
      return name.includes('may in') ? { ready: false, note: 'Không có Đúng bố cục: Excel cần một máy in.' } : { ready: true, note: null };
    },
    import_commit: (a) => {
      const p = st.pending.get(a.item_id as string)!;
      st.pending.delete(a.item_id as string);
      if (a.failure === 'password') {
        throw { code: 'FILE_PASSWORD', message: 'File này có password. Hãy bỏ password rồi thêm lại.', details: null };
      }
      if (a.failure === 'unsupported') {
        throw { code: 'MEDIA_UNSUPPORTED', message: 'App không phát được file này. Hãy đổi sang MP4 (H.264) hoặc MP3.', details: null };
      }
      if (a.failure) throw { code: 'FILE_CORRUPT', message: 'Không mở được file, có thể file đã hỏng.', details: null };
      if (p.dup && !a.allow_duplicate) throw { code: 'DUPLICATE_FILE', message: 'trùng', details: null };
      const ext = p.name.split('.').pop()!;
      const converted = a.converted as { page_count: number } | null;
      const doc = { id: st.nextId++, title: p.name.replace(/\.[^.]+$/, ''), kind: KINDS[ext], page_count: converted?.page_count ?? null };
      st.sections.find((s) => s.id === p.sectionId)!.docs.push(doc);
      return { document: { ...doc, section_id: p.sectionId, position: 1, status: 'unread' }, lost_bookmarks: 0, missing_images: MISSING[doc.title] ?? [] };
    },
    trash_restore: () => {
      st.sections[0].docs.push({ id: 90, title: 'Lấy lại', kind: 'md', page_count: null });
      return { book_id: 1, section_id: 10, document_id: 90, place: 'Học Docker › Nội dung', lost_bookmarks: 0 };
    },
    import_cancel: (a) => {
      for (const id of a.item_ids as string[]) st.pending.delete(id);
      return null;
    },
  };
  invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
    if (st.hold === cmd) {
      st.hold = null;
      await new Promise<void>((r) => (st.release = r));
    }
    const handler = handlers[cmd];
    if (!handler) throw { code: 'INTERNAL_ERROR', message: `fake: không có ${cmd}`, details: null };
    return handler((args ?? {}) as Args);
  });
  return st;
}

const calls = (cmd: string) => invokeMock.mock.calls.filter((c) => c[0] === cmd).map((c) => c[1] as Args);
const tray = () => screen.findByRole('status', { name: 'Thêm file' });
const section = (title: string) => screen.getByRole('region', { name: `Mục ${title}` });
const docRows = (title: string) => [...section(title).querySelectorAll('.doc-row')].map((r) => r.textContent);

async function openBook() {
  render(<App />);
  const grid = await screen.findByRole('list', { name: 'Sách' });
  fireEvent.click(within(grid).getByRole('button', { name: /Học Docker/ }));
  await screen.findByRole('heading', { level: 1, name: 'Học Docker' });
}

async function addFiles(paths: string[], st: ReturnType<typeof fakeRust>) {
  st.pick = paths;
  fireEvent.click(await screen.findByRole('button', { name: 'Thêm file' }));
}

const done = async (text: string) =>
  vi.waitFor(async () => expect((await tray()).querySelector('header b')!.textContent).toBe(text));

describe('Thêm file', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    pdfNames.clear();
    win.drop = null;
    win.close = null;
    win.closed = 0;
  });
  afterEach(() => cleanup());

  describe('Thêm nhiều file vào Mục (US-09)', () => {
    it('bấm Thêm file, chọn nhiều file: thêm lần lượt theo tên, số đọc như số, rồi hiện trong Mục lục', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\10 Mang.md', 'D:\\Tai\\2 Volume.pdf', 'D:\\Tai\\1 Cai dat.txt', 'D:\\Tai\\So do.png'], st);

      await done('Đã thêm 4 file.');
      expect([...(await tray()).querySelectorAll('li small')].map((x) => x.textContent)).toEqual(Array(4).fill('Đã thêm.'));
      expect(calls('import_begin').map((a) => a.paths)).toEqual([
        ['D:\\Tai\\1 Cai dat.txt'],
        ['D:\\Tai\\2 Volume.pdf'],
        ['D:\\Tai\\10 Mang.md'],
        ['D:\\Tai\\So do.png'],
      ]);
      expect(calls('import_begin')[0].target).toEqual({ section_id: 10 });
      // PDF: pdf.js đọc số Trang và chữ rồi mới ghi.
      expect(calls('import_commit')[1].converted).toEqual({ page_count: 3, texts: [{ page_no: 1, body: 'Docker' }] });
      expect(calls('import_commit')[0].converted).toBeNull();
      await vi.waitFor(() =>
        expect(docRows('Nội dung')).toEqual(['1 Cai datText', '2 VolumePDF, 3 Trang', '10 MangMarkdown', 'So doẢnh']),
      );
    });

    it('Word: mammoth.js đổi sang HTML rồi mới ghi, đổi không được thì báo hỏng (US-16)', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\Bao cao.docx', 'D:\\Tai\\hong.docx'], st);
      await vi.waitFor(() => expect(calls('import_commit')).toHaveLength(2));
      expect(calls('import_commit').map((a) => [a.converted, a.failure])).toEqual([[{ html: '<p>Docker</p>' }, null], [null, 'corrupt']]);
      expect(await screen.findByText(/có thể file đã hỏng/)).toBeTruthy();
    });

    it('MP3, MP4: thử phát trước, WebView2 không phát được thì không thêm (US-10)', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\bai nghe.mp3', 'D:\\Tai\\kieu la.mp4'], st);
      await done('Đã thêm 1 file. 1 file không thêm được.');
      expect((await tray()).textContent).toContain('App không phát được file này. Hãy đổi sang MP4 (H.264) hoặc MP3.');
      await vi.waitFor(() => expect(docRows('Nội dung')).toEqual(['bai ngheÂm thanh']));
    });

    it('PowerPoint và .doc: Office tạo PDF, chữ lấy từ bản đó; chuyển lỗi thì không thêm, file khác vẫn chạy (US-46)', async () => {
      const st = fakeRust();
      await openBook();
      read.length = 0;
      await addFiles(['D:\\Tai\\1 bai.pptx', 'D:\\Tai\\2 loi.pptx', 'D:\\Tai\\3 cu.doc'], st);
      await done('Đã thêm 2 file. 1 file không thêm được.');
      expect(calls('import_layout')).toHaveLength(3);
      expect(read).toHaveLength(2);
      expect(read.every((url) => url.endsWith('/layout'))).toBe(true);
      expect(calls('import_commit').map((a) => (a.converted as { page_count: number }).page_count)).toEqual([3, 3]);
      expect((await tray()).textContent).toContain('PowerPoint không chuyển được file này.');
      await vi.waitFor(() => expect(docRows('Nội dung')).toEqual(['1 baiPowerPoint, 3 slide', '3 cuWord']));
    });

    it('.xlsx không có Đúng bố cục vẫn thêm được, và nói vì sao (US-46)', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\may in.xlsx'], st);
      await done('Đã thêm 1 file.');
      expect((await tray()).textContent).toContain('Đã thêm. Không có Đúng bố cục: Excel cần một máy in.');
      expect(calls('import_commit')[0].converted).toBeNull();
    });

    it('trong lúc thêm có "Đang thêm 1/2" và nút Dừng; Dừng thì file đã xong được giữ, file còn lại bỏ qua', async () => {
      const st = fakeRust();
      await openBook();
      st.hold = 'import_commit';
      await addFiles(['D:\\Tai\\a.md', 'D:\\Tai\\b.md', 'D:\\Tai\\c.md'], st);

      const t = await tray();
      await vi.waitFor(() => expect(t.querySelector('header b')!.textContent).toBe('Đang thêm 1/3 vào Mục Nội dung'));
      expect(t.textContent).toContain('Vẫn đọc và bấm chỗ khác được');
      expect((screen.getByRole('button', { name: 'Thêm file' }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(within(t).getByRole('button', { name: 'Dừng' }));
      await act(async () => st.release());

      await done('Đã thêm 1 file.');
      expect(calls('import_begin')).toHaveLength(1);
      expect(t.textContent).toContain('Đã dừng, chưa thêm.');
      await vi.waitFor(() => expect(docRows('Nội dung')).toEqual(['aMarkdown']));
      fireEvent.click(within(t).getByRole('button', { name: 'Đóng' }));
      expect(screen.queryByRole('status', { name: 'Thêm file' })).toBeNull();
    });

    it('quá 100 file thì báo và chưa thêm file nào', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(Array.from({ length: 140 }, (_, i) => `D:\\Tai\\${i}.md`), st);
      expect(await screen.findByText('Mỗi lần thêm tối đa 100 file. Bạn đang chọn 140 file.')).toBeTruthy();
      expect(calls('import_begin')).toHaveLength(0);
    });

    it('Mục trống có ô kéo file vào kèm nút Chọn file; Mục có Tài liệu có nút Thêm file riêng', async () => {
      const st = fakeRust(['Cơ bản', 'Nâng cao']);
      await openBook();
      expect(section('Nâng cao').textContent).toContain('Kéo file vào đây');
      st.pick = ['D:\\Tai\\a.md'];
      fireEvent.click(within(section('Nâng cao')).getByRole('button', { name: 'Chọn file…' }));
      await done('Đã thêm 1 file.');
      expect(calls('import_begin')[0].target).toEqual({ section_id: 11 });
      fireEvent.click(within(await tray()).getByRole('button', { name: 'Đóng' }));

      st.pick = ['D:\\Tai\\b.md'];
      fireEvent.click(await within(section('Nâng cao')).findByRole('button', { name: 'Thêm file vào Mục Nâng cao' }));
      await done('Đã thêm 1 file.');
      await vi.waitFor(() => expect(docRows('Nâng cao')).toEqual(['aMarkdown', 'bMarkdown']));
    });

    it('bấm Hủy trong hộp chọn file thì không thêm gì', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles([], st);
      await vi.waitFor(() => expect(calls('import_pick')).toHaveLength(1));
      expect(screen.queryByRole('status', { name: 'Thêm file' })).toBeNull();
      expect(calls('import_begin')).toHaveLength(0);
    });
  });

  describe('Kéo thả từ File Explorer (US-09)', () => {
    it('thả lên Mục nào thì thêm vào Mục đó, lúc kéo qua thì Mục được tô đậm', async () => {
      fakeRust(['Cơ bản', 'Nâng cao']);
      await openBook();
      await vi.waitFor(() => expect(win.drop).not.toBeNull());
      const target = section('Nâng cao');
      document.elementFromPoint = () => target.querySelector('h2');

      act(() => win.drop!({ type: 'over', x: 10, y: 10, paths: [] }));
      expect(target.className).toContain('drop-on');
      act(() => win.drop!({ type: 'drop', x: 10, y: 10, paths: ['D:\\Tai\\Cheatsheet.md'] }));

      await done('Đã thêm 1 file.');
      expect(calls('import_begin')[0]).toEqual({ target: { section_id: 11 }, paths: ['D:\\Tai\\Cheatsheet.md'] });
      expect(target.className).not.toContain('drop-on');
    });

    it('thả ngoài Mục: Sách một Mục thì vào Mục đó, nhiều Mục thì nhắc thả vào một Mục', async () => {
      fakeRust(['Cơ bản', 'Nâng cao']);
      await openBook();
      await vi.waitFor(() => expect(win.drop).not.toBeNull());
      document.elementFromPoint = () => screen.getByRole('heading', { level: 1 });
      act(() => win.drop!({ type: 'drop', x: 1, y: 1, paths: ['D:\\Tai\\a.md'] }));
      expect(await screen.findByText('Hãy thả file vào một Mục.')).toBeTruthy();
      expect(calls('import_begin')).toHaveLength(0);
      cleanup();

      fakeRust();
      await openBook();
      await vi.waitFor(() => expect(win.drop).not.toBeNull());
      act(() => win.drop!({ type: 'drop', x: 1, y: 1, paths: ['D:\\Tai\\a.md'] }));
      await done('Đã thêm 1 file.');
    });

    it('ở màn hình chính thì không nhận file lẻ, nhắc mở một Sách', async () => {
      fakeRust();
      render(<App />);
      await screen.findByRole('list', { name: 'Sách' });
      act(() => win.drop!({ type: 'drop', x: 1, y: 1, paths: ['D:\\Tai\\a.md'] }));
      expect(await screen.findByText(/Hãy mở một Sách rồi thả file vào Mục/)).toBeTruthy();
      expect(calls('import_begin')).toHaveLength(0);
    });
  });

  describe('Thêm cả thư mục (US-47)', () => {
    const DIR = 'D:\\Tai\\Kubernetes';
    const plan: FolderPlan = {
      title: 'Kubernetes',
      sections: [
        { title: null, paths: [`${DIR}\\Mo dau.md`] },
        { title: 'Bài 2', paths: [`${DIR}\\Bài 2\\10.md`, `${DIR}\\Bài 2\\9.md`] },
        { title: 'Bài 10', paths: [`${DIR}\\Bài 10\\a.md`] },
      ],
      skipped: [{ ext: 'exe', count: 5 }, { ext: '', count: 2 }],
      unreadable: 1,
    };
    const titles = (st: ReturnType<typeof fakeRust>) => st.sections.map((s) => [s.title, s.docs.map((d) => d.title)]);
    const dropFolder = async () => {
      await vi.waitFor(() => expect(win.drop).not.toBeNull());
      document.elementFromPoint = () => null;
      act(() => win.drop!({ type: 'drop', x: 1, y: 1, paths: [DIR] }));
      return screen.findByRole('dialog');
    };

    it('kéo vào màn hình chính: xem trước, rồi thành Sách mới, mỗi thư mục con một Mục, đúng thứ tự', async () => {
      const st = fakeRust();
      st.folders[DIR] = plan;
      render(<App />);
      const dlg = await dropFolder();
      expect((within(dlg).getByLabelText('Tên Sách') as HTMLInputElement).value).toBe('Kubernetes');
      expect(within(dlg).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Nội dung1 file', 'Bài 22 file', 'Bài 101 file']);
      expect(dlg.textContent).toContain('Bỏ qua 7 file app không đọc được: .exe (5), không có đuôi (2). Không mở được 1 thư mục con.');
      expect(calls('book_create')).toHaveLength(0);

      fireEvent.click(within(dlg).getByRole('button', { name: 'Thêm 4 file' }));
      await done('Đã thêm 4 file.');
      expect(calls('book_create')).toHaveLength(1);
      expect(calls('book_create')[0]).toMatchObject({ title: 'Kubernetes', tags: [] });
      expect(titles(st)).toEqual([['Nội dung', ['Mo dau']], ['Bài 2', ['9', '10']], ['Bài 10', ['a']]]);
      expect(await screen.findByRole('heading', { level: 1, name: 'Kubernetes' })).toBeTruthy();
      await vi.waitFor(() => expect(docRows('Bài 10')).toEqual(['aMarkdown']));
    });

    it('bỏ chọn file nằm ngoài: Mục có sẵn của Sách mới mang tên thư mục con đầu tiên, không có Mục trống', async () => {
      const st = fakeRust();
      st.folders[DIR] = plan;
      st.pick = [DIR];
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: 'Thao tác với Thư viện' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Thêm cả thư mục' }));
      const dlg = await screen.findByRole('dialog');
      fireEvent.click(within(dlg).getByRole('checkbox', { name: /Nội dung/ }));
      fireEvent.click(within(dlg).getByRole('button', { name: 'Thêm 3 file' }));
      await done('Đã thêm 3 file.');
      expect(titles(st)).toEqual([['Bài 2', ['9', '10']], ['Bài 10', ['a']]]);
    });

    it('trong Sách đang mở thì thêm Mục mới ở cuối; bấm Dừng thì không tạo các Mục còn lại', async () => {
      const st = fakeRust();
      st.folders[DIR] = plan;
      await openBook();
      const dlg = await dropFolder();
      expect(dlg.textContent).toContain('Thêm cả thư mục vào Sách Học Docker');
      st.hold = 'import_commit';
      fireEvent.click(within(dlg).getByRole('button', { name: 'Thêm 4 file' }));
      const t = await tray();
      await vi.waitFor(() => expect(t.querySelector('header b')!.textContent).toBe('Đang thêm 1/4 vào Mục Kubernetes'));
      await vi.waitFor(() => expect(st.hold).toBeNull());
      fireEvent.click(within(t).getByRole('button', { name: 'Dừng' }));
      await act(async () => st.release());
      await done('Đã thêm 1 file.');
      expect(calls('book_create')).toHaveLength(0);
      expect(titles(st)).toEqual([['Nội dung', []], ['Kubernetes', ['Mo dau']]]);
    });

    it('thư mục không có file nào đọc được thì không thêm được gì', async () => {
      const st = fakeRust();
      st.folders[DIR] = { ...plan, sections: [], unreadable: 0 };
      render(<App />);
      const dlg = await dropFolder();
      expect(dlg.textContent).toContain('Thư mục này không có file nào app đọc được.');
      expect((within(dlg).getByRole('button', { name: 'Thêm 0 file' }) as HTMLButtonElement).disabled).toBe(true);
    });
  });

  describe('Từ chối file không đọc được (US-10)', () => {
    it('file lỗi ghi lý do, làm tiếp file sau; xong thì tổng kết kèm danh sách', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\a.md', 'D:\\Tai\\setup exe.pdf', 'D:\\Tai\\Hop dong password.pdf', 'D:\\Tai\\z.md'], st);

      await done('Đã thêm 2 file. 2 file không thêm được.');
      const t = await tray();
      const bad = [...t.querySelectorAll('li.bad')].map((li) => li.textContent);
      expect(bad).toEqual([
        'Hop dong password.pdfFile này có password. Hãy bỏ password rồi thêm lại.',
        'setup exe.pdfFile này không phải PDF.',
      ]);
      expect(calls('import_commit').find((c) => c.failure)).toMatchObject({ failure: 'password', converted: null });
      await vi.waitFor(() => expect(docRows('Nội dung')).toEqual(['aMarkdown', 'zMarkdown']));
    });

    it('thiếu ảnh thì vẫn thêm, kèm số ảnh và tên ảnh đầu tiên (US-12)', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\đủ.md', 'D:\\Tai\\thiếu 1.md', 'D:\\Tai\\thiếu 3.md'], st);
      await done('Đã thêm 3 file.');
      const t = await tray();
      const text = t.textContent!;
      expect(text).toContain('Đã thêm. Thiếu 1 ảnh: a b.png');
      expect(text).toContain('Đã thêm. Thiếu 3 ảnh: images/so-do.png, …');
      expect(text.match(/Thiếu/g)).toHaveLength(2);
    });

    it('PDF hỏng thì báo file hỏng', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\hong.pdf'], st);
      await done('Đã thêm 0 file. 1 file không thêm được.');
      expect((await tray()).textContent).toContain('Không mở được file, có thể file đã hỏng.');
    });
  });

  describe('Báo file trùng (US-11)', () => {
    it('báo đã có ở đâu, chờ chọn; Vẫn thêm thì thêm, Bỏ qua thì không', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\1 trung.md', 'D:\\Tai\\2 trung.md', 'D:\\Tai\\3.md'], st);

      const t = await tray();
      const dup = await within(t).findByText('File này đã có trong Sách Ghi chú công việc, Mục Nội dung.');
      const row = dup.closest('li')!;
      expect(calls('import_commit')).toHaveLength(0);
      fireEvent.click(within(row).getByRole('button', { name: 'Vẫn thêm' }));

      const second = await vi.waitFor(() => {
        const li = [...t.querySelectorAll('li.dup')][0];
        expect(li?.textContent).toContain('2 trung.md');
        return li as HTMLElement;
      });
      fireEvent.click(within(second).getByRole('button', { name: 'Bỏ qua' }));

      await done('Đã thêm 2 file.');
      expect(calls('import_commit').map((c) => c.allow_duplicate)).toEqual([true, false]);
      expect(calls('import_cancel')).toHaveLength(1);
      expect(t.textContent).toContain('Đã thêm. Trên đĩa vẫn một File gốc.');
      await vi.waitFor(() => expect(docRows('Nội dung')).toEqual(['1 trungMarkdown', '3Markdown']));
    });

    it('nhiều file trùng thì có ô làm vậy với các file trùng còn lại', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\1 trung.md', 'D:\\Tai\\2 trung.md', 'D:\\Tai\\3 trung.md'], st);
      const t = await tray();
      const row = (await within(t).findByText(/1 trung\.md/)).closest('li')!;
      await within(row).findByRole('button', { name: 'Bỏ qua' });
      fireEvent.click(within(row).getByLabelText('Làm vậy với các file trùng còn lại'));
      fireEvent.click(within(row).getByRole('button', { name: 'Bỏ qua' }));

      await done('Đã thêm 0 file.');
      expect(calls('import_cancel')).toHaveLength(3);
      expect(calls('import_commit')).toHaveLength(0);
    });

    it('file chỉ còn trong Thùng rác thì báo đang ở trong Thùng rác', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\rac.md'], st);
      const t = await tray();
      const row = (await within(t).findByText('File này đang ở trong Thùng rác.')).closest('li')!;
      expect(within(row).queryByLabelText('Làm vậy với các file trùng còn lại')).toBeNull();
      fireEvent.click(within(row).getByRole('button', { name: 'Vẫn thêm' }));
      await done('Đã thêm 1 file.');
      expect(calls('trash_restore')).toEqual([]);
    });

    it('bấm Khôi phục thì lấy lại đúng Tài liệu đó, không thêm file; file trùng chỗ khác vẫn hỏi', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\1 rac.md', 'D:\\Tai\\2 rac cu.md', 'D:\\Tai\\3 trung.md'], st);
      const t = await tray();
      const row = async (name: string) => (await within(t).findByText(name)).closest('li')!;
      const first = await row('1 rac.md');
      fireEvent.click(await within(first).findByLabelText('Làm vậy với các file trùng còn lại'));
      fireEvent.click(within(first).getByRole('button', { name: 'Khôi phục' }));
      const third = await row('3 trung.md');
      await within(third).findByRole('button', { name: 'Bỏ qua' });
      expect(within(third).queryByRole('button', { name: 'Khôi phục' })).toBeNull();
      expect(first.textContent).toContain('Đã khôi phục vào Học Docker › Nội dung.');
      fireEvent.click(within(third).getByRole('button', { name: 'Vẫn thêm' }));
      await done('Đã thêm 1 file. Đã khôi phục 2 file.');
      expect(calls('trash_restore')).toEqual([{ trash_id: 70, document_id: 90 }, { trash_id: 70, document_id: null }]);
      expect(calls('import_cancel')).toHaveLength(2);
      expect(docRows('Nội dung')).toContain('Lấy lạiMarkdown');
    });

    it('file là Bản cũ của một Tài liệu thì nói rõ của Tài liệu nào', async () => {
      const st = fakeRust();
      await openBook();
      await addFiles(['D:\\Tai\\rac cu.md'], st);
      expect(await within(await tray()).findByText('File này đang ở trong Thùng rác, là Bản cũ của Cài đặt.')).toBeTruthy();
    });
  });

  describe('Đóng cửa sổ khi đang thêm (US-13)', () => {
    it('hỏi "Đang thêm file. Vẫn đóng?": Chờ xong thì ở lại, Đóng thì đóng cửa sổ', async () => {
      const st = fakeRust();
      await openBook();
      expect(win.close).toBeNull();
      st.hold = 'import_commit';
      await addFiles(['D:\\Tai\\a.md'], st);
      await vi.waitFor(() => expect(win.close).not.toBeNull());

      act(() => win.close!());
      const d = await screen.findByRole('dialog', { name: 'Đang thêm file. Vẫn đóng?' });
      fireEvent.click(within(d).getByRole('button', { name: 'Chờ xong' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(win.closed).toBe(0);

      act(() => win.close!());
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Đóng' }));
      await vi.waitFor(() => expect(win.closed).toBe(1));

      await act(async () => st.release());
      await done('Đã thêm 1 file.');
      expect(win.close).toBeNull();
    });
  });
});
