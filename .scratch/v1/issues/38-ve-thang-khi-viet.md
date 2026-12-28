# 38. Vẽ thẳng lên bài đang viết

Status: DONE (2026-12-28)
Blocked by: 33, 37

Story: US-53, US-51. Người dùng yêu cầu 28/12/2026: vẽ trực tiếp vào bài, không phải vẽ vào hình rồi thêm vào.

## Việc

- Nút Bút trên thanh công cụ của màn hình Viết thay nút Vẽ tay. Nét là Nét bút của US-53, đọc hay viết đều thấy.
- `src/ui/padInk.ts`: trong lúc viết, nét bám vào vị trí trong khung soạn nên đi theo chữ. `TextInk` dùng chung cho đọc và viết qua `Sheet`.
- Migration 0015: `edit_sessions.strokes`. `edit_save_draft` và `edit_finish` nhận `strokes`, `edit_begin` trả `strokes` và `drawn`.

## Comments

**2026-12-28, tự chốt theo đề xuất:**

- Bỏ nút tạo Hình vẽ tay mới, để không có hai cách vẽ. Hình cũ vẫn hiện, bấm đúp vẫn vẽ tiếp được.
- Nét không ghi vào file .md, như ticket 33. App khác mở file, hay Lưu file gốc, thì không thấy nét.
- Ctrl + Z của bút và của chữ tách riêng: đang cầm bút thì lùi nét, đang gõ thì lùi chữ.
- File .txt và bài mở ở dạng chữ Markdown chỉ vẽ được khi đọc.
- Vẽ dưới dòng cuối thì tờ giấy dài thêm, cả khi đọc.

Kiểm bằng `scripts/thu-ve-khi-viet.mjs` trên Edge chạy ẩn và test Rust. Đã viết thêm bước này vào `scripts/thu-app-that.mjs` nhưng chưa chạy, vì BokStorage đang mở. Chưa thử bút cảm ứng.
