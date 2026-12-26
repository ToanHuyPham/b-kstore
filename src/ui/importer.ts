/**
 * Một lượt Thêm file (US-09, US-10, US-11, US-13): chạy từng file một, file lỗi không kéo theo file khác.
 * Mỗi file: `import_begin` (Rust kiểm, chép vào tmp/), PDF thì pdf.js đọc số Trang và chữ, Word thì mammoth.js đổi sang HTML,
 * MP3, MP4 thì thử mở bằng trình phát của WebView2, file Office thì nhờ Office tạo bản PDF (US-46), rồi `import_commit`.
 * Gặp file trùng thì dừng chờ người dùng chọn Vẫn thêm hay Bỏ qua, để thứ tự trong Mục giữ đúng thứ tự tên.
 */
import type { ApiError } from './api';
import { importLayoutUrl, importUrl } from './bookdoc';
import { importBegin, importCancel, importCommit, importLayout, type ConvertFailure, type Converted, type DocKind } from './commands';

export type RowState = 'wait' | 'run' | 'ok' | 'dup' | 'skip' | 'bad';

/** Một file trong lượt thêm. `note` là câu hiện dưới tên file: lý do không thêm được, chỗ file trùng... */
export type ImportRow = { path: string; name: string; state: RowState; note: string; more: boolean };

export type ImportState = {
  sectionId: number;
  sectionTitle: string;
  rows: ImportRow[];
  /** Đang ở file thứ mấy, đếm từ 0. */
  index: number;
  done: boolean;
  stopping: boolean;
};

export type DupChoice = 'keep' | 'skip';

type Hooks = {
  onChange: (s: ImportState) => void;
  /** Vừa ghi xong một Tài liệu: đọc lại Mục lục. */
  onAdded: () => void;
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

/** Không đổi gì, chỉ thử xem WebView2 có phát được không. */
async function tryMedia(url: string, kind: 'audio' | 'video'): Promise<null> {
  const { checkMedia } = await import('../convert/media');
  await checkMedia(url, kind);
  return null;
}

const OFFICE_APP: Partial<Record<DocKind, string>> = { word: 'Word', sheet: 'Excel', slide: 'PowerPoint' };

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

  constructor(sectionId: number, sectionTitle: string, paths: string[], hooks: Hooks) {
    this.hooks = hooks;
    const rows = sortPaths(paths).map((path) => ({ path, name: baseName(path), state: 'wait' as RowState, note: '', more: false }));
    this.state = { sectionId, sectionTitle, rows, index: 0, done: false, stopping: false };
  }

  /** Chạy hết lượt. Không bao giờ ném lỗi: lỗi của từng file nằm ở `note`. */
  async run(): Promise<void> {
    const rows = this.state.rows;
    for (let i = 0; i < rows.length && !this.state.stopping; i++) {
      this.set({ index: i });
      const stopAll = await this.one(rows[i]);
      if (stopAll) break;
    }
    for (const r of rows) {
      if (r.state === 'wait') this.row(r, 'skip', 'Đã dừng, chưa thêm.');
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

  /** Thêm một file. Trả về `true` khi cả lượt phải dừng, ví dụ Mục vừa bị xóa. */
  private async one(r: ImportRow): Promise<boolean> {
    this.row(r, 'run', 'Đang kiểm và chép…');
    let itemId: string | null = null;
    try {
      const [item] = (await importBegin(this.state.sectionId, [r.path])).items;
      if (item.state === 'rejected' || !item.item_id) {
        this.row(r, 'bad', item.error?.message ?? 'Không thêm được file này.');
        return false;
      }
      itemId = item.item_id;
      let allow = false;
      if (item.state === 'duplicate') {
        const where = item.found_in
          ? `File này đã có trong Sách ${item.found_in.book}, Mục ${item.found_in.section}.`
          : 'File này đang ở trong Thùng rác.';
        const choice = this.forAll ?? (await this.ask(r, where));
        if (choice === 'skip' || this.state.stopping) {
          await importCancel([itemId]);
          this.row(r, 'skip', this.state.stopping ? 'Đã dừng, chưa thêm.' : 'Bỏ qua. ' + where);
          return false;
        }
        allow = true;
        this.row(r, 'run', 'Đang thêm…');
      }
      let converted: Converted | null = null;
      let failure: ConvertFailure | null = null;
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
      const onlyLayout = item.kind === 'slide' || /\.doc$/i.test(item.file_name);
      if (item.kind === 'pdf') {
        this.row(r, 'run', 'Đang đọc PDF…');
        await read(readPdf, importUrl(itemId));
      } else if (item.kind === 'word' && !onlyLayout) {
        this.row(r, 'run', 'Đang đọc Word…');
        await read(readDocx, importUrl(itemId));
      }
      if (item.kind === 'audio' || item.kind === 'video') {
        const kind = item.kind;
        this.row(r, 'run', 'Đang thử phát…');
        await read((url) => tryMedia(url, kind), importUrl(itemId));
      }
      const app = item.kind && OFFICE_APP[item.kind];
      let note = '';
      if (app && !failure && !this.state.stopping) {
        if (!/\.csv$/i.test(item.file_name)) this.row(r, 'run', `Đang nhờ ${app} tạo bản Đúng bố cục…`);
        const layout = await importLayout(itemId);
        if (layout.note) note = ` ${layout.note}`;
        if (onlyLayout) await read(readPdf, importLayoutUrl(itemId));
      }
      if (this.state.stopping && !failure) {
        await importCancel([itemId]);
        this.row(r, 'skip', 'Đã dừng, chưa thêm.');
        return false;
      }
      const { missing_images } = await importCommit(itemId, allow, converted, failure);
      this.row(r, 'ok', (allow ? 'Đã thêm. Trên đĩa vẫn một File gốc.' : 'Đã thêm.') + missingNote(missing_images) + note);
      this.hooks.onAdded();
      return false;
    } catch (e) {
      const err = e as ApiError;
      this.row(r, 'bad', err.message);
      // Mục không còn thì các file sau cũng không thêm được.
      if (err.code === 'ITEM_IN_TRASH' || err.code === 'NOT_FOUND') {
        for (const rest of this.state.rows) if (rest.state === 'wait') this.row(rest, 'bad', err.message);
        return true;
      }
      return false;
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

/** Câu tóm tắt cuối lượt, ví dụ "Đã thêm 11 file. 1 file không thêm được." */
export function summary(s: ImportState): string {
  const ok = s.rows.filter((r) => r.state === 'ok').length;
  const bad = s.rows.filter((r) => r.state === 'bad').length;
  return `Đã thêm ${ok} file.` + (bad ? ` ${bad} file không thêm được.` : '');
}
