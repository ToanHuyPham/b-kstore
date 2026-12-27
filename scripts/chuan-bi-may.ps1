# Chuẩn bị một máy để build BokStorage. Chạy một lần sau khi clone, hoặc khi đổi máy.
# Repo nằm trong OneDrive, nên phần build nặng đặt ra ngoài ở %LOCALAPPDATA%\BookStore-dev:
#   - target/ của Rust: ghi target-dir vào .cargo/config.toml (file riêng của từng máy, không commit,
#     vì Cargo không đọc biến môi trường trong file này).
#   - node_modules/: junction, cài qua scripts/npm.ps1.

$ErrorActionPreference = 'Stop'
$repo   = Split-Path $PSScriptRoot -Parent
$target = (Join-Path $env:LOCALAPPDATA 'BookStore-dev\target') -replace '\\', '/'

New-Item -ItemType Directory -Force (Join-Path $repo '.cargo') | Out-Null
$config = @"
# Do scripts/chuan-bi-may.ps1 tạo cho máy này. Không commit.
[build]
target-dir = "$target"
"@
[IO.File]::WriteAllText((Join-Path $repo '.cargo\config.toml'), $config, (New-Object Text.UTF8Encoding $false))
"target-dir = $target"

& (Join-Path $PSScriptRoot 'npm.ps1') ci
