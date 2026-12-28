import type { ApiError } from '../ui/api';
import { editDiscard, editFinish, editSaveDraft, type DraftStroke, type Finished } from '../ui/commands';

/** Gõ liên tục không nghỉ thì cứ bấy lâu vẫn ghi một lần. */
const SAVE_AT_LEAST_MS = 10_000;
/** Ghi lỗi thì bấy lâu sau thử lại. */
const RETRY_MS = 5000;

/**
 * Nội dung đang có trên màn hình Viết. `body` là `null` khi chữ giống hệt bản trước, `strokes` là `null` khi chưa vẽ gì thêm.
 * `offset` là chỗ đang xem, chỉ cần khi Xong; Sơ đồ thì không có.
 */
export type Content = { title: string; body: string | null; offset: number | null; strokes?: DraftStroke[] | null };
/** `finishing` là đang Xong. Lúc tự lưu thì khỏi tính `offset`, để không khựng khi đang gõ. */
export type Read = (finishing: boolean) => Content;

export type DraftHooks = {
  onSaving: () => void;
  /** Vừa ghi xong, lúc `at` (ISO, UTC). */
  onSaved: (at: string) => void;
  onError: (message: string) => void;
};

/** Một lần viết: tự ghi bản nháp (US-39), Xong và Bỏ thay đổi. */
export class DraftSession {
  private readonly id: string;
  private readonly saveAfter: number;
  private readonly read: Read;
  private readonly hooks: DraftHooks;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Lúc có thay đổi đầu tiên chưa ghi. */
  private waitingSince: number | null = null;
  /** Lần ghi đang chạy; lần sau xếp hàng sau nó. */
  private writing: Promise<boolean> = Promise.resolve(true);
  private finishing: Promise<Finished> | null = null;
  private closed = false;

  constructor(id: string, saveSeconds: number, read: Read, hooks: DraftHooks) {
    this.id = id;
    this.saveAfter = saveSeconds * 1000;
    this.read = read;
    this.hooks = hooks;
  }

  /** Người dùng vừa gõ. */
  changed() {
    if (this.closed) return;
    this.waitingSince ??= Date.now();
    this.schedule(Math.min(this.saveAfter, SAVE_AT_LEAST_MS - (Date.now() - this.waitingSince)));
  }

  /** Ghi ngay nếu có gì chưa ghi. Trả về `false` khi ghi lỗi: chữ vẫn còn trên màn hình, app tự thử lại. */
  save(): Promise<boolean> {
    clearTimeout(this.timer);
    this.writing = this.writing.then(async (ok) => {
      if (this.closed || this.waitingSince === null) return ok;
      this.waitingSince = null;
      this.hooks.onSaving();
      try {
        const { title, body, strokes } = this.read(false);
        const { saved_at } = await editSaveDraft(this.id, title, body, strokes ?? null);
        this.hooks.onSaved(saved_at);
        return true;
      } catch (e) {
        this.waitingSince ??= Date.now();
        this.hooks.onError((e as ApiError).message);
        this.schedule(RETRY_MS);
        return false;
      }
    });
    return this.writing;
  }

  /** Xong. Lỗi thì ném ra, lần viết vẫn mở và bản nháp được ghi lại. */
  finish(): Promise<Finished> {
    this.finishing ??= this.doFinish().catch((e) => {
      this.finishing = null;
      throw e;
    });
    return this.finishing;
  }

  private async doFinish(): Promise<Finished> {
    clearTimeout(this.timer);
    await this.writing;
    try {
      const { title, body, offset, strokes } = this.read(true);
      const done = await editFinish(this.id, title, body, offset, strokes ?? null);
      this.close();
      return done;
    } catch (e) {
      this.waitingSince ??= Date.now();
      await this.save();
      this.hooks.onError((e as ApiError).message);
      throw e;
    }
  }

  /** Bỏ thay đổi. */
  async discard(): Promise<void> {
    clearTimeout(this.timer);
    await this.writing;
    await editDiscard(this.id);
    this.close();
  }

  /** Thôi tự ghi. */
  close() {
    this.closed = true;
    clearTimeout(this.timer);
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), Math.max(0, ms));
  }
}
