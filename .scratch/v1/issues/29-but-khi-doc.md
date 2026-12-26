# 29. Bút khi đọc

Status: DONE (2026-12-27)
Blocked by: 12

Story: US-49, là việc 6 của ticket 03. Người dùng giao 27/12/2026 ("Làm tất cả lần lượt").

## Việc

- Bảng `strokes`, command `strokes_list`, `stroke_add`, `stroke_delete`.
- Vẽ, tẩy, hoàn tác trên Trang của PDF, slide, bản Đúng bố cục.

## Comments

**2026-12-27, tự chốt theo đề xuất:**

- Chỉ vẽ trên Trang, khác đề xuất ở ticket 03 (có cả đoạn chữ): ở Dễ đọc chữ tự co theo cửa sổ và cỡ chữ, nét khoanh sẽ rơi vào chỗ khác. Chỗ đó đã có Đoạn tô.
- Bề dày nét đi theo bút, không có chỗ chỉnh. Tẩy xóa cả nét, không tẩy từng đoạn.
- Thay file thì nét ở lại đúng số Trang, như Bookmark của PDF. Bản mới có nội dung dồn sang Trang khác thì nét không dồn theo.
- Lưu ngay sau từng nét, không có nút Lưu.

**2026-12-27, đã làm.** Kèm sửa lúc thử: tẩy kéo nhanh nhảy qua nét vì chuột báo thưa, giờ dò cả quãng ở giữa. Đã kiểm: Vitest, `cargo test --lib`, clippy, typecheck, `scripts/thu-but.mjs` trên Edge ẩn, và vẽ bằng chuột lên slide trong app thật. Chưa thử được: bút cảm ứng, màn hình cảm ứng.
