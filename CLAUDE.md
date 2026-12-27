# BokStorage

Thư viện cá nhân: gom nhiều loại file (PDF, Office, Markdown, HTML, EPUB, ảnh, âm thanh, video) thành từng quyển sách, mỗi sách có nhiều mục, để đọc liền mạch và viết thêm ngay trong app. Trước đây chủ sản phẩm chưa có cách lưu nào cố định, file nằm rải rác nhiều nơi.

App trước đây tên là BookStore. Vài chỗ cố ý giữ tên cũ (`BookStore-backup`, dấu trong file `.svg`, `com.bookstore.desktop`, thư mục build), xem `.scratch/v1/issues/34-doi-ten-bokstorage.md` trước khi đổi.

**Quy mô:** 1 người dùng · máy Windows, có thêm bản cài cho Linux · không cần mạng · không có mobile, đăng nhập hay role

**Giai đoạn:** bắt đầu code. Đã duyệt: bước 1 (25/12/2026, gồm cả vòng 4 về viết, sửa và mọi định dạng), hướng giao diện (25/12/2026), màn hình Viết trong bản nháp (chốt tạm 25/12/2026). Còn lại: người dùng duyệt spec v0.3, `docs/phan-quyen.md`, và chốt spec v0.4 cho phần viết và vẽ mới. Ticket ở `.scratch/v1/issues/`.

## Cách làm việc
- Trả lời bằng tiếng Việt, câu ngắn, giữ thuật ngữ kỹ thuật tiếng Anh.
- Tự dùng thật: tài liệu trong app là dữ liệu thật, nên backup và restore phải chạy được. Thủ tục khác thì giữ gọn cho một người.
- Rule nghiệp vụ do người dùng chốt. Thiếu thì hỏi, kèm một đề xuất.
- Đổi rule, quyền hay API thì sửa code, test và docs trong cùng một commit.

## Nguồn sự thật
File chưa có nghĩa là chưa tới bước tạo ra nó.
- `GLOSSARY.md` (bước 1): đọc trước khi đặt tên khái niệm, bảng, API hay chữ trên giao diện.
- `docs/phan-quyen.md` (bước 2): bản gốc về quyền, đọc trước khi thêm hoặc sửa API.
- `docs/ban-nhap/index.html` (bước 2): spec.
- `docs/giao-dien.md` (bước 3): màu, font, bố cục đã chọn, đọc trước khi làm giao diện. Bản nháp ở branch `prototype/giao-dien`.

## Quy tắc cứng
- App không tự gửi hay tải gì qua mạng. Nội dung file lạ không chạy được script và không gọi được command.
- Không ghi đè File gốc. Sửa hay Thay file đều tạo bản mới, bản cũ nằm trong Thùng rác 30 ngày.
- Loại file nào nhận vào thì phải đọc được trong app. Không đọc được thì từ chối ngay lúc thêm.
- Office chạy trên bản chép, tắt macro.
- Test chạy trên dữ liệu mẫu ở thư mục riêng, tách khỏi thư viện thật.

## Kiến trúc
Native app bằng Tauri: Rust ở phía sau, HTML/CSS/TypeScript chạy trong WebView2, trên Linux là WebKitGTK. Lý do ở `docs/adr/0001-native-app-windows-bang-tauri.md`.

Chạy trên Windows 11 và Linux, sau này có thể thêm macOS. Chỗ mỗi hệ điều hành một cách nằm trong `src-tauri/src/platform/` (`windows.rs`, `linux.rs`), ngoài đó không gọi API riêng của hệ điều hành nào. Cấu hình riêng của Linux ở `src-tauri/tauri.linux.conf.json`; đổi cửa sổ trong `tauri.conf.json` thì đổi cả ở đó. Xem `docs/adr/0003-windows-truoc-giu-duong-len-macos-linux.md`.

Repo nằm trong OneDrive, OneDrive có thể khóa hoặc sync dở file đang ghi. Thư viện thật và thư viện dùng để test đều đặt ngoài OneDrive. Phần build cũng đặt ngoài, ở `%LOCALAPPDATA%\BookStore-dev\`. Máy mới hoặc clone mới thì chạy `.\scripts\chuan-bi-may.ps1` một lần:
- `target/` của Rust: `target-dir` trong `.cargo/config.toml`. File này riêng từng máy, script tạo ra, không commit.
- `node_modules/` là junction. Cài hay gỡ gói thì chạy `.\scripts\npm.ps1 install ...`, **không** chạy `npm install` trong repo, vì npm sẽ thay junction bằng thư mục thật trong OneDrive.

## Lệnh
- `npm test`: Vitest. `cd src-tauri; cargo test`: test Rust.
- `cd src-tauri; cargo test office -- --ignored`: test với Word, Excel, PowerPoint thật, có mở cửa sổ Office, mất khoảng 2 phút. Chạy khi sửa `platform/windows/`. Phần Excel tạo PDF cần máy có máy in, không có thì 5 test Excel trượt vì lý do đó.
- `npm run typecheck`: TypeScript.
- `.\scripts\thu-cua-so.ps1`: kiểm một cửa sổ và nhớ vị trí trên app thật, sau khi build. Đóng BokStorage trước khi chạy.
- `npm run build; node scripts/thu-man-hinh-doc.mjs; node scripts/thu-doc-pdf.mjs; node scripts/thu-html.mjs; node scripts/thu-bang-tinh-epub.mjs; node scripts/thu-am-thanh.mjs; node scripts/thu-viet.mjs; node scripts/thu-ve-tay.mjs; node scripts/thu-so-do.mjs; node scripts/thu-ban-cu.mjs; node scripts/thu-sua-office.mjs; node scripts/thu-bookmark.mjs; node scripts/thu-doan-to.mjs; node scripts/thu-but.mjs; node scripts/thu-but-chu.mjs; node scripts/thu-doc-chu-anh.mjs; node scripts/thu-tim.mjs; node scripts/thu-sap-xep.mjs; node scripts/thu-thung-rac.mjs; node scripts/thu-lay-ra.mjs; node scripts/thu-backup.mjs`: kiểm màn hình Đọc, PDF, HTML, Word, bảng tính, EPUB, MP3, MP4, màn hình Viết, Hình vẽ tay, Sơ đồ, Bản cũ, Thay file, Sửa bằng Office, Bookmark, Đoạn tô, Bút trên Trang và trên chữ, Đọc chữ trong ảnh, Tìm, Sắp xếp Mục lục, Thùng rác, Lưu file gốc, Xuất sách, Backup và Khôi phục từ backup trên Edge chạy ẩn, với CSP thật. Chạy khi sửa Khung đọc, PDF, `src/edit/`, `styles.css` hay CSP.
- `node scripts/thu-app-that.mjs <bokstorage.exe> [PDF lớn]`: kiểm app thật từ đầu tới cuối trong thư mục tạm, đo bộ nhớ khi đọc PDF. Có mở cửa sổ. Build bằng `npm run tauri build -- --no-bundle` trước.
- `node scripts/do-ram.mjs <bokstorage.exe> <PDF lớn> [cờ WebView2]`: đo RAM từng màn hình. `node scripts/thu-sap.mjs <bokstorage.exe>`: làm sập WebView2 thật, xem app có tự hồi phục. Có mở cửa sổ. Chạy khi sửa `platform/windows/webview.rs` hay `open_window` trong `lib.rs`. Xem `docs/adr/0004-webview2-tiet-kiem-ram.md`.
- `node scripts/thu-doc-chu-anh-that.mjs <bokstorage.exe>`: đọc chữ PDF scan bằng bộ đọc thật của Windows trên app thật, in tỉ lệ từ đúng, tốc độ, RAM, khoảng 1 phút. Có mở cửa sổ. Chạy khi sửa `platform/windows/ocr.rs`, `services/ocr.rs`, `src/ui/ocrJob.ts` hay `src/ui/read/pageImages.ts`.
- `node scripts/thu-sua-office-that.mjs <bokstorage.exe>`: sửa bằng Word, Excel, PowerPoint thật trên app thật, trong thư mục tạm, khoảng 2 phút. Đóng Office trước. Chạy khi sửa `services/office_edit.rs` hay `src/ui/officeEdits.ts`.
- `powershell -ExecutionPolicy Bypass -File scripts\tao-mau-excel.ps1` và `scripts\tao-mau-word.ps1`: nhờ Office thật tạo lại file mẫu trong `src-tauri/mau/`. Chỉ chạy khi cần thêm trường hợp vào mẫu.
- `node scripts/thu-thu-muc.mjs <bokstorage.exe>`: thêm cả thư mục trên app thật, trong thư mục tạm. Có mở cửa sổ. Chạy khi sửa `services/folder.rs` hay `src/ui/importer.ts`.
- `npm run tauri dev`: chạy app. `npm run tauri build`: ra bộ cài NSIS trong `%LOCALAPPDATA%\BookStore-dev\target\release\bundle\nsis\`.
- Bản Linux: máy này không build được. Push nhánh `linux` thì GitHub Actions (`.github/workflows/linux.yml`) chạy test, thử LibreOffice thật, ra `.deb` và AppImage (artifact `BokStorage-deb`, `BokStorage-AppImage`), rồi chạy `scripts/thu-webkit.mjs`, `scripts/thu-app-that.mjs`, `scripts/thu-sua-libreoffice.mjs` trên app thật. Chạy khi sửa `platform/`, `tauri*.conf.json`, hay giao diện dùng thứ mới của trình duyệt. Push thì hỏi trước.
- Thêm command: khai báo trong `src-tauri/build.rs`, cho phép trong `src-tauri/capabilities/main.json`, ghi vào bảng API của spec.

## Agent skills

### Issue tracker
Ticket là file markdown trong `.scratch/<feature>/issues/`. Đọc `docs/agents/issue-tracker.md` trước khi tạo, tìm hoặc đóng ticket.

### Triage labels
Dùng 5 nhãn mặc định, ghi ở dòng `Status:`. Xem `docs/agents/triage-labels.md`.

### Domain docs
Single-context: một `GLOSSARY.md` và `docs/adr/` ở gốc repo. Xem `docs/agents/domain.md`.
