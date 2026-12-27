# Làm cho Windows trước, giữ đường lên macOS và Linux

Bản đầu chỉ chạy trên Windows 11. Mọi chỗ chỉ Windows mới có được gom vào một lớp `platform/` ở phía Rust. Mỗi việc trong lớp này là một trait. Phần còn lại của app không gọi thẳng API của Windows. Từ 27/12/2026 (ticket 35) lớp này có thêm phần cài cho Linux; macOS vẫn để sau.

Tauri 2, React, SQLite, pdf.js, mammoth.js, calamine, comrak, ammonia và Tiptap đều chạy được trên cả ba hệ điều hành, nên không phải đổi công nghệ.

## Chỗ mỗi hệ điều hành một cách

| Việc | Windows | Linux |
| --- | --- | --- |
| Nền cửa sổ | Mica | Nền đặc |
| Tạo PDF từ Office, Sửa bằng Office | Word, Excel, PowerPoint qua COM | LibreOffice chạy ẩn với hồ sơ riêng của app, tắt macro và link ngoài. Sửa thì mở LibreOffice của người dùng, nhận ra đang mở nhờ file `.~lock.…#` |
| Khung web | WebView2 | WebKitGTK, cần GStreamer để phát MP3, MP4. Nó không phát được từ `bookdoc://`, nên app mở một địa chỉ ở 127.0.0.1 (`commands/media_server.rs`) |
| Thư mục cấu hình | `%APPDATA%\BokStorage` | `$XDG_CONFIG_HOME/BokStorage`, thường là `~/.config/BokStorage` |
| Khóa Thư viện, chỉ một cửa sổ | Khóa file của Windows, plugin single-instance | `flock` trên `library.lock`, cùng plugin |
| Nhận ra thư mục OneDrive | Biến môi trường và registry của OneDrive | `~/OneDrive` và `sync_dir` của app `onedrive` |
| Đọc chữ trong ảnh | `Windows.Media.Ocr` | Lệnh `tesseract`, dùng gói `vie` và `eng` nào có |
| Dấu "tải từ mạng" | `Zone.Identifier` | Không có. LibreOffice tự chặn macro không ký ở mọi file |
| Kiểu viết số, ngày | Region trong registry | Lệnh `locale` |
| Bộ cài | NSIS, cài cho riêng tài khoản | `.deb` và AppImage |

## Quy tắc khi viết code

- Ngoài `platform/`, không dùng `#[cfg(windows)]`, `#[cfg(target_os = …)]` và không gọi crate riêng của hệ điều hành nào.
- Chữ hiện ra mà mỗi hệ điều hành một khác: phía Rust lấy ở `platform::{app_name, SYSTEM, …}`, giao diện lấy ở `src/ui/system.ts`.
- Đường dẫn dùng `PathBuf`, không ghép chuỗi bằng `\`. Tên file trong Thư viện chỉ dùng ký tự hợp lệ trên cả ba hệ điều hành.
- Giao diện không dựa vào thứ chỉ WebView2 có. Thứ gì chỉ có trên một hệ điều hành thì hỏi Rust qua command, ví dụ `office_status`.
- Test của `services/` không cần Windows. Test của `platform/` chạy riêng.

## Phương án đã bỏ

- **Làm cả ba hệ điều hành ngay từ đầu:** chỉ có một máy Windows để thử, và Office trên macOS, Linux là bài toán riêng.
- **Bỏ qua chuyện đa nền tảng:** sau này phải tìm và tách code Windows rải khắp nơi.

- **Phát MP3, MP4 trên Linux bằng địa chỉ `blob:`:** không cần mở cổng, nhưng phải nạp cả file vào bộ nhớ, video vài trăm MB thì tốn chừng đó RAM.
- **Kèm LibreOffice hay Tesseract trong bộ cài Linux:** nặng thêm vài trăm MB, trong khi máy Linux thường đã có hoặc cài một lệnh là xong.

## Hệ quả

Thêm một lớp trait mỏng. Làm bản Linux chỉ phải viết thêm phần cài trong `platform/` và một đường phát MP3, MP4.

Máy của chủ sản phẩm chạy Windows, nên bản Linux build và kiểm trên GitHub Actions (`.github/workflows/linux.yml`): test, LibreOffice thật, bộ cài, rồi cài `.deb` và chạy app thật trên màn hình ảo. Mỗi khi sửa thứ dùng chung thì bản Linux có thể hỏng mà máy này không thấy, nên phải đẩy lên nhánh `linux` để kiểm trước khi đưa bản mới.
