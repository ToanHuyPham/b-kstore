import type { OfficeApp } from './commands';

/** Hệ điều hành đang chạy, chỉ để chọn chữ hiện ra. Máy có gì thì hỏi Rust, ví dụ `office_status`. */
const LINUX = navigator.userAgent.includes('Linux');

export const SYSTEM_NAME = LINUX ? 'Linux' : 'Windows';

/** App mở được từng loại file Office. Trên Linux, LibreOffice mở cả ba. */
export const OFFICE_NAME: Record<OfficeApp, string> = LINUX
  ? { word: 'LibreOffice', excel: 'LibreOffice', powerpoint: 'LibreOffice' }
  : { word: 'Word', excel: 'Excel', powerpoint: 'PowerPoint' };
