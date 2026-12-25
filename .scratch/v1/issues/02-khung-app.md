# 02. Khung app: Tauri 2, React, lớp platform, build ra .exe

Status: ready-for-agent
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
