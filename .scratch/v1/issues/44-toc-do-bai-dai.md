# 44. Mở và sửa bài dài nhanh hơn

Status: DONE (2026-12-29)
Blocked by: 43

Story: US-14, US-37, US-53. Người dùng hỏi 29/12/2026 đã tối ưu hiệu năng chưa, rồi đồng ý làm tiếp theo số đo trên app thật.

## Việc

- `scripts/do-toc-do.mjs`: đo tốc độ trên app thật với 40 Sách, bài 300 và 3.000 đoạn, PDF 200 Trang chữ, PDF 300 MB.
- `src/edit/schema.ts`: đọc Markdown không còn quét lại cả phần còn lại của bài ở mỗi đoạn. Trước đây bài dài gấp đôi thì chờ gấp bốn.
- `src/ui/ReadingFrame.tsx`: nạp font xong mới dàn trang. Trước đây bài dàn hai lần, chữ nhảy lúc vừa hiện, và nét bút đặt theo chỗ chữ cũ nên lệch 3 px.
- `src/ui/Library.tsx`: ghi chỗ cuộn lúc rời màn hình, không chờ event cuộn.

## Comments

**2026-12-29, đo trên app thật, hai bản chạy xen kẽ, mỗi bản hai lượt.** Một lượt của bản trước chạy lúc máy bận nên cột "Trước" lấy lượt nhanh hơn, cột "Sau" lấy lượt chậm hơn:

| Việc | Trước | Sau |
| --- | --- | --- |
| Bấm Sửa bài 3.000 đoạn | 9.093 ms | 396 ms |
| Bấm Sửa bài 300 đoạn | 226 ms | 149 ms |
| Mở bài 3.000 đoạn | 436 ms | 379 ms |
| Mở bài 300 đoạn | 96 ms | 85 ms |
| Bấm Xong ở bài 3.000 đoạn | 617 ms | 558 ms |

Không đổi, và đã nhanh sẵn: khởi động khoảng 0,75 giây (chừng một nửa là Windows dựng WebView2), mở Sách dưới 30 ms, cuộn chữ và PDF đúng nhịp màn hình 165 Hz, mở PDF 0,2 tới 0,4 giây, RAM.

**Đã xét và bỏ:**

- Vẽ Trang PDF ít chặn hơn: đo thật thì cuộn đã mượt, chỗ khựng chỉ có khi giả lập máy chậm trên Edge.
- Chỉ dàn phần đang thấy của bài dài: Chỗ đang đọc, Đoạn tô và Nét bút đều cần biết chỗ của mọi đoạn, lợi thêm không đáng.
- Đọc thử PDF ngay sau khi thêm để Windows Defender quét trước: giao diện đã đọc file lúc thêm nên không cần.

**Đọc Markdown có cho kết quả như cũ không:** so trên 74 file thật thì giống hệt; 6.000 bài ngẫu nhiên thì khác 2, đều là bảng hỏng nằm sát đoạn khác trong bài có chú thích cuối trang ở dưới. Ở đó bản cũ gộp hay tách đoạn tùy theo chữ ở cuối bài, bản mới đọc như bài không có chú thích. Không mất chữ.

**Thấy thêm, chưa sửa, có từ trước:** bấm đóng cửa sổ thì có lúc app không tắt trong 5 giây. `thu-app-that.mjs` gặp ở bản trước 3 trên 8 lượt, ở bản này 1 trên 5 lượt.
