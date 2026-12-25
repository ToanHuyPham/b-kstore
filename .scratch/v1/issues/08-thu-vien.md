# 08. Thư viện: tạo, mở, kiểm, nâng cấp, một cửa sổ

Status: DONE (2026-12-25)
Blocked by: 02
Spec: `docs/ban-nhap/index.html`. US-01, US-02, US-03; mô-đun `library`

## Việc cần làm

Màn hình Bắt đầu, tạo và mở Thư viện, `config.json`, migration đầu tiên của `library.db` (WAL), khóa Thư viện, plugin single-instance, nhớ vị trí cửa sổ.

## Xong khi

- Mọi tiêu chí của US-01, US-02, US-03 có test.
- Test chạy trên Thư viện mẫu trong thư mục tạm ngoài OneDrive.

## Comments

**2026-12-25, người dùng chốt.** `config.json` hỏng (không đọc được JSON) thì coi như chưa chọn Thư viện và mở màn hình Bắt đầu, không báo `IO_ERROR`. Dữ liệu Sách nằm trong `library.db` nên không mất; người dùng chỉ cần mở lại thư mục Thư viện. Hiện `services::app_state` còn trả `Error::Io` cho trường hợp này (test `config_hong_thi_tra_loi_doc_ghi`), ticket này sửa lại.

**2026-12-25, đã làm.**

- `services::LibrarySession` giữ Thư viện đang mở, có bốn việc: `state`, `check_path`, `create`, `open`. `app_state` lần đầu tự mở Thư viện đã dùng gần nhất, gọi lại khi đang lỗi là Thử lại.
- `store::Db` tạo, kiểm, nâng cấp `library.db`. Kiểm trước khi mở để ghi: `application_id` (của BookStore hay app khác), `user_version` (mới hơn app hay không), rồi `PRAGMA quick_check`. Lúc kiểm không đổi byte nào trong thư mục, kể cả khi còn `-wal` sót lại sau mất điện.
- Migration 0001 chỉ có bảng `settings` và `library_id`. Mỗi ticket sau thêm migration cho bảng của mô-đun mình, vào cuối `MIGRATIONS`.
- Khóa Thư viện là file `library.lock` mở riêng, Windows tự xóa khi app tắt, kể cả tắt đột ngột.
- OneDrive nhận qua biến môi trường và registry, vì máy người dùng chỉ có biến môi trường.
- Một cửa sổ: `tauri-plugin-single-instance`. Vị trí cửa sổ: `tauri-plugin-window-state`, ghi ở `%APPDATA%\BookStore\window.json`. Hộp thoại chọn thư mục: `tauri-plugin-dialog`, chỉ gọi từ Rust qua command mới `folder_pick`.

Đã kiểm: `cargo test`, `npm test`, `tsc`, `cargo clippy`. Trên app thật: `scripts/thu-cua-so.ps1` cho US-03 (một cửa sổ, nhớ vị trí, màn hình cũ không còn); luồng US-01 và US-02 chạy bằng UI Automation, gồm cả hộp thoại của Windows. Trường hợp mở ở tài khoản Windows khác mới test bằng hai phiên trong cùng tài khoản.

Để lại cho ticket sau:
- Nút Khôi phục từ backup hiện nhưng đang tắt, và lời nhắc chọn thư mục backup chưa có nút: ticket 25. Nút Tạo Sách đang tắt: ticket 09.
- `library_check_path` chưa trả chỗ trống trên ổ, vì US-01 không dùng: ticket 25.
- Chép `library.db` trước khi nâng cấp: ticket 26. Hiện nâng cấp lỗi thì cả giao dịch bị bỏ, database còn nguyên bản cũ.
- US-34 tính 7 ngày "từ lúc tạo Thư viện" nhưng spec chưa có chỗ ghi ngày tạo: cần chốt ở ticket 25.
- **Cần người dùng chốt:** Thư viện mất hẳn mà không có backup thì màn hình lỗi không có đường tạo Thư viện mới, vì US-02 chỉ có ba nút. Đề xuất: thêm nút "Tạo Thư viện mới" đưa về Bắt đầu.
