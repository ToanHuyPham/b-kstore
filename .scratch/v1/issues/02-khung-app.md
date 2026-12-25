# 02. Khung app: Tauri 2, React, lớp platform, build ra .exe

Status: DONE (2026-12-25)
Blocked by: 01
Spec: `docs/ban-nhap/index.html`. ADR 0001, ADR 0003; spec, mục Kiến trúc

## Việc cần làm

Dựng bộ khung rỗng chạy được từ đầu tới cuối, để mọi ticket sau chỉ việc thêm vào.

- `src-tauri/` theo đúng các lớp của spec: `commands/`, `services/`, `store/`, `files/`, `platform/`. `src/` có `ui/` và `convert/`.
- React, TypeScript, Vite. Font Literata và Be Vietnam Pro đóng gói kèm app.
- Cửa sổ ba cột rỗng theo `docs/giao-dien.md`, có nền Mica. Windows tắt Transparency effects thì nền đặc.
- `platform/` có trait cho nền cửa sổ, bản cài cho Windows. Ngoài `platform/` không có `#[cfg(windows)]`.
- Một command mẫu đi qua đủ các lớp, trả lỗi theo dạng `{code, message, details}`.
- CSP chặt, không có quyền mạng. Khung đọc không gọi được command.
- `cargo test` và `npm test` (Vitest) chạy được, mỗi bên có một test mẫu.

## Xong khi

- `npm run tauri build` ra file `.exe` cài được, mở lên thấy cửa sổ ba cột có Mica.
- `cargo test` và `npm test` đều xanh.
- Thư mục `target/` và Thư viện dùng để test nằm ngoài OneDrive.

## Ghi chú

Repo nằm trong OneDrive. `target/` của Rust nặng vài GB và `node_modules/` có hàng chục nghìn file, OneDrive sẽ sync liên tục. Đề xuất: đặt `target-dir` ra ngoài OneDrive trong `.cargo/config.toml`. Với `node_modules/`, hỏi người dùng có muốn chuyển cả repo ra ngoài OneDrive không.

## Comments

**2026-12-25, dựng khung.** Đã có:

- `src-tauri/src/` chia `commands/`, `services/`, `store/`, `files/`, `platform/`; `src/` có `ui/`, `convert/`. Command mẫu `app_state` đi qua đủ các lớp: `platform` cho thư mục cấu hình, `files` đọc `config.json`, `store` cho tên `library.db`, `services` chọn màn hình, `commands` đổi lỗi ra `{code, message, details}`.
- `app_state` mới làm phần khung: không có `config.json` thì ra Bắt đầu; thư mục mất thì `LIBRARY_NOT_FOUND`; thư mục không có `library.db` thì `NOT_A_LIBRARY`; `config.json` hỏng thì `IO_ERROR`. Ticket 08 làm tiếp: mở database, `LIBRARY_DAMAGED`, `LIBRARY_NEWER`, `LIBRARY_LOCKED`. **Cần người dùng chốt ở ticket 08:** `config.json` hỏng thì báo lỗi như hiện tại, hay coi như chưa có Thư viện và về màn hình Bắt đầu.
- Thêm command `window_backdrop` (Rust đọc Transparency effects trong registry, giao diện hỏi lại mỗi lần cửa sổ được focus) và mã lỗi `INTERNAL_ERROR`; đã ghi vào spec.
- CSP chặt, `default-src 'none'`, không có plugin, capability `main` chỉ cho hai command. Khung đọc `ReadingFrame` là iframe `sandbox=""`, chưa dùng trên màn hình nào.
- Cột phải hiện luôn cho dễ thấy ba cột. Khi có màn hình Đọc (ticket 11) thì chỉ hiện ở Đọc và Viết, theo `docs/giao-dien.md`.
- `target/` và `node_modules/` ở `%LOCALAPPDATA%\BookStore-dev\`. npm thay junction bằng thư mục thật khi chạy trong repo, nên cài gói qua `scripts/npm.ps1`.

Đã kiểm: `npm test` 15 test, `cargo test` 8 test, `tsc`, `cargo clippy` sạch. `npm run tauri build` ra `BookStore_0.1.0_x64-setup.exe` (2,24 MB). Chạy `bookstore.exe` thấy ba cột, chữ Literata và Be Vietnam Pro, màn hình Bắt đầu, nền đặc tối (máy đang tắt Transparency effects).

Còn người dùng kiểm tay: chạy bộ cài; bật Transparency effects rồi xem Mica.

**2026-12-25, sau code review.** Đã sửa: lỗi không có thư mục cấu hình báo "Không tìm thấy thư mục cấu hình của app." thay cho "Không đọc ghi được APPDATA."; bật Mica thất bại thì `window_backdrop` báo `solid`, không để cửa sổ trong suốt hẳn; kiểu lỗi TS chỉ khai báo một lần. Để lại cho ticket sau: CSP đang `frame-src 'none'`, ticket 11 và 13 phải mở cho `bookdoc:` khi dùng `ReadingFrame`. Hai lớp chặn còn lại của "Nội dung lạ bị nhốt lại" (ammonia, CSP của Bản đọc) thuộc ticket 13.

**2026-12-25, kiểm Mica.** Máy người dùng không bật được Transparency effects trong Settings, nguyên nhân chưa rõ: Windows đã kích hoạt, Energy saver tắt, có driver GPU, không có policy chặn. Người dùng chọn bỏ bước xem Mica, app vẫn giữ Mica như `docs/giao-dien.md`. Trên máy này app luôn ở nền đặc, đã kiểm đúng. Mica thật chưa xem được trên máy nào.

**2026-12-25, sửa nốt lỗi review.** Cột phải không hiện ở Bắt đầu và màn hình chính nữa, đúng `docs/giao-dien.md` ("Chỉ có ở màn hình Đọc và Viết"); CSS tự chuyển sang ba cột khi có `.info`. Mục "Xong khi" ghi "thấy cửa sổ ba cột" nên hiện chỉ thấy hai cột; cột phải sẽ thấy ở ticket 11. `.cargo/config.toml` thôi commit, `scripts/chuan-bi-may.ps1` tạo cho từng máy. Mã lỗi Rust là enum `ErrorCode`. Còn chờ người dùng: chạy bộ cài; chốt `config.json` hỏng thì báo `IO_ERROR` hay về Bắt đầu (ticket 08).

**2026-12-25, đóng ticket.** Người dùng đã chạy bộ cài, cài được. Quyết định về `config.json` hỏng chuyển sang ticket 08.
