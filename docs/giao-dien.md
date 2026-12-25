# Giao diện đã chọn

Chọn ngày 25/12/2026: **Kệ sách** (hướng A), khi đọc thì **lật ngang** như hướng C. Bản nháp bấm thử được nằm ở branch `prototype/giao-dien`, file `prototype/giao-dien.html`, hướng D.

## Màn hình

| Màn hình | Bố cục |
| --- | --- |
| Màn hình chính | Kệ trên là Tài liệu đang đọc dở, kệ dưới là mọi Sách đứng bằng bìa. Dải ruy băng trên bìa cho biết đã đọc tới đâu |
| Mở Sách | Quyển sách mở đôi: trái là bìa và nút, phải là Mục lục có dòng chấm |
| Đọc | Sách mở, hai trang cạnh nhau, lật ngang. Mép giấy hai bên là các Tài liệu trước và sau |
| Viết | Một tờ giấy ở giữa, thanh công cụ dính trên đầu tờ giấy |

HTML, bảng tính, ảnh, âm thanh và video không lật ngang, vì chúng có bố cục riêng.

## Màu

| Vai trò | Sáng | Tối |
| --- | --- | --- |
| Tường (nền) | `#F0BE4A` | `#33261A` |
| Kệ gỗ | `#5A3420` | `#150D08` |
| Giấy | `#FFFFFF` | `#1D1814` |
| Chữ trên giấy | `#2A190E` | `#EFE3D2` |
| Chữ phụ | `#6A5647` | `#B9A48C` |
| Nhấn (nút chính, đang đọc) | `#A32A20` | `#F09A6B` |

## Chữ

- **Literata:** tên Sách, tên Tài liệu, nội dung khi đọc.
- **Be Vietnam Pro:** nút, nhãn, mọi chữ của giao diện.

Hai font đóng gói kèm app, vì app không dùng mạng.

## Quy tắc

- Mỗi màn hình chỉ có một nút màu nhấn.
- Trạng thái đọc luôn có hình kèm theo, không chỉ dựa vào màu: vòng rỗng, nửa vòng, dấu tích.
- Bản tối không đổi màu PDF, slide, ảnh và HTML.
- Cửa sổ hẹp hơn 1000 px thì chỉ hiện một trang.
