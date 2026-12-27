# 33. Vẽ thẳng lên chữ

Status: DONE (2026-12-27)
Blocked by: 29

Story: US-53. Người dùng hỏi 27/12/2026: muốn vẽ, nguệch ngoạc thẳng lên chữ của file .md, không chỉ PDF.

## Việc

- `src/ui/read/textInk.ts`: lớp SVG đè lên Khung đọc, mỗi nét bám vào đoạn chữ hay ảnh ở dưới nó.
- Bảng `strokes` thêm `char_offset`, `quote`, `image_width`; `stroke_add` nhận `anchor`. Đổi bản file thì dò lại chỗ như Đoạn tô.
- Nút Bút, thanh bút dùng chung với PDF: `src/ui/Pen.tsx`.

## Comments

**2026-12-27, tự chốt theo đề xuất:**

- Đổi quyết định ở ticket 29 (chỉ vẽ trên Trang). Mỗi nét bám vào chữ ở giữa nó. Nét dài qua nhiều chữ có thể lệch ở hai đầu khi chữ xuống dòng khác.
- Làm cho mọi loại đọc theo chữ, vì dùng chung một Khung đọc.
- Nét không ghi vào file .md: file vẫn mở được ở app khác, và File gốc không đổi. Muốn hình nằm hẳn trong bài thì dùng Vẽ tay hay Sơ đồ khi viết.
- Vẽ ra lề khi cửa sổ rộng, rồi thu hẹp cửa sổ, thì nét có thể đè lên chữ hoặc bị cắt ở mép.

Sửa luôn: hai hàm tìm chỗ của chữ dùng chung với Đoạn tô so từng đoạn một nên rất chậm ở file dài. Đo với file 6.000 đoạn: ghi một nét từ khoảng 1 giây còn khoảng 0,1 giây. Bookmark và Đoạn tô không còn nhận Tài liệu Sơ đồ ở phía Rust.

Kiểm bằng `scripts/thu-but-chu.mjs`, `scripts/thu-but.mjs` và `scripts/thu-app-that.mjs`. Chưa thử được: bút cảm ứng, màn hình cảm ứng.
