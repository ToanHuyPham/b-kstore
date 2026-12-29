/** Việc mà một phím tắt làm (US-55). Phím của khung soạn, bút và khung vẽ Sơ đồ thì ở file của chúng. */
export type Shortcut =
  | 'find'
  | 'find-here'
  | 'side'
  | 'settings'
  | 'help'
  | 'new'
  | 'add'
  | 'edit'
  | 'bigger'
  | 'smaller'
  | 'normal'
  | 'next'
  | 'previous'
  | 'mark'
  | 'paint'
  /** Hoàn tác lần xóa vừa rồi. Khi đọc và khi viết thì Ctrl + Z là của bút và khung soạn. */
  | 'undo'
  /** Phím của trình duyệt mà app không dùng: lưu trang, in trang, nạp lại trang. Chặn để không mất chỗ đang làm. */
  | 'browser';

const WITH_CTRL: Record<string, Shortcut> = {
  k: 'find',
  f: 'find-here',
  '\\': 'side',
  ',': 'settings',
  '/': 'help',
  n: 'new',
  o: 'add',
  e: 'edit',
  '=': 'bigger',
  '+': 'bigger',
  '-': 'smaller',
  '0': 'normal',
  arrowright: 'next',
  arrowleft: 'previous',
  b: 'mark',
  h: 'paint',
  z: 'undo',
  s: 'browser',
  p: 'browser',
  r: 'browser',
};

/** Phím này là phím tắt nào, `null` khi không phải. */
export function shortcutOf(e: KeyboardEvent): Shortcut | null {
  const key = e.key.toLowerCase();
  if (e.altKey || e.metaKey) return null;
  if (key === 'f5') return 'browser';
  if (key === 'f1' && !e.ctrlKey && !e.shiftKey) return 'help';
  if (!e.ctrlKey) return null;
  // Dấu + ở hàng số phải giữ Shift. Ctrl + Shift + R cũng là nạp lại trang.
  if (e.shiftKey && key !== '+' && key !== 'r') return null;
  return WITH_CTRL[key] ?? null;
}

/** 1 là to hơn, -1 là nhỏ hơn, 0 là về cỡ thường. */
export type Resize = 1 | -1 | 0;
export const RESIZE: Partial<Record<Shortcut, Resize>> = { bigger: 1, smaller: -1, normal: 0 };

/** Bảng Phím tắt. Thêm hay đổi phím thì sửa cả ở đây. */
export const SHORTCUTS: { title: string; keys: [keys: string, does: string][] }[] = [
  {
    title: 'Ở mọi màn hình',
    keys: [
      ['Ctrl + K', 'Tìm trong Thư viện'],
      ['Ctrl + \\', 'Ẩn, hiện cột trái'],
      ['Ctrl + ,', 'Cài đặt'],
      ['Ctrl + / hoặc F1', 'Bảng này'],
      ['Esc', 'Đóng hộp thoại, cất bút'],
    ],
  },
  {
    title: 'Màn hình chính và Sách',
    keys: [
      ['Ctrl + N', 'Ở màn hình chính: Tạo Sách. Trong Sách: Viết mới vào Mục đầu'],
      ['Ctrl + O', 'Trong Sách: Thêm file vào Mục đầu'],
      ['Ctrl + Z', 'Hoàn tác lần xóa vừa rồi, khi câu báo còn hiện'],
    ],
  },
  {
    title: 'Khi đọc',
    keys: [
      ['Ctrl + → và Ctrl + ←', 'Tài liệu tiếp, Tài liệu trước'],
      ['Ctrl + E', 'Sửa, hoặc Sửa bằng Word, Excel, PowerPoint'],
      ['Ctrl + N', 'Viết mới, đặt ngay sau Tài liệu này'],
      ['Ctrl + F', 'Tìm trong bài chữ. Loại khác thì tìm trong Thư viện'],
      ['Ctrl + B', 'Đánh dấu Bookmark'],
      ['Ctrl + H', 'Tô đoạn đang bôi đen'],
      ['Ctrl + = và Ctrl + -', 'Chữ hoặc Trang to hơn, nhỏ hơn'],
      ['Ctrl + 0', 'Về cỡ thường'],
      ['Ctrl + Z', 'Hoàn tác nét bút, Ảnh dán'],
    ],
  },
  {
    title: 'Khi viết',
    keys: [
      ['Ctrl + S', 'Lưu ngay, vẫn viết tiếp'],
      ['Ctrl + Enter', 'Xong'],
      ['Ctrl + Z và Ctrl + Y', 'Lùi lại, Làm lại'],
      ['Ctrl + B và Ctrl + I', 'Đậm, nghiêng'],
      ['Ctrl + F', 'Tìm trong bài'],
      ['Shift + Enter', 'Trong ô bảng: xuống dòng. Chỗ khác: như Enter'],
      ['Ctrl + = và Ctrl + -', 'Chữ to hơn, nhỏ hơn'],
    ],
  },
];
