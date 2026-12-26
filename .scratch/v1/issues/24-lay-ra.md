# 24. Lưu file gốc, Xuất sách

Status: DONE (2026-12-26)
Blocked by: 11
Spec: `docs/ban-nhap/index.html`. US-31, US-32; mô-đun `export`

## Việc cần làm

Lưu ra giống từng byte, Xuất sách đánh số theo Mục lục.

## Xong khi

- Mọi tiêu chí của US-31, US-32 có test.

## Comments

**2026-12-26, đã làm.**

- Nút Lưu file gốc… ở màn hình Đọc (cửa sổ hẹp thì trong nút ⋯). Chép ra file tạm cạnh chỗ lưu, đúng mã băm rồi mới đổi tên, nên File gốc hỏng thì file đang có ở đó còn nguyên.
- Xuất sách… ở nút ⋯ của Sách. Chép khi đã nhả khóa Thư viện, nên vẫn đọc và viết được trong lúc xuất. Có dòng tiến độ, đóng cửa sổ thì hỏi lại.
- Câu báo File gốc hỏng ở mọi nơi nay đúng như US-31: "File gốc bị hỏng. Hãy khôi phục từ backup."

Đã kiểm:

- `cargo test --lib`, clippy, `tsc`, `npm test`.
- `scripts/thu-lay-ra.mjs` (mới) và các script khác trên Edge ẩn.
- `scripts/thu-app-that.mjs` trên app thật: lưu ra và xuất ra giống hệt File gốc theo SHA-256, đánh số đúng, xuất lần hai ra "(2)".

Giới hạn đã biết:

- Chưa bấm thử hộp lưu và hộp chọn thư mục thật của Windows, vì script không điều khiển được. Script gọi thẳng command phía sau.
- Chưa có nút dừng khi đang xuất.
- App bị tắt đột ngột khi đang xuất thì folder xuất dở còn lại, thiếu file.

**Cần người dùng chốt:**

- Tài liệu có File gốc hỏng thì bỏ qua, xuất phần còn lại và báo tên. Đề xuất: giữ, để một file hỏng không chặn cả quyển.
- Tên file khi xuất lấy theo tên Tài liệu, không theo tên file lúc thêm vào. Đề xuất: giữ, đúng mẫu trong US-32.
