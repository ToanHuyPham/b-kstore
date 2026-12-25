# 01. Cài Visual Studio Build Tools 2026

Status: DONE (2026-12-25)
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

**2026-12-25.** Lần cài đầu dừng với lỗi 1603 ở gói `Microsoft.VisualCpp.RuntimeDebug.14`. Máy còn sót đăng ký dở của Debug Runtime 14.44.35211, cả bản x86 `{BC104582-4691-4D4C-8922-C215D941A2EB}` lẫn x64 `{FE85AA49-3522-4663-9F52-9CD9E9837189}`, không có MSI gốc nên không gỡ được (lỗi 1714). Đã sao lưu rồi xóa các khóa đó trong `HKLM\SOFTWARE\Classes\Installer\{Products,Features,UpgradeCodes}` và `Installer\UserData\S-1-5-18\Products`, sau đó chạy `setup.exe resume`. Kết quả: `vswhere` báo `isComplete=1`, có `msvcrt.lib`, `cargo run` in `Hello, world!`.

`where link.exe` trong terminal thường không ra gì, vì Build Tools không thêm `link.exe` vào PATH chung (chỉ Developer PowerShell mới có). Rust tự tìm linker qua `vswhere` nên vẫn build được. PATH cũng không có `link.exe` của Git chen vào.
