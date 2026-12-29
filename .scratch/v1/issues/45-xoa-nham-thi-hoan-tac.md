# 45. Xóa nhầm thì thấy ngay và hoàn tác được

Status: DONE (2026-12-29)
Blocked by: 43

Story: US-28, US-29, US-55. Người dùng yêu cầu 29/12/2026: "làm animation và hoàn tác lại cho nếu xóa nhầm file".

## Việc

- Câu báo sau khi xóa có nút Hoàn tác, vạch cạn dần 10 giây, và ở lại khi sang màn hình khác. Trước đây nút tên Khôi phục, chuyển màn hình là mất.
- Ctrl + Z làm như nút đó, trừ khi đang đọc, đang viết hay đang gõ trong một ô.
- Xóa Mục cũng hoàn tác được ngay: `section_delete` giờ trả `trash_id` như `book_delete`, `documents_delete`.
- `src/ui/Glide.tsx`: dòng vừa xóa mờ dần, dòng dưới trượt lên, dòng trở lại có vệt màu. Dùng ở lưới Sách, Mục lục, Sắp xếp Mục lục, Thùng rác. Đổi thứ tự bằng Lên, Xuống hay kéo thả cũng trượt theo.

## Comments

**Tự chốt theo đề xuất, người dùng đổi được:**

- Chỉ hoàn tác được lần xóa gần nhất. Lần trước đó thì lấy lại trong Thùng rác.
- Ctrl + Z chỉ có tác dụng khi câu báo còn hiện, để không lỡ tay đưa về thứ đã xóa từ lâu.
- Xóa Mục và Sách có Tài liệu vẫn hỏi trước như US-28.

**Cần người dùng chốt:** câu "đổi tên file, lưu riêng thành 1 bộ" được hiểu là bộ cài mới, đặt tên rõ và để riêng một thư mục. Nếu ý là một tính năng trong app thì mở ticket mới.

**Đã kiểm:** 325 test giao diện, 376 test Rust, 25 script trên Edge, `thu-app-that.mjs` trên bản release (87 bước). `thu-ve-khi-viet.mjs` trượt một lần ở lượt chạy cả bộ, chờ quá 6 giây chưa thấy Khung đọc mở lại. Chạy lại 26 lượt, 20 lượt trong đó lúc máy đang build, thì không gặp nữa nên chưa rõ nguyên nhân.
