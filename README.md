# BokStorage

Thư viện cá nhân cho Windows 11 và Linux: gom PDF, Office, Markdown, HTML, EPUB, ảnh, âm thanh, video thành từng quyển Sách để đọc liền mạch và viết thêm ngay trong app. App chạy hoàn toàn trên máy, không dùng mạng.

## Cài trên Windows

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

## Cài trên Linux

File cài nằm ở trang Actions của repo trên GitHub: mở lần chạy "Linux" mới nhất, kéo xuống Artifacts, tải `BokStorage-deb` hoặc `BokStorage-AppImage` rồi giải nén. Phải đăng nhập GitHub, file giữ 90 ngày.

Ubuntu, Debian, Linux Mint thì dùng file `.deb`:

```sh
sudo apt install ./BokStorage_{phiên bản}_amd64.deb
```

`apt` tự kéo về khung web và phần phát MP3, MP4, nên lúc cài cần mạng. Cài xong app không dùng mạng.

Bản Linux khác thì dùng AppImage, không cần cài: `chmod +x BokStorage_*.AppImage` rồi mở file.

- **File Office:** cần LibreOffice để xem Đúng bố cục, để thêm `.pptx`, `.ppt`, `.doc`, và để Sửa bằng LibreOffice. Chưa có thì `sudo apt install libreoffice`. Word và Excel vẫn đọc được ở Dễ đọc mà không cần.
- **PDF scan:** đọc chữ cần gói `tesseract-ocr` và `tesseract-ocr-vie`. File `.deb` tự gợi ý hai gói này.
- **Cấu hình:** nằm ở `~/.config/BokStorage`. Gỡ bằng `sudo apt remove bok-storage`, Thư viện và cấu hình vẫn còn.
- **Mang Thư viện từ máy Windows sang:** backup trên Windows, cắm ổ backup vào máy Linux, rồi chọn **Khôi phục từ backup** ở màn hình đầu. Hai máy không tự đồng bộ với nhau.

## Cập nhật

Chạy file cài của bản mới, đè lên bản đang có. Trên Windows, app đang mở thì bộ cài đóng app trước khi chép. Trên Linux thì đóng app trước.

- Thư viện, backup và đường dẫn Thư viện giữ nguyên. Mở app là vào thẳng Thư viện như cũ.
- App không tự kiểm bản mới, vì không dùng mạng.
- Bản mới cần nâng cấp database thì app chép `library.db` thành `library-before-upgrade.db` trong thư mục Thư viện rồi mới nâng. Lần nâng sau chép đè lên file này.
- Nâng cấp lỗi thì database được đưa về đúng bản vừa chép và app báo "Không nâng cấp được Thư viện." Thư viện vẫn mở được bằng bản app cũ: chạy lại file cài của bản cũ.

## Gỡ trên Windows

Settings > Apps > Installed apps > BokStorage > Uninstall.

Gỡ app không xóa Thư viện, không xóa backup, và không xóa `%APPDATA%\BokStorage` (chỗ app nhớ đường dẫn Thư viện và vị trí cửa sổ). Cài lại thì app mở lại đúng Thư viện cũ.

Ô **Xóa dữ liệu ứng dụng** lúc gỡ chỉ xóa `%APPDATA%\com.bookstore.desktop` và `%LOCALAPPDATA%\com.bookstore.desktop`, nơi WebView2 giữ dữ liệu của nó (tên có từ trước khi đổi tên app). Đừng đặt Thư viện trong hai thư mục này.

## Phát triển

Xem `CLAUDE.md`: chuẩn bị máy, lệnh test, build. `npm run tauri build` ra bộ cài trong `%LOCALAPPDATA%\BookStore-dev\target\release\bundle\nsis\`.
