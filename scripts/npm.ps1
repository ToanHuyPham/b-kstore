# Cài hay gỡ gói npm ở ngoài OneDrive.
# npm install chạy thẳng trong repo sẽ thay junction node_modules bằng thư mục thật nằm trong OneDrive.
# Script này chạy npm ở %LOCALAPPDATA%\BookStore-dev\npm, chép package.json và package-lock.json qua lại,
# rồi nối node_modules của repo tới đó bằng junction.
#
#   .\scripts\npm.ps1                    # npm install
#   .\scripts\npm.ps1 ci
#   .\scripts\npm.ps1 install -D ten-goi
#
# npm test, npm run ... thì chạy thẳng trong repo như thường.

param([Parameter(ValueFromRemainingArguments = $true)] [string[]] $NpmArgs)

$ErrorActionPreference = 'Stop'
$repo  = Split-Path $PSScriptRoot -Parent
$ngoai = Join-Path $env:LOCALAPPDATA 'BookStore-dev\npm'
$nm    = Join-Path $repo 'node_modules'

$hienCo = Get-Item $nm -Force -ErrorAction SilentlyContinue
if ($hienCo -and $hienCo.LinkType -ne 'Junction') {
  throw "$nm đang là thư mục thật trong OneDrive (có lẽ do chạy npm install trong repo). Xóa nó rồi chạy lại script."
}

New-Item -ItemType Directory -Force $ngoai | Out-Null
foreach ($f in 'package.json', 'package-lock.json') {
  if (Test-Path (Join-Path $repo $f)) { Copy-Item (Join-Path $repo $f) $ngoai -Force }
}

if (-not $NpmArgs) { $NpmArgs = @('install') }
Push-Location $ngoai
try {
  npm @NpmArgs
  if ($LASTEXITCODE) { throw "npm $($NpmArgs -join ' ') lỗi, mã $LASTEXITCODE" }
} finally {
  Pop-Location
}

foreach ($f in 'package.json', 'package-lock.json') {
  if (Test-Path (Join-Path $ngoai $f)) { Copy-Item (Join-Path $ngoai $f) $repo -Force }
}

if (-not $hienCo) {
  cmd /c mklink /J "$nm" (Join-Path $ngoai 'node_modules') | Out-Null
}
"node_modules -> $(Join-Path $ngoai 'node_modules')"
