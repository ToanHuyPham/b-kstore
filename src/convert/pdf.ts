/**
 * Mở PDF bằng pdf.js mà không nạp cả file: pdf.js xin từng đoạn, ta đọc đoạn đó qua `bookdoc://` bằng Range.
 * Không để pdf.js tự gọi mạng, vì lần đầu nó xin cả file rồi mới hủy, và Rust sẽ phải đọc hết file.
 */
import {
  GlobalWorkerOptions,
  PDFDataRangeTransport,
  getDocument,
  type PDFDocumentLoadingTask,
} from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { fetchRange } from './rangeFetch';

// Đọc PDF chạy trong Web Worker của pdf.js, không làm đứng giao diện.
GlobalWorkerOptions.workerSrc = workerSrc;

/**
 * Cỡ mỗi đoạn pdf.js xin. Lúc mở file, pdf.js đọc mọi Page dict, mỗi cái kéo theo cả một đoạn:
 * với PDF 386 Trang ở ticket 06, đoạn 64 KB đọc 25 MB, đoạn 256 KB đọc 97 MB.
 */
export const RANGE_CHUNK = 64 * 1024;

/** Dữ liệu đi kèm pdf.js: bảng mã CJK, font chuẩn, bộ giải nén ảnh scan (JBIG2, JPEG 2000). Xem `vite.config.ts`. */
const pdfjsFile = (dir: string) => new URL(`/pdfjs/${dir}/`, location.href).href;

export type OpenedPdf = {
  task: PDFDocumentLoadingTask;
  /** Tổng số byte đã đọc từ đĩa cho file này. */
  bytesFetched: () => number;
};

/**
 * Mở PDF ở `url` (một địa chỉ `bookdoc://original/...` hay `bookdoc://import/...`).
 * `chunk` là cỡ mỗi đoạn; đọc hết cả file (lấy chữ lúc thêm) thì dùng đoạn lớn cho ít lần gọi.
 */
export async function openPdf(url: string, chunk = RANGE_CHUNK): Promise<OpenedPdf> {
  const first = await fetchRange(url, 0, chunk);
  let fetched = first.bytes.length;
  let task: PDFDocumentLoadingTask | undefined;

  class BookdocRange extends PDFDataRangeTransport {
    override requestDataRange(begin: number, end: number) {
      fetchRange(url, begin, end).then(
        ({ bytes }) => {
          fetched += bytes.length;
          this.onDataRange(begin, bytes);
        },
        (error: unknown) => {
          // pdf.js không có cách nhận lỗi đọc đoạn, nên dừng hẳn việc mở file.
          console.error('Đọc PDF lỗi', error);
          void task?.destroy();
        },
      );
    }
  }

  task = getDocument({
    range: new BookdocRange(first.total, first.bytes),
    rangeChunkSize: chunk,
    // Chỉ đọc phần cần cho Trang đang xem, không tự đọc dần cả file.
    disableAutoFetch: true,
    disableStream: true,
    enableXfa: false,
    cMapUrl: pdfjsFile('cmaps'),
    standardFontDataUrl: pdfjsFile('standard_fonts'),
    wasmUrl: pdfjsFile('wasm'),
    iccUrl: pdfjsFile('iccs'),
    useWorkerFetch: true,
    // Vẽ ở luồng chính. Renderer worker của pdf.js 6 chưa thử được ở ticket 06 (lần thử vướng lỗi của trang đo).
    disableWorkerRendering: true,
  });
  return { task, bytesFetched: () => fetched };
}
