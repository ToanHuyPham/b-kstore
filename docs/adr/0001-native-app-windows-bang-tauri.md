# Native app Windows bằng Tauri

BokStorage là app `.exe` cho một người trên một máy Windows, viết bằng Tauri: Rust lo file, database và tìm kiếm, giao diện là HTML/CSS/TypeScript chạy trong WebView2. Lý do chính là app phải hiển thị đẹp PDF, Word, Markdown, HTML và ảnh, việc mà WebView2 làm sẵn phần lớn.

## Phương án đã bỏ

- **Web app trong LAN, có mobile:** lựa chọn ban đầu. Bỏ vì người dùng muốn file `.exe` và không muốn đăng nhập. Cái giá là điện thoại không đọc được.
- **Rust 100% (egui, Slint):** phải tự làm phần hiển thị HTML, Word và PDF.
