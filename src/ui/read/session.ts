import type { ApiError } from '../api';
import { readingSave, readingSetStatus, type Position, type ReadStatus } from '../commands';

/** Ngừng cuộn bấy lâu thì ghi Chỗ đang đọc. Spec cho chậm nhất 2 giây. */
const SAVE_AFTER_MS = 1000;
/** Ở cuối Tài liệu đủ bấy lâu thì thành Đã đọc (US-20). */
const DONE_AFTER_MS = 3000;

type Hooks = { onStatus: (s: ReadStatus) => void; onError: (e: ApiError) => void };

/** Một lần mở Tài liệu: ghi Chỗ đang đọc và tự đổi sang Đã đọc. */
export class ReadingSession {
  private readonly documentId: number;
  private readonly hooks: Hooks;
  private status: ReadStatus;
  private pending: Position | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private doneTimer: ReturnType<typeof setTimeout> | undefined;
  /** Người dùng vừa tự đổi Trạng thái đọc: lần mở này thôi tự đổi. */
  private manual = false;

  constructor(documentId: number, status: ReadStatus, hooks: Hooks) {
    this.documentId = documentId;
    this.status = status;
    this.hooks = hooks;
  }

  /** Người dùng vừa cuộn tới `position`. */
  moved(position: Position) {
    this.pending = position;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_AFTER_MS);
  }

  /** Đang ở cuối Tài liệu hay không. Rời cuối trước 3 giây thì tính lại từ đầu. */
  atEnd(end: boolean) {
    if (!end || this.manual || this.status === 'done') {
      clearTimeout(this.doneTimer);
      this.doneTimer = undefined;
    } else {
      this.doneTimer ??= setTimeout(() => void this.save(true), DONE_AFTER_MS);
    }
  }

  /** Ghi ngay vị trí còn chờ, nếu có. Không ném lỗi. */
  flush(): Promise<void> {
    return this.pending ? this.save(false) : Promise.resolve();
  }

  /** Rời Tài liệu. */
  close(): Promise<void> {
    clearTimeout(this.doneTimer);
    return this.flush();
  }

  async setStatus(status: ReadStatus): Promise<void> {
    this.manual = true;
    clearTimeout(this.doneTimer);
    // Về Chưa đọc là xóa Chỗ đang đọc, nên vị trí còn chờ cũng bỏ.
    if (status === 'unread') {
      this.pending = null;
      clearTimeout(this.saveTimer);
    }
    await this.run(() => readingSetStatus(this.documentId, status));
  }

  private save(finished: boolean): Promise<void> {
    clearTimeout(this.saveTimer);
    const position = this.pending;
    this.pending = null;
    return this.run(() => readingSave(this.documentId, position, finished));
  }

  private async run(action: () => Promise<ReadStatus>) {
    try {
      const status = await action();
      if (status !== this.status) {
        this.status = status;
        this.hooks.onStatus(status);
      }
    } catch (e) {
      this.hooks.onError(e as ApiError);
    }
  }
}
