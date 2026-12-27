# Làm cho Windows trước, giữ đường lên macOS và Linux

Bản đầu chỉ chạy trên Windows 11. Sau này có thể làm thêm bản macOS hoặc Linux, nên mọi chỗ chỉ Windows mới có được gom vào một lớp `platform/` ở phía Rust. Mỗi việc trong lớp này là một trait, bản đầu chỉ có phần cài cho Windows. Phần còn lại của app không gọi thẳng API của Windows.

Tauri 2, React, SQLite, pdf.js, mammoth.js, calamine, comrak, ammonia và Tiptap đều chạy được trên cả ba hệ điều hành, nên không phải đổi công nghệ.

## Chỗ riêng của Windows

| Việc | Windows, làm ngay | macOS, Linux, làm sau |
| --- | --- | --- |
| Nền cửa sổ | Mica | macOS dùng vibrancy. Linux dùng nền đặc |
| Tạo PDF từ Office, Sửa bằng Office | Word, Excel, PowerPoint qua COM | macOS: Office cho Mac hoặc LibreOffice. Linux: LibreOffice. Chưa chọn |
| Khung web | WebView2 | macOS: WKWebView. Linux: WebKitGTK, cần GStreamer để phát MP4 |
| Thư mục cấu hình | `%APPDATA%\BokStorage` | Lấy qua API đường dẫn của Tauri, không viết cứng |
| Khóa Thư viện, chỉ một cửa sổ | Khóa file của Windows, plugin single-instance | Cùng plugin, khóa file theo hệ điều hành |
| Nhận ra thư mục OneDrive | Biến môi trường và registry của OneDrive | Tìm cách của hệ điều hành đó, chưa chọn |
| Bộ cài | NSIS, cài cho riêng tài khoản | `.dmg`, AppImage hoặc `.deb`, cùng bộ đóng gói của Tauri |

## Quy tắc khi viết code

- Ngoài `platform/`, không dùng `#[cfg(windows)]` và không gọi crate `windows`.
- Đường dẫn dùng `PathBuf`, không ghép chuỗi bằng `\`. Tên file trong Thư viện chỉ dùng ký tự hợp lệ trên cả ba hệ điều hành.
- Giao diện không dựa vào thứ chỉ WebView2 có. Thứ gì chỉ có trên một hệ điều hành thì hỏi Rust qua command, ví dụ `office_status`.
- Test của `services/` không cần Windows. Test của `platform/` chạy riêng.

## Phương án đã bỏ

- **Làm cả ba hệ điều hành ngay từ đầu:** chỉ có một máy Windows để thử, và Office trên macOS, Linux là bài toán riêng.
- **Bỏ qua chuyện đa nền tảng:** sau này phải tìm và tách code Windows rải khắp nơi.

## Hệ quả

Thêm một lớp trait mỏng. Khi làm bản macOS hoặc Linux, chỉ phải viết thêm phần cài trong `platform/`, cộng với việc thử lại phát âm thanh, video và bản in PDF trên khung web của hệ điều hành đó.
