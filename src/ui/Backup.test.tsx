import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import type { ErrorShape } from './api';
import { App } from './App';
import type { BackupLine, BackupStatus, Snapshot } from './commands';
import { NO_WARNING } from './testBackup';
import { backupLineText, backupWarning } from './text';
import type { JobProgress } from './windowEvents';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const invokeMock = vi.mocked(invoke);

const events = vi.hoisted(() => ({
  progress: new Set<(e: JobProgress) => void>(),
  done: new Set<(e: ErrorShape | null) => void>(),
  close: new Set<() => void>(),
  closed: 0,
}));
vi.mock('./windowEvents', () => {
  const on = <T,>(set: Set<T>) => (f: T) => (set.add(f), () => void set.delete(f));
  return {
    onDocumentChanged: () => () => {},
    onFileDrop: () => () => {},
    onJobProgress: on(events.progress),
    onBackupDone: on(events.done),
    onCloseRequested: on(events.close),
    closeWindow: async () => void events.closed++,
  };
});

type Args = Record<string, unknown>;
const line = (x: Partial<BackupLine>): BackupLine => ({
  folder: 'E:\\Backup',
  status: 'ok',
  // Không ghi múi giờ, để giờ hiện ra như nhau ở mọi máy.
  started_at: '2026-12-25T08:30:00',
  finished_at: '2026-12-25T08:31:00',
  files_missing: 0,
  error_code: null,
  ...x,
});
const MISSING = line({ status: 'failed', error_code: 'BACKUP_FOLDER_MISSING' });
const snapshot = (day: number, x: Partial<Snapshot> = {}): Snapshot => ({
  path: `E:\\Backup\\${day}`,
  created_at: `2026-12-${day}T08:31:00`,
  library_path: 'C:\\BokStorage',
  book_count: 3,
  document_count: 12,
  size_bytes: 5 * 1024 ** 2,
  ...x,
});

const button = (name: string | RegExp) => screen.findByRole<HTMLButtonElement>('button', { name });
const click = async (name: string | RegExp) => fireEvent.click(await button(name));
const calls = (cmd: string) => invokeMock.mock.calls.filter(([c]) => c === cmd).map(([, a]) => a);
const settle = () => act(async () => {});

/** Thư viện trống. `st.status` là tình trạng backup hiện tại. */
function rust(status: Partial<BackupStatus>, more: Record<string, (a: Args) => unknown> = {}) {
  const st = { status: { ...NO_WARNING, ...status } };
  const handlers: Record<string, (a: Args) => unknown> = {
    app_state: () => ({ screen: 'home', library_path: 'C:\\BokStorage' }),
    window_backdrop: () => 'solid',
    home_get: () => ({ continue_reading: null, drafts: [] }),
    settings_get: () => ({ books_sort: 'recent', theme: 'system', font_size: 18, pdf_zoom: 'fit-page', play_rate: 1 }),
    settings_update: () => null,
    books_list: () => [],
    tags_list: () => [],
    library_check_path: () => ({ onedrive: false, error: null }),
    backup_status: () => st.status,
    backup_run: () => void (st.status = { ...st.status, last: line({ status: 'running', finished_at: null }) }),
    ...more,
  };
  invokeMock.mockImplementation(async (cmd, args) => handlers[cmd]?.((args ?? {}) as Args));
  /** Rust báo backup xong. */
  const done = (error: ErrorShape | null, next: Partial<BackupStatus>) =>
    act(async () => {
      st.status = { ...st.status, ...next };
      events.done.forEach((f) => f(error));
    });
  return { st, handlers, done };
}
const reject = (code: string, message: string) => () => {
  throw { code, message, details: null };
};

beforeEach(() => {
  invokeMock.mockReset();
  events.closed = 0;
});
afterEach(cleanup);

describe('Câu chữ về backup', () => {
  it('Lần cuối ghi giờ và kết quả', () => {
    expect(backupLineText(line({}))).toBe('25/12/2026 08:31, thành công');
    expect(backupLineText(line({ files_missing: 2 }))).toBe('25/12/2026 08:31, thành công, thiếu 2 file đã mất hoặc hỏng trong Thư viện');
    expect(backupLineText(MISSING)).toBe('25/12/2026 08:31, không thành công: không thấy thư mục E:\\Backup');
  });

  it('dải vàng chỉ có khi chưa chọn thư mục hoặc quá 7 ngày', () => {
    expect(backupWarning({ ...NO_WARNING, last: MISSING })).toBeNull();
    expect(backupWarning({ ...NO_WARNING, folder: null })).toMatch(/^Bạn chưa chọn thư mục backup\./);
    expect(backupWarning({ ...NO_WARNING, last: MISSING, warn_days: 9 })).toBe(
      'Đã 9 ngày chưa backup được. Lý do: không thấy thư mục E:\\Backup.',
    );
    expect(backupWarning({ ...NO_WARNING, last: line({}), warn_days: 9 })).toBe('Đã 9 ngày chưa backup được.');
  });
});

describe('Dải vàng ở màn hình chính (US-34)', () => {
  it('chưa chọn thư mục: chọn xong thì backup luôn, xong thì mất dải; cùng ổ thì nhắc', async () => {
    const { st, done, handlers } = rust({ folder: null }, { folder_pick: () => 'C:\\Backup' });
    handlers.settings_update = () => void (st.status = { ...st.status, folder: 'C:\\Backup', same_drive: true });
    render(<App />);
    expect((await screen.findByRole('note')).textContent).toContain('Bạn chưa chọn thư mục backup.');
    expect(screen.queryByRole('button', { name: 'Backup ngay' })).toBeNull();
    await click('Chọn thư mục backup');
    await vi.waitFor(() => expect(calls('backup_run')).toHaveLength(1));
    expect(calls('settings_update')).toEqual([{ changes: { backup_folder: 'C:\\Backup' } }]);
    await done(null, { last: line({}), last_ok: line({}) });
    expect(screen.queryByRole('note')).toBeNull();
    await screen.findByText('Đã backup xong. Nên chọn ổ khác hoặc USB, vì hỏng ổ này là mất cả hai.');
    expect(screen.getByText('Backup: 25/12/2026 08:31')).toBeTruthy();
  });

  it('không thấy thư mục: Backup ngay báo lý do, dải vẫn còn; cắm lại rồi backup được thì mất', async () => {
    const { done, handlers } = rust({ last: MISSING, warn_days: 8 });
    const run = handlers.backup_run;
    handlers.backup_run = reject('BACKUP_FOLDER_MISSING', 'Không thấy thư mục E:\\Backup. Hãy cắm ổ đĩa rồi thử lại.');
    render(<App />);
    expect(await button('Đổi thư mục')).toBeTruthy();
    await click('Backup ngay');
    expect((await screen.findByRole('alert')).textContent).toBe('Không thấy thư mục E:\\Backup. Hãy cắm ổ đĩa rồi thử lại.');
    expect(screen.getByRole('note').textContent).toContain('Đã 8 ngày chưa backup được. Lý do: không thấy thư mục E:\\Backup.');

    handlers.backup_run = run;
    await click('Backup ngay');
    expect((await button('Đang backup…')).disabled).toBe(true);
    await done(null, { last: line({}), last_ok: line({}), warn_days: null });
    expect(screen.queryByRole('note')).toBeNull();
    await screen.findByText('Đã backup xong.');
  });

  it('lần tự backup mỗi ngày thì không báo gì', async () => {
    const { done } = rust({});
    render(<App />);
    await screen.findByRole('heading', { name: 'Thư viện' });
    await settle();
    await done({ code: 'DISK_LOW', message: 'Không đủ chỗ.', details: null }, { last: line({ status: 'failed', error_code: 'DISK_LOW' }) });
    expect(document.querySelector('.toast')).toBeNull();
  });
});

describe('Backup trong Cài đặt (US-33)', () => {
  const open = async () => {
    render(<App />);
    await click('Cài đặt');
    return within(await screen.findByRole('region', { name: 'Backup' }));
  };

  it('có thư mục, cảnh báo cùng ổ, Lần cuối, tiến độ lúc đang chạy', async () => {
    const { done } = rust({ same_drive: true, last: MISSING, last_ok: line({ finished_at: '2026-12-24T07:05:00' }) });
    const box = await open();
    box.getByText('E:\\Backup');
    box.getByText('Nên chọn ổ khác hoặc USB, vì hỏng ổ này là mất cả hai.');
    box.getByText('Lần cuối: 25/12/2026 08:31, không thành công: không thấy thư mục E:\\Backup');
    box.getByText('Lần thành công gần nhất: 24/12/2026 07:05');
    await click('Backup ngay');
    await box.findByText('Đang backup…');
    act(() => events.progress.forEach((f) => f({ job: 'backup', done: 3, total: 12 })));
    box.getByText('Đang backup: 3/12 file');
    expect(box.getByRole<HTMLButtonElement>('button', { name: 'Khôi phục từ backup…' }).disabled).toBe(true);
    await done(null, { last: line({}), last_ok: line({}) });
    box.getByText('Lần cuối: 25/12/2026 08:31, thành công');
  });

  it('chọn thư mục nằm trong Thư viện thì báo, không backup; bấm Hủy thì không làm gì', async () => {
    const { handlers } = rust({}, { folder_pick: () => 'C:\\BokStorage\\b' });
    handlers.settings_update = reject('BACKUP_FOLDER_INVALID', 'Thư mục backup không được nằm trong Thư viện.');
    await open();
    await click('Đổi thư mục');
    expect((await screen.findByRole('alert')).textContent).toBe('Thư mục backup không được nằm trong Thư viện.');
    handlers.folder_pick = () => null;
    await click('Đổi thư mục');
    await vi.waitFor(() => expect(calls('folder_pick')).toHaveLength(2));
    await settle();
    expect(calls('settings_update')).toHaveLength(1);
    expect(calls('backup_run')).toEqual([]);
  });
});

describe('Khôi phục từ backup (US-35)', () => {
  const START = { screen: 'start', suggested_path: 'C:\\Users\\u\\BokStorage' };
  const NEW = { state: { screen: 'home', library_path: 'D:\\Moi' }, damaged: [], covers: [], missing_backup_folder: null };
  const dialog = async () => within(await screen.findByRole('dialog', { name: 'Khôi phục từ backup' }));
  /** `folder_pick` trả lần lượt các đường dẫn này. */
  const picks = (...paths: string[]) => ({ folder_pick: () => paths.shift() ?? null });

  it('từ màn hình Bắt đầu: chọn thư mục backup, chọn một bản, chọn thư mục trống, rồi mở Thư viện mới', async () => {
    const all = [snapshot(25), snapshot(24, { book_count: 2 })];
    let finish = (_: unknown) => {};
    rust({}, {
      ...picks('E:\\Backup', 'D:\\Moi'),
      app_state: () => START,
      backup_snapshots: () => all,
      backup_restore: () => new Promise((r) => (finish = r)),
    });
    render(<App />);
    await click('Khôi phục từ backup');
    const d = await dialog();
    await click('Chọn thư mục backup');
    const newest = await d.findByRole<HTMLInputElement>('radio', { name: /^25/ });
    expect(newest.checked).toBe(true);
    expect(newest.closest('label')!.textContent).toBe('25/12/2026 08:31, 3 Sách, 12 Tài liệu, 5 MB');
    fireEvent.click(d.getByRole('radio', { name: /^24/ }));
    const go = d.getByRole<HTMLButtonElement>('button', { name: 'Khôi phục' });
    expect(go.disabled).toBe(true);
    fireEvent.click(d.getByRole('button', { name: 'Chọn thư mục' }));
    await vi.waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    await d.findByText('Đang kiểm bản backup…');
    act(() => events.progress.forEach((f) => f({ job: 'restore', done: 4, total: 9 })));
    d.getByText('Đang khôi phục: 4/9 file');
    expect(calls('backup_restore')).toEqual([{ snapshot: 'E:\\Backup\\24', path: 'D:\\Moi' }]);

    // Bấm đóng cửa sổ giữa chừng thì hỏi.
    act(() => events.close.forEach((f) => f()));
    d.getByText('Đang khôi phục. Đóng app bây giờ thì phải làm lại từ đầu.');
    expect(events.closed).toBe(0);
    await click('Vẫn đóng app');
    expect(events.closed).toBe(1);

    await act(async () => finish(NEW));
    expect(await screen.findByRole('heading', { name: 'Thư viện' })).toBeTruthy();
    const result = await dialog();
    result.getByText('Đã khôi phục đủ mọi Sách và Tài liệu.');
    result.getByText('Thư viện nằm ở D:\\Moi.');
    await click('Đóng');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('không có bản nào, thư mục đích có file, không đủ chỗ: báo và chưa đổi Thư viện', async () => {
    const { handlers } = rust({}, {
      ...picks('E:\\Trong', 'E:\\Backup', 'D:\\Co file', 'D:\\Moi'),
      app_state: () => START,
      backup_snapshots: reject('BACKUP_NOT_FOUND', 'Không thấy bản backup nào trong thư mục này.'),
      backup_restore: reject('DISK_LOW', 'Không đủ chỗ. Cần 90 MB, còn 12 MB.'),
    });
    render(<App />);
    await click('Khôi phục từ backup');
    const d = await dialog();
    await click('Chọn thư mục backup');
    expect((await d.findByRole('alert')).textContent).toBe('Không thấy bản backup nào trong thư mục này.');
    expect(d.queryByRole('radio')).toBeNull();

    handlers.backup_snapshots = () => [snapshot(25), snapshot(24, { library_path: 'D:\\Khac' })];
    await click('Chọn thư mục backup');
    // Hai Thư viện khác nhau thì ghi rõ bản nào của Thư viện nào.
    expect(await d.findByText('D:\\Khac')).toBeTruthy();
    const full = 'Thư mục này đang có file khác. Hãy chọn thư mục trống.';
    handlers.library_check_path = () => ({ onedrive: false, error: { code: 'DIR_NOT_EMPTY', message: full, details: null } });
    fireEvent.click(d.getByRole('button', { name: 'Chọn thư mục' }));
    await d.findByText(full);
    expect(d.getByRole<HTMLButtonElement>('button', { name: 'Khôi phục' }).disabled).toBe(true);

    handlers.library_check_path = () => ({ onedrive: false, error: null });
    fireEvent.click(d.getByRole('button', { name: 'Chọn thư mục' }));
    await vi.waitFor(() => expect(d.getByRole<HTMLButtonElement>('button', { name: 'Khôi phục' }).disabled).toBe(false));
    fireEvent.click(d.getByRole('button', { name: 'Khôi phục' }));
    await d.findByText('Không đủ chỗ. Cần 90 MB, còn 12 MB.');
    fireEvent.click(d.getByRole('button', { name: 'Hủy' }));
    expect(screen.getByRole('heading', { name: 'Bắt đầu' })).toBeTruthy();
  });

  it('từ Cài đặt: hiện sẵn các bản của thư mục backup, xong thì kể Tài liệu mất File gốc và nhắc chọn lại thư mục', async () => {
    const { handlers } = rust({}, {
      ...picks('D:\\Moi', 'F:\\Backup'),
      backup_snapshots: () => [snapshot(25)],
      backup_restore: () => ({ ...NEW, damaged: ['Cài đặt', 'Volume (chỉ Bản cũ)'], covers: ['Học Docker'], missing_backup_folder: 'E:\\Backup' }),
    });
    render(<App />);
    await screen.findByRole('heading', { name: 'Thư viện' });
    await settle();
    await click('Cài đặt');
    await click('Khôi phục từ backup…');
    const d = await dialog();
    await d.findByRole('radio');
    expect(calls('backup_snapshots')).toEqual([{ folder: 'E:\\Backup' }]);
    fireEvent.click(d.getByRole('button', { name: 'Chọn thư mục' }));
    await vi.waitFor(() => expect(d.getByRole<HTMLButtonElement>('button', { name: 'Khôi phục' }).disabled).toBe(false));
    fireEvent.click(d.getByRole('button', { name: 'Khôi phục' }));

    await screen.findByText('Đã khôi phục, 2 Tài liệu mất File gốc.');
    const lost = within(screen.getByRole('list', { name: 'Tài liệu mất File gốc' })).getAllByRole('listitem');
    expect(lost.map((l) => l.textContent)).toEqual(['Cài đặt', 'Volume (chỉ Bản cũ)']);
    screen.getByText('Sách mất ảnh bìa: Học Docker.');
    screen.getByText('Không thấy thư mục backup cũ E:\\Backup trên máy này. Hãy chọn lại.');
    handlers.settings_update = () => null;
    await click('Chọn thư mục backup');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls('settings_update')).toEqual([{ changes: { backup_folder: 'F:\\Backup' } }]);
    expect(calls('backup_run')).toHaveLength(1);
  });
});
