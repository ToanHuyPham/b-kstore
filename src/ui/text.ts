import type { BackupLine, BackupStatus } from './commands';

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

/** Ví dụ "25/12/2026 08:31". */
export function shortDateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString('vi-VN')} ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
}

export const SAME_DRIVE_TEXT = 'Nên chọn ổ khác hoặc USB, vì hỏng ổ này là mất cả hai.';

/** Giờ của một lần backup, lúc xong nếu đã xong. */
export const backupAt = (line: BackupLine) => shortDateTime(line.finished_at ?? line.started_at);

/** Vì sao một lần backup không thành công. */
function backupReason({ folder, error_code }: BackupLine): string {
  switch (error_code) {
    case 'BACKUP_FOLDER_MISSING':
      return `không thấy thư mục ${folder}`;
    case 'BACKUP_FOLDER_INVALID':
      return 'thư mục backup nằm trong Thư viện';
    case 'DIR_NOT_WRITABLE':
      return `không ghi được vào ${folder}`;
    case 'DISK_LOW':
      return 'ổ chứa thư mục backup không đủ chỗ';
    case 'INTERRUPTED':
      return 'app bị đóng giữa chừng';
    default:
      return 'lỗi khi chép file';
  }
}

/** Ví dụ "25/12/2026 08:31, thành công". */
export function backupLineText(line: BackupLine): string {
  if (line.status !== 'ok') return `${backupAt(line)}, không thành công: ${backupReason(line)}`;
  const missing = line.files_missing ? `, thiếu ${line.files_missing} file đã mất hoặc hỏng trong Thư viện` : '';
  return `${backupAt(line)}, thành công${missing}`;
}

/** Dải vàng ở màn hình chính (US-34). `null` là không cần cảnh báo. */
export function backupWarning({ folder, last, warn_days }: BackupStatus): string | null {
  if (folder === null) return 'Bạn chưa chọn thư mục backup. Nên chọn ổ khác hoặc USB, để hỏng máy vẫn còn Sách.';
  if (warn_days === null) return null;
  const why = last?.status === 'failed' ? ` Lý do: ${backupReason(last)}.` : '';
  return `Đã ${warn_days} ngày chưa backup được.${why}`;
}

/** Câu báo khi khôi phục xong một Thư viện. */
export const restoredLibraryText = (damaged: number) =>
  damaged ? `Đã khôi phục, ${damaged} Tài liệu mất File gốc.` : 'Đã khôi phục đủ mọi Sách và Tài liệu.';
