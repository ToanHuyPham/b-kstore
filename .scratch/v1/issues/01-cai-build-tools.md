# 01. Cài Visual Studio Build Tools 2026

Status: ready-for-human
Spec: `docs/ban-nhap/index.html`. Spec, mục "Cần thử sớm: Build ra .exe"

## Việc cần làm

Rust trên máy dùng toolchain MSVC nhưng chưa có linker C++, nên chưa build được `.exe`. Cài cần quyền admin và tải từ mạng, nên người dùng tự chạy.

```powershell
winget install --id Microsoft.VisualStudio.BuildTools --override "--passive --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

## Xong khi

- Mở terminal mới, `where link.exe` ra đường dẫn trong `Microsoft Visual Studio`, không phải của Git.
- `cargo new --bin thu && cargo run` trong một thư mục tạm in ra `Hello, world!`.

## Comments
