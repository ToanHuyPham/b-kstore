/**
 * Khung hiện Bản đọc của Tài liệu (HTML, EPUB, Markdown...). Nội dung file coi như không tin được.
 * `sandbox` để rỗng: không chạy script, không gửi form, không mở cửa sổ, origin riêng.
 * Đừng thêm allow-scripts hay allow-same-origin: script trong Tài liệu sẽ gọi được command của app.
 * Lớp chặn thứ hai và thứ ba: Rust bỏ script khi tạo Bản đọc, và CSP của chính Bản đọc.
 */
export function ReadingFrame({ src, title }: { src: string; title: string }) {
  return <iframe className="reading-frame" src={src} title={title} sandbox="" referrerPolicy="no-referrer" />;
}
