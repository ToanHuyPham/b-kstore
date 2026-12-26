# WebView2 chạy với cờ tiết kiệm RAM, đồ họa chung tiến trình

App gần như chỉ tốn RAM ở WebView2, phần Rust khoảng 5 tới 15 MB. Đo trên app thật ngày 26/12/2026 (`scripts/do-ram.mjs`, PDF 300 MB, 386 Trang):

| Lúc | Trước | Sau |
|---|---|---|
| Màn hình chính | 141–151 MB | 88 MB |
| Đọc bài chữ rất dài (3.000 phần) | 280 MB | 195 MB |
| PDF 300 MB, cao nhất khi cuộn hết | 590 MB | 256 MB |
| Vừa đóng PDF | 252–273 MB | 149 MB |
| Thu nhỏ cửa sổ | 185 MB | 87 MB |

Bốn việc làm nên khác biệt: `--js-flags=--optimize-for-size`, `--in-process-gpu`, mở lại PDF sau mỗi 32 MB đọc thêm thay vì 64 MB, và bảo WebView2 trả RAM khi cửa sổ thu nhỏ (`MemoryUsageTargetLevel`).

`--in-process-gpu` có giá: driver đồ họa sập thì cả WebView2 sập theo, cửa sổ thành trống. Microsoft cũng không cam kết giữ các cờ này. Nên app nghe `ProcessFailed`: sập lần đầu thì ghi file `gpu-rieng` cạnh `config.json` rồi tự mở lại, từ đó để đồ họa ở tiến trình riêng như bình thường. Bài đang viết mất nhiều nhất là phần chưa kịp ghi vào bản nháp. Xóa file `gpu-rieng` thì app thử lại cách tiết kiệm. WebView2 đổi bản mà bỏ cờ thì app vẫn chạy, chỉ tốn RAM hơn.

Đã xét và bỏ: `--disable-gpu` (có khung hình mất 643 ms khi cuộn), `--enable-low-end-device-mode` (không hơn `optimize-for-size`, và có thể giảm chất lượng ảnh).

`scripts/thu-sap.mjs` làm sập thật để kiểm đường lui này.
