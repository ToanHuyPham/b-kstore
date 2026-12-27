# 35. Bản cài cho Linux

Status: IN PROGRESS
Blocked by: 34

Người dùng giao 27/12/2026: "tôi muốn làm cho cả cài được trên linux nhé".

## Việc

- Phần cài cho Linux trong `src-tauri/src/platform/linux.rs`: Thư viện, cấu hình, LibreOffice, Tesseract, khung web WebKitGTK.
- MP3, MP4 phát qua một địa chỉ ở 127.0.0.1 (`commands/media_server.rs`, command `media_base`), chỉ trên Linux.
- Bộ cài `.deb` và AppImage, build và kiểm bằng GitHub Actions ở nhánh `linux`.
- Chữ trên giao diện nói đúng tên hệ điều hành và LibreOffice (`src/ui/system.ts`).
- Backup tạo trên Windows khôi phục được trên Linux: test với một backup mẫu tạo trên Windows, trong `src-tauri/tests/mau-backup-windows/`.

## Comments

**Người dùng chọn (27/12/2026, "A nhé"):** build và kiểm trên máy Linux miễn phí của GitHub, được push nhánh `linux`. Nhánh khác thì vẫn hỏi.

**Tự chốt theo đề xuất:**

- LibreOffice thay Office, Tesseract thay bộ đọc chữ của Windows. Không kèm trong bộ cài, máy nào thiếu thì app báo cách cài.
- Chưa biết người dùng chạy bản Linux nào nên lấy Ubuntu 24.04 làm chuẩn, build trên 22.04 để chạy được cả máy cũ hơn.
- Nền cửa sổ đặc, vì Linux không có Mica.

**Lỗi chỉ có trên WebKitGTK, đã sửa:**

- `tauri://localhost` bị crate `url` cho ra origin "null", nên app không đọc được file nào qua `bookdoc://` (`origin_of` trong `commands/bookdoc.rs`).
- Trình phát không mở được `bookdoc://`: thêm `media_base`.
- Bài ngắn nạp xong trước khi app kịp nghe `load`, trang giấy trắng (`ReadingFrame.tsx`).
- MP3 mở lại đứng ở giây 0 (`MediaView.tsx`).
- Mở lại app có lúc về đầu bài, vì lúc đóng chưa ghi Chỗ đang đọc. Bắt được hai lần trong 14 lần đóng mở, luôn ở lần đầu sau khi nạp lại trang. Đoán là trình duyệt chưa kịp báo `scroll`, nên trước khi đóng app tự báo thay. Từ đó đóng mở 20 lần không gặp lại, nhưng chưa có bằng chứng trực tiếp cho nguyên nhân này.

**Chưa thử được, vì máy CI không có:** Linux có màn hình thật và card đồ họa, Wayland, kéo file từ trình quản lý file, bút cảm ứng, tiếng ra loa, hộp thoại chọn file, dòng Linux khác Ubuntu 24.04.
