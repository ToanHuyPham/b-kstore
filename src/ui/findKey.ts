/** Ctrl + K mở hộp Tìm, ở mọi màn hình (US-24). */
export const isFindKey = (e: KeyboardEvent) =>
  e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'k';
