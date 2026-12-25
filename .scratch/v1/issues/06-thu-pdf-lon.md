# 06. Thử: PDF 300 MB đọc từng đoạn

Status: needs-info
Blocked by: 02
Spec: `docs/ban-nhap/index.html`. Spec, mục "Cần thử sớm: PDF 300 MB"; US-15

## Việc cần làm

pdf.js đọc PDF qua protocol `bookdoc://original/{revision_id}`, có hỗ trợ Range, không nạp cả file vào bộ nhớ.

## Xong khi

- PDF 300 MB hiện Trang đầu trong dưới 2 giây.
- Bộ nhớ của app tăng không quá 300 MB khi cuộn hết file.
- Code protocol giữ lại được cho ticket Đọc PDF.

## Comments

**2026-12-25, đã thử. Trang đầu đạt, bộ nhớ chưa đạt. Chờ người dùng chốt.**

Giữ lại cho ticket 12:
- Rust: protocol `bookdoc://original/{revision_id}` (`src-tauri/src/commands/bookdoc.rs`). Nhận Range `a-b`, `a-`, `-n`; mỗi lần trả tối đa 8 MiB; Range sai hoặc ngoài file thì 416 kèm `VALIDATION_ERROR`; bản không có thì 404 `NOT_FOUND`; File gốc mất thì 404 `ORIGINAL_DAMAGED`; CORS chỉ mở cho origin của cửa sổ app, khung đọc (origin "null") không đọc được bằng `fetch`. 13 test. Chưa có Thư viện nên `find_original` chưa tìm được bản nào; ticket 08 và 10 thay bằng tra `revisions`.
- TS: `src/convert/pdf.ts` mở PDF qua `PDFDataRangeTransport`, ta tự đọc từng đoạn bằng `src/convert/rangeFetch.ts`. Không để pdf.js tự gọi mạng, vì lần đầu nó xin cả file rồi mới hủy, Rust sẽ phải đọc hết 300 MB. `disableAutoFetch`, đoạn 64 KB.
- CSP: `connect-src` thêm `bookdoc: http://bookdoc.localhost`.

Chỉ để đo (không vào bản phát hành): feature `thu-pdf` của Rust, trang `src/ui/thu/ThuPdf.tsx` khi build với `VITE_THU_PDF=1`, `scripts/tao-pdf-thu.mjs`, `scripts/do-pdf-thu.ps1`.

File thử: 299 MB, 386 Trang, mỗi Trang một ảnh xám nén Flate khoảng 800 KB, giống sách scan. Không linearized, bảng xref ở cuối. Bản release, cửa sổ 1280 x 820, trang đo tự cuộn hết 386 Trang, mỗi lúc giữ hình 4 Trang.

Trang đầu: **0,31–0,54 giây** qua 5 lần đo. Đạt (< 2 giây). Lúc mở, pdf.js đọc mọi Page dict, mỗi dict kéo theo cả một đoạn: đoạn 64 KB đọc 25 MB, đoạn 256 KB đọc 97 MB.

Bộ nhớ (Private working set của bookstore.exe và mọi tiến trình WebView2 con, mức nền khoảng 75–110 MB):

| Cách vẽ | GPU WebView2 | Tăng cao nhất | Ghi chú |
|---|---|---|---|
| Mỗi Trang một canvas, xóa khi ra xa | bật | +1.510 MB | gpu-process 1,18 GB, đứng ở 950 MB khi ngừng cuộn |
| Như trên | tắt | khoảng +420 MB | renderer tăng đều theo số byte đã đọc |
| Bể 4 canvas dùng lại, không đổi cỡ | bật | khoảng +660 MB | gpu-process tối đa 340 MB, renderer 440 MB |
| Bể canvas, mở lại file mỗi 64 MB đọc | bật | khoảng +570 MB | gpu-process khoảng 330 MB, renderer 260 MB; mở lại 6 lần, mỗi lần khựng tới 0,65 giây và đọc lại 25 MB |
| Bể canvas, mở lại file mỗi 64 MB đọc | tắt | khoảng +300 MB | vẽ chậm hơn, Trang chậm nhất 120 ms |

Hai nguồn tốn bộ nhớ:
1. pdf.js cấp một bộ đệm bằng cả file (`ChunkedStream`, `new Uint8Array(length)`) và giữ mọi đoạn đã đọc, không trả lại. Cuộn hết file là đủ 300 MB trong worker. Đóng file thì worker bị hủy, trả hết; mở lại mỗi 64 MB giữ renderer quanh 200–260 MB.
2. gpu-process của WebView2: đổi cỡ canvas mỗi Trang làm nó lên hơn 1 GB; dùng lại bể canvas cố định cỡ thì dừng ở khoảng 330 MB, có vẻ là bộ đệm có trần của trình duyệt. pdf.js đã vẽ bằng canvas CPU (`willReadFrequently`), nên phần này nằm ở bước hiển thị.

Độ tin cậy: trong vài lần đo, máy đang chạy một game, nên số của gpu-process có thể cao hơn lúc máy rảnh. Trang đo tự cuộn rất nhanh (20–50 ms mỗi Trang), người đọc thật cuộn chậm hơn nhiều. Renderer worker của pdf.js 6 (vẽ trong worker) chưa đo được: lần thử vướng lỗi của chính trang đo, đã sửa sau đó.

**Cần người dùng chốt:** mục tiêu "tăng không quá 300 MB" chỉ đạt khi tắt GPU của WebView2 cho cả app. Đề xuất: đo lại một lần lúc máy rảnh; nếu vẫn quanh +550 MB thì giữ GPU, dùng bể canvas và mở lại file mỗi 64 MB ở ticket 12, rồi đổi tiêu chí thành "renderer không quá 300 MB, gpu-process không tăng theo cỡ file".

Cách đo lại (máy rảnh, đừng chơi game lúc đo, vì cửa sổ app sẽ hiện lên trước):

```powershell
node scripts/tao-pdf-thu.mjs                       # tạo %LOCALAPPDATA%\BookStore-dev\thu\pdf-300mb.pdf
$env:VITE_THU_PDF = '1'; $env:VITE_THU_PDF_RECYCLE_MB = '64'   # bỏ biến sau để không mở lại file
npm run tauri build -- --features thu-pdf --no-bundle
$env:BOOKSTORE_THU_PDF = "$env:LOCALAPPDATA\BookStore-dev\thu\pdf-300mb.pdf"
# $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--disable-gpu'  # để thử tắt GPU
Start-Process "$env:LOCALAPPDATA\BookStore-dev\target\release\bookstore.exe"
.\scripts\do-pdf-thu.ps1 -Giay 45
```

Thời gian Trang đầu và số MB đã đọc hiện ở đầu cửa sổ. Build lại bình thường (`npm run tauri build`) trước khi cài bản thật, để bỏ feature `thu-pdf`.
