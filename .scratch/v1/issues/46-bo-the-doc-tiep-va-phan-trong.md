# 46. Bỏ thẻ Đọc tiếp và các phần trống ở cột phải

Status: DONE (2026-12-29)
Blocked by: 43

Story: US-04, US-14, US-19, US-21, US-48. Người dùng yêu cầu 29/12/2026, kèm ảnh chụp thẻ Đọc tiếp ở màn hình chính và phần Bookmark, Đoạn tô, Thông tin ở cột phải: "bỏ phần này đi".

## Việc

- `src/ui/Home.tsx`: bỏ thẻ Đọc tiếp. Nút Đọc tiếp trong màn hình Sách vẫn còn.
- `src/ui/Reader.tsx`: bỏ phần Thông tin. Bookmark và Đoạn tô chỉ hiện khi Tài liệu đã có.

## Comments

**Cần người dùng chốt** (đã làm theo đề xuất):

- Có Bookmark hay Đoạn tô rồi thì danh sách vẫn hiện ở cột phải, vì ở cửa sổ rộng đó là chỗ duy nhất để mở lại Bookmark.
- Bookmark đầu tiên của một Tài liệu chỉ đánh dấu được bằng Ctrl + B khi cửa sổ rộng.
- `home_get` vẫn trả `continue_reading`, giao diện không dùng nữa.

**Đã kiểm:** 325 test giao diện, 25 script trên Edge, `thu-app-that.mjs` trên bản release (87 bước). Hai chỗ chập chờn, chạy lại thì qua: `thu-ve-khi-viet.mjs` trượt bước ảnh nạp chậm khi chạy 5 script cùng lúc; `thu-app-that.mjs` có một lượt chờ quá 5 giây app mới tắt sau khi khôi phục backup. Chưa rõ nguyên nhân.
