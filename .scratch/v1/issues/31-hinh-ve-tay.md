# 31. Hình vẽ tay trong Bài viết

Status: DONE (2026-12-27)
Blocked by: 17, 29

Story: US-51, là phần B của ticket 03. Người dùng giao 27/12/2026 ("Làm tất cả lần lượt").

## Việc

- Nút Vẽ tay ở màn hình Viết, khung vẽ dùng chung bút, tẩy, Hoàn tác với Bút khi đọc.
- Lưu thành `.svg` qua `edit_add_image`, bấm đúp để vẽ tiếp.

## Comments

**Tự chốt theo đề xuất:**

- Vẽ trong hộp thoại, không vẽ thẳng giữa bài như bản nháp: khung to hơn, và không lẫn với gõ chữ.
- `.svg` ghi thêm các điểm của nét (`data-points`) để vẽ tiếp. App khác sửa file đó làm hỏng phần này thì hình vẫn hiện, chỉ không vẽ tiếp được.
- Không thêm command hay bảng: hình là ảnh của bài, nên tìm, backup, xuất, Bản cũ có sẵn.
- Nút Ảnh và Vẽ tay chỉ còn hình, chữ hiện khi rê chuột, để thanh công cụ nằm một hàng ở cửa sổ 1280 px.
- Chưa làm: hình ra lề phải, Vẽ ASCII, đổi cỡ hình.

Kiểm bằng `scripts/thu-ve-tay.mjs` và `scripts/thu-app-that.mjs`. Chưa thử bằng bút cảm ứng thật.
