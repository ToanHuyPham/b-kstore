# 08. Thư viện: tạo, mở, kiểm, nâng cấp, một cửa sổ

Status: ready-for-agent
Blocked by: 02
Spec: `docs/ban-nhap/index.html`. US-01, US-02, US-03; mô-đun `library`

## Việc cần làm

Màn hình Bắt đầu, tạo và mở Thư viện, `config.json`, migration đầu tiên của `library.db` (WAL), khóa Thư viện, plugin single-instance, nhớ vị trí cửa sổ.

## Xong khi

- Mọi tiêu chí của US-01, US-02, US-03 có test.
- Test chạy trên Thư viện mẫu trong thư mục tạm ngoài OneDrive.

## Comments

**2026-12-25, người dùng chốt.** `config.json` hỏng (không đọc được JSON) thì coi như chưa chọn Thư viện và mở màn hình Bắt đầu, không báo `IO_ERROR`. Dữ liệu Sách nằm trong `library.db` nên không mất; người dùng chỉ cần mở lại thư mục Thư viện. Hiện `services::app_state` còn trả `Error::Io` cho trường hợp này (test `config_hong_thi_tra_loi_doc_ghi`), ticket này sửa lại.
