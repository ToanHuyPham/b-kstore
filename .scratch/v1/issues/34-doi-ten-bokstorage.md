# 34. Đổi tên app thành BokStorage

Status: DONE (2026-12-27)
Blocked by: 26

Người dùng giao 27/12/2026: "Đổi hết thành BokStorage nhé".

## Việc

- Tên trên cửa sổ, giao diện, câu báo, bộ cài, shortcut, file `bokstorage.exe`, thư mục cài, `%APPDATA%\BokStorage`, tài liệu.
- Bộ cài gỡ bản tên cũ trước khi cài (`src-tauri/installer-hooks.nsh`), để máy không có hai app.
- Lần mở đầu, app chuyển cả `%APPDATA%\BookStore` sang tên mới, nên vẫn mở đúng Thư viện cũ (`config_in` trong `platform/windows.rs`).

## Comments

**Giữ tên cũ ở vài chỗ người dùng không thấy, vì đổi thì mất dữ liệu cũ hoặc không được gì:**

- Thư mục Thư viện đang có giữ nguyên chỗ và tên. Chỉ đường dẫn gợi ý cho Thư viện mới là `C:\Users\{tên}\BokStorage`.
- `BookStore-backup/` trong thư mục backup: đổi thì app không tìm ra các bản backup đã có.
- Dấu nhận ra Hình vẽ tay và Sơ đồ trong file `.svg` (`data-bookstore`, `bookstore-so-do`): đổi thì hình đã vẽ không sửa tiếp được.
- `com.bookstore.desktop`: mã của app với Windows và WebView2. Đổi thì bản cũ đang mở và bản mới không nhận ra nhau.
- `%LOCALAPPDATA%\BookStore-dev`, thư mục repo, tên repo trên GitHub: chỗ làm việc, không thuộc app.
- Các ticket cũ giữ nguyên như lúc viết.
