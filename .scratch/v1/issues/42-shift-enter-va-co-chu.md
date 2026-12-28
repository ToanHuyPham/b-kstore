# 42. Shift + Enter và nút cỡ chữ khi viết

Status: DONE (2026-12-28)
Blocked by: 37, 41

Story: US-37, US-22. Người dùng báo 28/12/2026: hai dòng `MAN:` và `WAN:` nằm sát nhau, các dòng khác thì cách xa. Người dùng cũng muốn chỉnh cỡ chữ.

## Việc

- `src/edit/spacing.ts`: Shift + Enter làm như Enter, trừ trong ô bảng.
- `src/ui/Writer.tsx`: nút A− và A+ trên thanh công cụ, có ở cả khung chữ thường.

## Comments

**2026-12-28, nguyên nhân tìm được:** bản nháp có ngắt dòng mềm (hai dấu cách rồi xuống dòng) giữa hai dòng đó. Trong khung soạn, Shift + Enter tạo ra nó, Enter thì không. Nhiều khả năng là tay chưa nhả Shift sau khi gõ dấu `:`.

**Tự chốt theo đề xuất:**

- Cỡ chữ là của cả bài, dùng chung cài đặt 5 mức với lúc đọc. Không có cỡ riêng cho từng chữ, vì Markdown không ghi được.
- Ngắt dòng mềm đã có trong bài cũ thì giữ nguyên.

Kiểm bằng `src/edit/spacing.test.ts`, `src/ui/Writer.test.tsx`, `scripts/thu-phim-tat.mjs`. Chưa thử với bộ gõ Unikey thật.
