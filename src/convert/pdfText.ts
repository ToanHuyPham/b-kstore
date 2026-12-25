/**
 * Lấy số Trang và chữ từng Trang của một PDF lúc thêm file, để Rust ghi vào `doc_texts` cho tìm kiếm.
 * PDF có password hay hỏng lộ ra ở đây (US-10), vì Rust không tự đọc PDF.
 */
import type { Converted } from '../ui/commands';
import { openPdf, type OpenedPdf } from './pdf';

/** Lúc thêm thì đọc hết file, nên xin từng đoạn 1 MiB cho ít lần gọi. */
const IMPORT_CHUNK = 1024 * 1024;

/** pdf.js không mở được file: `password` là cần password để mở, `corrupt` là hỏng hoặc không đọc được. */
export class PdfUnreadable extends Error {
  readonly reason: 'password' | 'corrupt';

  constructor(reason: 'password' | 'corrupt', cause: unknown) {
    super(`PDF ${reason}`, { cause });
    this.name = 'PdfUnreadable';
    this.reason = reason;
  }
}

/** Đọc PDF ở `url`. Không mở được thì ném `PdfUnreadable`. */
export async function readPdfText(url: string): Promise<Converted> {
  let opened: OpenedPdf | undefined;
  try {
    opened = await openPdf(url, IMPORT_CHUNK);
    const doc = await opened.task.promise;
    const texts: Converted['texts'] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let body = '';
      for (const item of content.items) {
        if ('str' in item) body += item.str + (item.hasEOL ? '\n' : '');
      }
      page.cleanup();
      if (body.trim()) texts.push({ page_no: n, body: body.trim() });
    }
    return { page_count: doc.numPages, texts };
  } catch (e) {
    throw new PdfUnreadable((e as { name?: string })?.name === 'PasswordException' ? 'password' : 'corrupt', e);
  } finally {
    await opened?.task.destroy();
  }
}
