# 37. Gõ, xuống dòng, Tab khi viết

Status: DONE (2026-12-28)
Blocked by: 36

Story: US-37, US-38. Người dùng báo 28/12/2026: gõ, xuống dòng hay Tab khi đang viết thì chậm và lệch.

## Việc

- `src/edit/spacing.ts`: Tab lùi dòng đầu của đoạn, con trỏ không nhảy ra ngoài bài nữa. Dấu cách ở đầu dòng được giữ.
- `src/edit/markdown.ts`: dòng trống ghi thành `&nbsp;`, nên Xong rồi vẫn còn.
- Tắt soát chính tả của Edge ở khung soạn, ô tên và khung chữ thường.
- Hàng nút của bảng treo đè lên bài. Lề của danh sách, ô việc, khối code giống hệt lúc đọc.
- Tự lưu không tính chỗ đang xem nữa, chỉ tính khi Xong.

## Comments

**2026-12-28, nguyên nhân tìm được:**

- Tab ở đoạn văn đưa con trỏ ra nút bấm khác, gõ tiếp thì chữ không vào bài.
- Bấm vào bảng thì cả bài tụt 45 px. Tab ở một mục danh sách thì các dòng dưới tụt 11 px.
- Dấu cách ở đầu dòng và dòng trống mất sau khi Xong.
- Soát chính tả chiếm khoảng một phần ba thời gian mỗi phím ở bài rất dài.

**Tự chốt theo đề xuất:**

- Tab ở đoạn văn là hai dấu cách rộng (U+2003), vì Markdown không có thụt lề đầu dòng.
- Bỏ hẳn soát chính tả, không thêm cài đặt.

Kiểm bằng `src/edit/spacing.test.ts`, `scripts/thu-viet.mjs`, `scripts/thu-ve-khi-viet.mjs`. Kiểu gõ của Unikey và Telex của Windows chỉ thử bằng cách giả phím, chưa thử với bộ gõ thật.
