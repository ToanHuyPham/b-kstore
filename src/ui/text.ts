/** Giới hạn của spec, giống phía Rust. Rust vẫn kiểm lại. */
export const MAX_TITLE = 200;
export const MAX_DESCRIPTION = 500;
export const MAX_TAG_NAME = 30;
export const MAX_TAGS_PER_BOOK = 10;

/** Bỏ khoảng trắng hai đầu, gộp khoảng trắng liền nhau, như Rust làm trước khi lưu tên. */
export function cleanName(s: string): string {
  return s.normalize('NFC').trim().split(/\s+/).filter(Boolean).join(' ');
}

/** Số ký tự, không phải số đơn vị UTF-16: "Học" là 3. */
export function charCount(s: string): number {
  return Array.from(s.normalize('NFC')).length;
}

/** Mốc trong bài nghe: "12:05", "1:02:05". */
export function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const minutes = Math.floor(s / 60) % 60;
  return s < 3600 ? `${minutes}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(minutes)}:${two(s % 60)}`;
}

/** Hai tên coi như trùng: không phân biệt hoa thường, vẫn giữ dấu. */
export function sameName(a: string, b: string): boolean {
  return cleanName(a).toLocaleLowerCase('vi') === cleanName(b).toLocaleLowerCase('vi');
}

/** Bỏ dấu, đổi đ thành d, chữ thường: để gõ "hoc" vẫn gợi ý được "Học". */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLocaleLowerCase('vi');
}

export function fileSize(bytes: number): string {
  const [n, unit] =
    bytes >= 1024 ** 2 ? [bytes / 1024 ** 2, 'MB'] : bytes >= 1024 ? [bytes / 1024, 'KB'] : [bytes, 'byte'];
  return `${n.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} ${unit}`;
}

/** Câu báo sau khi khôi phục, ví dụ "Đã khôi phục vào Học Docker › Cơ bản." */
export const restoredText = (r: { section_id: number | null; place: string; lost_bookmarks: number }) =>
  (r.section_id === null ? `Đã khôi phục Sách ${r.place}.` : `Đã khôi phục vào ${r.place}.`) + lostBookmarksText(r.lost_bookmarks);

/** Câu nối sau câu báo đổi bản file. Trống khi không Bookmark nào vừa mất chỗ. */
export const lostBookmarksText = (n: number) => (n ? ` ${n} Bookmark không còn đúng vị trí.` : '');

/** Câu báo khi Xuất sách xong. */
export function exportedText({ folder, document_count, damaged }: { folder: string; document_count: number; damaged: string[] }): string {
  const done = `Đã xuất ${document_count} Tài liệu vào ${folder}.`;
  if (damaged.length === 0) return done;
  const names = damaged.slice(0, 3).join(', ') + (damaged.length > 3 ? ` và ${damaged.length - 3} Tài liệu khác` : '');
  return `${done} Thiếu ${names}, vì File gốc bị hỏng. Hãy khôi phục từ backup.`;
}
