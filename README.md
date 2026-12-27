# BokStorage

Thư viện cá nhân cho Windows 11: gom PDF, Office, Markdown, HTML, EPUB, ảnh, âm thanh, video thành từng quyển Sách để đọc liền mạch và viết thêm ngay trong app. App chạy hoàn toàn trên máy, không dùng mạng.

## Cài

1. Chạy file `BokStorage_{phiên bản}_x64-setup.exe`.
2. Bộ cài không hỏi quyền admin. App cài vào `%LOCALAPPDATA%\BokStorage`, chỉ cho tài khoản Windows đang dùng.
3. Xong thì có BokStorage trong Start Menu.

Cần Windows 11. Bộ cài không tải gì thêm, vì WebView2 đã có sẵn trong Windows 11.

### Windows hiện "Windows đã bảo vệ PC của bạn"

File cài chưa có chữ ký số. Nếu file được tải qua trình duyệt, email hay chat, lần chạy đầu Microsoft Defender SmartScreen có thể chặn lại. Chép file qua USB hay ổ mạng thì thường không bị hỏi.

1. Bấm **Thông tin thêm** (More info).
2. Kiểm dòng **Ứng dụng** (App) là đúng tên file cài BokStorage.
3. Bấm **Vẫn chạy** (Run anyway).

Nếu Windows báo **Smart App Control đã chặn** thì không có nút Vẫn chạy. Khi đó phải tắt Smart App Control trong Windows Security, mục App & browser control. Đây là cài đặt của cả máy, cân nhắc trước khi tắt.

## Cập nhật

Chạy file cài của bản mới, đè lên bản đang có. App đang mở thì bộ cài đóng app trước khi chép.

- Thư viện, backup và đường dẫn Thư viện giữ nguyên. Mở app là vào thẳng Thư viện như cũ.
- App không tự kiểm bản mới, vì không dùng mạng.
- Bản mới cần nâng cấp database thì app chép `library.db` thành `library-before-upgrade.db` trong thư mục Thư viện rồi mới nâng. Lần nâng sau chép đè lên file này.
- Nâng cấp lỗi thì database được đưa về đúng bản vừa chép và app báo "Không nâng cấp được Thư viện." Thư viện vẫn mở được bằng bản app cũ: chạy lại file cài của bản cũ.

## Gỡ

Settings > Apps > Installed apps > BokStorage > Uninstall.

Gỡ app không xóa Thư viện, không xóa backup, và không xóa `%APPDATA%\BokStorage` (chỗ app nhớ đường dẫn Thư viện và vị trí cửa sổ). Cài lại thì app mở lại đúng Thư viện cũ.

Ô **Xóa dữ liệu ứng dụng** lúc gỡ chỉ xóa `%APPDATA%\com.bookstore.desktop` và `%LOCALAPPDATA%\com.bookstore.desktop`, nơi WebView2 giữ dữ liệu của nó (tên có từ trước khi đổi tên app). Đừng đặt Thư viện trong hai thư mục này.

## Phát triển

Xem `CLAUDE.md`: chuẩn bị máy, lệnh test, build. `npm run tauri build` ra bộ cài trong `%LOCALAPPDATA%\BookStore-dev\target\release\bundle\nsis\`.
