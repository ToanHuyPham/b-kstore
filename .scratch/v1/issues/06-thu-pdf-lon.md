# 06. Thử: PDF 300 MB đọc từng đoạn

Status: DONE (2026-12-25)
Blocked by: 02
Spec: `docs/ban-nhap/index.html`. Spec, mục "Cần thử sớm: PDF 300 MB"; US-15

## Việc cần làm

pdf.js đọc PDF qua protocol `bookdoc://original/{revision_id}`, có hỗ trợ Range, không nạp cả file vào bộ nhớ.

## Xong khi

- PDF 300 MB hiện Trang đầu trong dưới 2 giây.
- Bộ nhớ của app tăng không quá 450 MB khi cuộn hết file, và không tăng theo cỡ file. (Người dùng nới từ 300 MB ngày 25/12/2026, xem Comments.)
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

Thời gian Trang đầu và số MB đã đọc hiện ở đầu cửa sổ. Xong thì gỡ biến rồi mới build bản thật, nếu không trang đo sẽ thay cả app trong bộ cài:

```powershell
Remove-Item Env:VITE_THU_PDF, Env:VITE_THU_PDF_RECYCLE_MB, Env:BOOKSTORE_THU_PDF, Env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS -ErrorAction SilentlyContinue
npm run tauri build
```

**2026-12-25, sau code review.** Đã sửa:
- Request không có Range chỉ được trả cả file khi file không quá 32 MiB (`MAX_WHOLE`). File lớn hơn thì trả 416 kèm độ dài, phải đọc từng đoạn. Trước đó request không có Range nạp cả file 300 MB.
- Mọi response có `X-Content-Type-Options: nosniff` và `Content-Security-Policy: sandbox`, để File gốc mở thẳng (ví dụ SVG) không chạy được script.
- Trang đo chỉ bật khi `VITE_THU_PDF` đúng bằng `1`; cách đo có thêm bước gỡ biến.
- Câu báo lỗi dùng "Tài liệu" thay "file"; gộp hàm đọc chữ số; `read_range` chỉ trả nội dung.

Để lại, kèm lý do:
- Khung đọc vẫn tải được File gốc qua `<img>` hay `<video>`, vì request kiểu này không có header Origin và đến từ cùng WebView với cửa sổ chính, Rust không phân biệt được. Lớp chặn là sandbox và CSP của Bản đọc (ticket 13). Ticket 11 và 13 cần nhớ việc này.
- Protocol gọi thẳng `files::` và tự đổi lỗi đọc file ra `ORIGINAL_DAMAGED`. Khi có `library.db` (ticket 08, 10), phần tra `revisions` và kiểm File gốc chuyển xuống `services/`.
- pdf.js 6 không còn option `isEvalSupported`, và không có `eval` hay `new Function` trong bản build; CSP cũng không có `unsafe-eval`.
- Ảnh lớn hơn 32 MiB mà hiện bằng `<img>` (ticket 11) phải đọc từng đoạn rồi tạo blob, hoặc nâng `MAX_WHOLE`.

**2026-12-25, đo lại lúc máy rảnh (không có game).** Mức nền là lúc cửa sổ đã hiện mà chưa mở PDF, khoảng 110 MB.

| Cấu hình | Trang đầu | Tăng cao nhất |
|---|---|---|
| Bể canvas, mở lại file mỗi 64 MB | 516 ms | +515–580 MB |
| Bể canvas, mở lại mỗi 32 MB | – | +483 MB |
| Mở lại thường xuyên, cờ WebView2 `--disable-accelerated-2d-canvas` | 269 ms | +375–425 MB; gpu-process dừng ở 176 MB thay vì 300+ |
| `--force-gpu-mem-available-mb=128` | – | không đỡ: gpu-process vẫn 260–310 MB |

Hai lần đo "mở lại mỗi 32 MB" vướng lỗi của trang đo: ngưỡng tính cả 26 MB đọc lúc mở, nên mở lại 32 lần và đọc tổng 1 GB. Đã sửa, giờ chỉ tính phần đọc sau lúc mở.

Chỉ riêng việc mở file và vẽ Trang đầu đã tăng khoảng 180 MB (worker pdf.js, bộ đệm cỡ cả file, khởi động GPU). Phần tăng khi cuộn tiếp thì có trần, không tăng theo cỡ file nữa. Muốn xuống dưới 300 MB mà vẫn bật GPU thì phải sửa `ChunkedStream` của pdf.js để không cấp bộ đệm bằng cả file.

**2026-12-25, người dùng chốt, đóng ticket.** Nới tiêu chí bộ nhớ từ 300 MB thành "tăng không quá 450 MB và không tăng theo cỡ file". Cấu hình tốt nhất đo được +375–425 MB, đạt tiêu chí mới. Không tắt GPU, không sửa pdf.js. Việc chuyển sang ticket 12 đã ghi trong ticket đó.
