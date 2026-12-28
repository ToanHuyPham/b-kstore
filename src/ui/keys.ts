const ctrlOnly = (e: KeyboardEvent) => e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey;

/** Ctrl + K mở hộp Tìm, ở mọi màn hình (US-24). */
export const isFindKey = (e: KeyboardEvent) => ctrlOnly(e) && e.key.toLowerCase() === 'k';

/** Ctrl + \ ẩn, hiện cột trái, ở mọi màn hình (US-14). Giữ phím thì chỉ tính một lần. */
export const isSideKey = (e: KeyboardEvent) => ctrlOnly(e) && !e.repeat && e.key === '\\';
