import { convertFileSrc } from '@tauri-apps/api/core';
import { ApiError, type ErrorShape } from './api';

/**
 * Địa chỉ File gốc của một bản, qua protocol `bookdoc://` của Rust.
 * Tauri cho biết dạng địa chỉ của từng hệ điều hành: Windows là `http://bookdoc.localhost/`.
 */
export function originalUrl(revisionId: number): string {
  return `${convertFileSrc('', 'bookdoc')}original/${revisionId}`;
}

/** Ảnh bìa của một Sách. `hash` đổi khi đổi ảnh, để WebView2 không dùng ảnh cũ đã nhớ. */
export function coverUrl(bookId: number, hash: string): string {
  return `${convertFileSrc('', 'bookdoc')}cover/${bookId}?v=${hash}`;
}

/** Ảnh dán lên Tài liệu (US-54), theo mã băm. */
export function pictureUrl(hash: string): string {
  return `${convertFileSrc('', 'bookdoc')}picture/${hash}`;
}

/** File đang thêm, còn nằm trong `tmp/`, để pdf.js và mammoth.js đọc trước khi ghi. */
export function importUrl(itemId: string): string {
  return `${convertFileSrc('', 'bookdoc')}import/${itemId}`;
}

/** Bản PDF Office vừa tạo cho file đang thêm. */
export function importLayoutUrl(itemId: string): string {
  return `${importUrl(itemId)}/layout`;
}

/** Bản PDF do Office tạo của một bản, cho chế độ Đúng bố cục. */
export function layoutUrl(revisionId: number): string {
  return `${convertFileSrc('', 'bookdoc')}layout/${revisionId}`;
}

/** Chỗ chứa ảnh nằm trong .zip, .docx, .epub của một bản. */
export function viewBase(revisionId: number): string {
  return `${convertFileSrc('', 'bookdoc')}view/${revisionId}/`;
}

/** Ảnh của bài đang viết. `src` là địa chỉ như viết trong bài. */
export function draftImageUrl(sessionId: string, src: string): string {
  return `${convertFileSrc('', 'bookdoc')}draft/${sessionId}/${encodeURIComponent(src)}`;
}

/** Bản đọc của .md, .txt, .html, .docx, .epub: HTML Rust đã lọc. Lỗi nào cũng là `ApiError`. */
export async function viewHtml(revisionId: number): Promise<string> {
  let error: ErrorShape | null = null;
  try {
    const res = await fetch(`${viewBase(revisionId)}index.html`, { cache: 'no-store' });
    if (res.ok) return await res.text();
    error = (await res.json()) as ErrorShape;
  } catch {
    // Không đọc được trả lời: báo câu chung ở dưới.
  }
  throw new ApiError(error?.code ?? 'INTERNAL_ERROR', error?.message ?? 'Không đọc được Tài liệu này. Hãy thử lại.');
}
