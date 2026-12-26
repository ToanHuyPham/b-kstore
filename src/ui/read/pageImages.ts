/** Vẽ từng Trang PDF ra ảnh xám để nhờ hệ điều hành đọc chữ (US-50). Chỉ giữ một canvas cho cả file. */
import { openPdf, type OpenedPdf } from '../../convert/pdf';

/** Đủ nét để đọc chữ cỡ 10–12. */
const DPI = 250;
/** Trang khổ lớn thì thu lại, để canvas không quá 24 MB. */
const MAX_PIXELS = 6 * 1024 * 1024;
/** Mỗi lần lấy bấy nhiêu dòng điểm ảnh, để không giữ hai bản màu của cả Trang. */
const STRIP = 256;
/** Đọc quá bấy nhiêu byte thì mở lại file, vì pdf.js giữ mọi đoạn đã đọc. */
const REOPEN_AFTER = 32 * 1024 * 1024;

export type GrayImage = { width: number; height: number; gray: Uint8Array };

export class PageImages {
  private readonly url: string;
  private readonly canvas = document.createElement('canvas');
  private opened: OpenedPdf | null = null;

  constructor(url: string) {
    this.url = url;
  }

  async page(n: number): Promise<GrayImage> {
    if (this.opened && this.opened.bytesFetched() > REOPEN_AFTER) await this.reopen();
    this.opened ??= await openPdf(this.url);
    const page = await (await this.opened.task.promise).getPage(n);
    try {
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(DPI / 72, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
      const viewport = page.getViewport({ scale });
      const [width, height] = [Math.max(1, Math.floor(viewport.width)), Math.max(1, Math.floor(viewport.height))];
      const { canvas } = this;
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      // Hỏi trước với cờ này thì ảnh nằm ở RAM, đọc ra nhanh.
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
      // Cửa sổ đang thu nhỏ thì trình duyệt ngừng vẽ khung hình; kiểu in không chờ khung hình.
      await page.render({ canvas, viewport, intent: document.hidden ? 'print' : 'display' }).promise;
      const gray = new Uint8Array(width * height);
      for (let y = 0; y < height; y += STRIP) {
        const { data } = ctx.getImageData(0, y, width, Math.min(STRIP, height - y));
        for (let i = 0, to = y * width; i < data.length; i += 4) gray[to++] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      }
      return { width, height, gray };
    } finally {
      page.cleanup();
    }
  }

  private async reopen() {
    const old = this.opened;
    this.opened = null;
    await old?.task.destroy();
  }

  async close() {
    await this.reopen();
    Object.assign(this.canvas, { width: 0, height: 0 });
  }
}
