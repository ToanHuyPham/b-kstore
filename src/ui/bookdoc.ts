import { convertFileSrc } from '@tauri-apps/api/core';

/**
 * Địa chỉ File gốc của một bản, qua protocol `bookdoc://` của Rust.
 * Tauri cho biết dạng địa chỉ của từng hệ điều hành: Windows là `http://bookdoc.localhost/`.
 */
export function originalUrl(revisionId: number): string {
  return `${convertFileSrc('', 'bookdoc')}original/${revisionId}`;
}
