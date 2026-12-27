/**
 * Một lượt Thêm file (US-09, US-10, US-11, US-13): chạy từng file một, file lỗi không kéo theo file khác.
 * Thay file (US-27) là một lượt chỉ có một file, nơi nhận là một Tài liệu.
 * Mỗi file: `import_begin` (Rust kiểm, chép vào tmp/), PDF thì pdf.js đọc số Trang và chữ, Word thì mammoth.js đổi sang HTML,
 * MP3, MP4 thì thử mở bằng trình phát của WebView2, file Office thì nhờ Office tạo bản PDF (US-46), rồi `import_commit`.
 * Thêm cả thư mục (US-47) là một lượt nhiều nhóm, mỗi nhóm vào một Mục, Mục chỉ tạo khi tới file đầu tiên của nó.
 * Gặp file trùng thì dừng chờ người dùng chọn Vẫn thêm hay Bỏ qua, để thứ tự trong Mục giữ đúng thứ tự tên.
 */
import type { ApiError } from './api';
import { lostBookmarksText, restoredText } from './text';
import { importLayoutUrl, importUrl, playableUrl } from './bookdoc';
import { OFFICE_NAME } from './system';
import { importBegin, importCancel, importCommit, importLayout, trashRestore, type ConvertFailure, type Converted, type DocKind, type ImportTarget } from './commands';

export type RowState = 'wait' | 'run' | 'ok' | 'dup' | 'skip' | 'bad';

/** Các file cùng vào một nơi. `open` chạy một lần khi tới file đầu tiên, trả về nơi nhận. */
export type ImportGroup = { place: string; paths: string[]; open: () => Promise<ImportTarget> };

/** Một file trong lượt thêm. `note` là câu hiện dưới tên file: lý do không thêm được, chỗ file trùng... */
export type ImportRow = {
  path: string;
  name: string;
  group: ImportGroup;
  state: RowState;
  note: string;
  more: boolean;
  /** File trùng nằm trong Thùng rác, khôi phục được thay cho thêm mới. */
  inTrash: boolean;
  /** Đã khôi phục từ Thùng rác, không thêm. */
  restored: boolean;
};

export type ImportState = {
  /** Lượt này là Thay file chứ không phải Thêm file. */
  replacing: boolean;
  /** Tên Mục nhận file đang thêm, hoặc tên Tài liệu được Thay file. */
  place: string;
  /** Số Bookmark không còn đúng vị trí sau khi Thay file. */
  lostBookmarks: number;
  rows: ImportRow[];
  /** Đang ở file thứ mấy, đếm từ 0. */
  index: number;
  done: boolean;
  stopping: boolean;
};

export type DupChoice = 'keep' | 'skip' | 'restore';

type Hooks = {
  onChange: (s: ImportState) => void;
  /** Vừa ghi xong Tài liệu này: đọc lại Mục lục. */
  onAdded: (documentId: number) => void;
  /** Vừa khôi phục Tài liệu này, hoặc một Bản cũ của nó, thay cho thêm file. */
  onRestored: (documentId: number) => void;
};

/** pdf.js chỉ nạp khi gặp file PDF đầu tiên, để mở app không phải chờ nó. */
async function readPdf(url: string): Promise<Converted> {
  const { readPdfText } = await import('../convert/pdfText');
  return readPdfText(url);
}

/** mammoth.js cũng vậy: chỉ nạp khi gặp file Word đầu tiên. */
async function readDocx(url: string): Promise<Converted> {
  const { readWord } = await import('../convert/word');
  return readWord(url);
}

/** Không đổi gì, chỉ thử xem khung web có phát được không. */
async function tryMedia(url: string, kind: 'audio' | 'video'): Promise<null> {
  const { checkMedia } = await import('../convert/media');
  await checkMedia(await playableUrl(url), kind);
  return null;
}

const OFFICE_APP: Partial<Record<DocKind, string>> = { word: OFFICE_NAME.word, sheet: OFFICE_NAME.excel, slide: OFFICE_NAME.powerpoint };

/**
 * Đọc một file đã nhận để gửi kèm `import_commit`: PDF thì số Trang và chữ, Word thì HTML, âm thanh và video thì thử phát,
 * file Office thì nhờ Office tạo bản PDF. `failure` là không mở được file; `note` là lý do không có Đúng bố cục.
 * `say` báo đang làm gì; `stopped` là người dùng đã bấm Dừng, lúc đó không nhờ Office nữa.
 */
export async function convertItem(
  item: { item_id: string; file_name: string; kind: DocKind | null },
  say: (doing: string) => void = () => {},
  stopped: () => boolean = () => false,
): Promise<{ converted: Converted | null; failure: ConvertFailure | null; note: string | null }> {
  const { item_id: id, kind } = item;
  let converted: Converted | null = null;
  let failure: ConvertFailure | null = null;
  let note: string | null = null;
  const read = async (reader: (url: string) => Promise<Converted | null>, url: string) => {
    try {
      converted = await reader(url);
    } catch (e) {
      // PdfUnreadable, checkMedia cho biết lý do; lỗi khác cũng coi như không mở được file.
      const { reason } = e as { reason?: unknown };
      failure = reason === 'password' || reason === 'unsupported' ? reason : 'corrupt';
    }
  };
  // PowerPoint và .doc chỉ đọc bằng bản PDF, nên số Trang và chữ lấy từ bản đó.
  const onlyLayout = kind === 'slide' || /\.doc$/i.test(item.file_name);
  if (kind === 'pdf') {
    say('Đang đọc PDF…');
    await read(readPdf, importUrl(id));
  } else if (kind === 'word' && !onlyLayout) {
    say('Đang đọc Word…');
    await read(readDocx, importUrl(id));
  } else if (kind === 'audio' || kind === 'video') {
    say('Đang thử phát…');
    await read((url) => tryMedia(url, kind), importUrl(id));
  }
  const app = kind && OFFICE_APP[kind];
  if (app && !failure && !stopped()) {
    if (!/\.csv$/i.test(item.file_name)) say(`Đang nhờ ${app} tạo bản Đúng bố cục…`);
    note = (await importLayout(id)).note;
    if (onlyLayout) await read(readPdf, importLayoutUrl(id));
  }
  return { converted, failure, note };
}

const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });

/** Tên file từ đường dẫn Windows hay POSIX. */
export const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Xếp theo tên với số đọc như số: 1, 2, 10. */
export const sortPaths = (paths: string[]) =>
  [...paths].sort((a, b) => collator.compare(baseName(a), baseName(b)) || (baseName(a) < baseName(b) ? -1 : 1));

/** Đang chạy một lượt thêm. Giao diện gọi `stop` khi bấm Dừng, `decide` khi chọn cho file trùng. */
export class ImportRun {
  state: ImportState;
  private decision: ((c: DupChoice) => void) | null = null;
  /** Chọn "Làm vậy với các file trùng còn lại". */
  private forAll: DupChoice | null = null;
  private readonly hooks: Hooks;
  /** Nơi nhận của các nhóm đã mở. */
  private readonly targets = new Map<ImportGroup, ImportTarget>();

  constructor(groups: ImportGroup[], replacing: boolean, hooks: Hooks) {
    this.hooks = hooks;
    const rows = groups.flatMap((group) =>
      sortPaths(group.paths).map(
        (path): ImportRow => ({ path, name: baseName(path), group, state: 'wait', note: '', more: false, inTrash: false, restored: false }),
      ),
    );
    this.state = { replacing, place: groups[0].place, lostBookmarks: 0, rows, index: 0, done: false, stopping: false };
  }

  /** Chạy hết lượt. Không bao giờ ném lỗi: lỗi của từng file nằm ở `note`. */
  async run(): Promise<void> {
    const rows = this.state.rows;
    for (let i = 0; i < rows.length && !this.state.stopping; i++) {
      if (rows[i].state !== 'wait') continue;
      this.set({ index: i, place: rows[i].group.place });
      await this.one(rows[i]);
    }
    for (const r of rows) {
      if (r.state === 'wait') this.row(r, 'skip', this.stopped());
    }
    this.set({ done: true, stopping: false });
  }

  /** Bấm Dừng: file đã xong được giữ, file còn lại bỏ qua. */
  stop() {
    this.set({ stopping: true });
    this.decision?.('skip');
  }

  /** Chọn cho file trùng đang chờ. `forAll` là có đánh dấu "Làm vậy với các file trùng còn lại". */
  decide(choice: DupChoice, forAll: boolean) {
    if (forAll) this.forAll = choice;
    this.decision?.(choice);
  }

  /** Thêm một file. Không vào được Mục, ví dụ Mục vừa bị xóa, thì các file còn lại của Mục đó cũng bỏ. */
  private async one(r: ImportRow): Promise<void> {
    this.row(r, 'run', 'Đang kiểm và chép…');
    let itemId: string | null = null;
    let target = this.targets.get(r.group);
    try {
      if (!target) this.targets.set(r.group, (target = await r.group.open()));
      const [item] = (await importBegin(target, [r.path])).items;
      if (item.state === 'rejected' || !item.item_id) {
        this.row(r, 'bad', item.error?.message ?? 'Không dùng được file này.');
        return;
      }
      itemId = item.item_id;
      let allow = false;
      if (item.state === 'duplicate') {
        const where = item.found_in
          ? `File này đã có trong Sách ${item.found_in.book}, Mục ${item.found_in.section}.`
          : item.in_trash?.old_version_of
            ? `File này đang ở trong Thùng rác, là Bản cũ của ${item.in_trash.old_version_of}.`
            : 'File này đang ở trong Thùng rác.';
        r.inTrash = item.in_trash !== null;
        // Đã chọn Khôi phục cho mọi file, mà file này không nằm trong Thùng rác thì vẫn phải hỏi.
        const known = this.forAll === 'restore' && !r.inTrash ? null : this.forAll;
        const choice = known ?? (await this.ask(r, where));
        if (choice === 'skip' || this.state.stopping) {
          await importCancel([itemId]);
          this.row(r, 'skip', this.state.stopping ? this.stopped() : 'Bỏ qua. ' + where);
          return;
        }
        if (choice === 'restore' && item.in_trash) {
          await importCancel([itemId]);
          itemId = null;
          const back = await trashRestore(item.in_trash.trash_id, item.in_trash.document_id);
          r.restored = true;
          this.row(r, 'ok', restoredText(back));
          if (back.document_id !== null) this.hooks.onRestored(back.document_id);
          return;
        }
        allow = true;
        this.row(r, 'run', 'Đang thêm…');
      }
      const { converted, failure, note } = await convertItem(
        { ...item, item_id: itemId },
        (doing) => this.row(r, 'run', doing),
        () => this.state.stopping,
      );
      if (this.state.stopping && !failure) {
        await importCancel([itemId]);
        this.row(r, 'skip', this.stopped());
        return;
      }
      const { document, missing_images, lost_bookmarks } = await importCommit(itemId, allow, converted, failure);
      const added = this.state.replacing ? 'Bản trước nằm trong Bản cũ 30 ngày.' : allow ? 'Đã thêm. Trên đĩa vẫn một File gốc.' : 'Đã thêm.';
      this.set({ lostBookmarks: lost_bookmarks });
      this.row(r, 'ok', added + missingNote(missing_images) + (note ? ` ${note}` : ''));
      this.hooks.onAdded(document.id);
      return;
    } catch (e) {
      const err = e as ApiError;
      this.row(r, 'bad', err.message);
      // Ghi lỗi thì Rust đã bỏ file; lỗi trước đó thì file còn trong tmp/.
      if (itemId) void importCancel([itemId]).catch(() => {});
      // Mục không còn thì các file sau cũng không thêm được.
      if (!target || err.code === 'ITEM_IN_TRASH' || err.code === 'NOT_FOUND') {
        for (const x of this.state.rows) if (x.group === r.group && x.state === 'wait') this.row(x, 'bad', err.message);
      }
    }
  }

  private ask(r: ImportRow, where: string): Promise<DupChoice> {
    const more = this.state.rows.some((x) => x !== r && x.state === 'wait');
    r.more = more;
    this.row(r, 'dup', where);
    return new Promise((resolve) => {
      this.decision = (c) => {
        this.decision = null;
        resolve(c);
      };
    });
  }

  private stopped() {
    return this.state.replacing ? 'Đã dừng, chưa thay.' : 'Đã dừng, chưa thêm.';
  }

  private row(r: ImportRow, state: RowState, note: string) {
    r.state = state;
    r.note = note;
    this.set({});
  }

  private set(patch: Partial<ImportState>) {
    this.state = { ...this.state, ...patch, rows: [...this.state.rows] };
    this.hooks.onChange(this.state);
  }
}

/** Phần báo ảnh thiếu (US-12), ví dụ " Thiếu 3 ảnh: images/so-do.png, …". Đủ ảnh thì trống. */
function missingNote(images: string[]): string {
  if (images.length === 0) return '';
  return ` Thiếu ${images.length} ảnh: ${images[0]}${images.length > 1 ? ', …' : ''}`;
}

/** Câu tóm tắt cuối lượt, ví dụ "Đã thêm 11 file. 1 file không thêm được.", "Đã thay file. 1 Bookmark không còn đúng vị trí." */
export function summary(s: ImportState): string {
  if (s.replacing) {
    if (!s.rows.some((r) => r.state === 'ok')) return 'Chưa thay file. Bản cũ vẫn đang dùng.';
    return 'Đã thay file.' + lostBookmarksText(s.lostBookmarks);
  }
  const restored = s.rows.filter((r) => r.restored).length;
  const ok = s.rows.filter((r) => r.state === 'ok').length - restored;
  const bad = s.rows.filter((r) => r.state === 'bad').length;
  const back = restored ? ` Đã khôi phục ${restored} file.` : '';
  return ((ok || !restored ? `Đã thêm ${ok} file.` : '') + back + (bad ? ` ${bad} file không thêm được.` : '')).trim();
}
