# Đo bộ nhớ cho ticket 06 khi app đang chạy trang đo PDF (xem ticket 06, mục "Cách đo lại").
# Mỗi giây cộng bộ nhớ của bookstore.exe và mọi tiến trình WebView2 con của nó, trong $Giay giây.
# "ws" là Private working set, đúng cột Memory của Task Manager; "priv" là Private bytes (commit) để so.
# Trang đo chờ 4 giây trước khi mở PDF; mức nền lấy ở giây 2 tới 4, lúc cửa sổ đã hiện mà chưa mở PDF.
#
#   .\scripts\do-pdf-thu.ps1 -Giay 120

param([int] $Giay = 120)
$ErrorActionPreference = 'Stop'

function Get-AppTree {
  $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name
  $root = $all | Where-Object { $_.Name -eq 'bookstore.exe' } | Select-Object -First 1
  if (-not $root) { return @() }
  $ids = @($root.ProcessId)
  do {
    $more = @($all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } |
      ForEach-Object { $_.ProcessId })
    $ids += $more
  } while ($more.Count)
  $ids
}

$samples = @()
$start = Get-Date
while (((Get-Date) - $start).TotalSeconds -lt $Giay) {
  $ids = Get-AppTree
  if ($ids.Count) {
    $perf = Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess, WorkingSetPrivate, PrivateBytes |
      Where-Object { $ids -contains $_.IDProcess }
    $s = [pscustomobject]@{
      Giay   = [math]::Round(((Get-Date) - $start).TotalSeconds)
      WsMB   = [math]::Round(($perf | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB)
      PrivMB = [math]::Round(($perf | Measure-Object PrivateBytes -Sum).Sum / 1MB)
    }
    $samples += $s
    "{0,4}s  ws {1,5} MB  priv {2,5} MB" -f $s.Giay, $s.WsMB, $s.PrivMB
  }
  Start-Sleep -Milliseconds 1000
}

if (-not $samples) { 'Không thấy bookstore.exe'; exit 1 }
$base = $samples | Where-Object { $_.Giay -ge 2 -and $_.Giay -le 4 } | Sort-Object WsMB -Descending | Select-Object -First 1
if (-not $base) { $base = $samples[0] }
$peak = $samples | Sort-Object WsMB -Descending | Select-Object -First 1
''
"Mức nền (giây 2 tới 4): ws $($base.WsMB) MB, priv $($base.PrivMB) MB"
"Cao nhất: ws $($peak.WsMB) MB, priv $($peak.PrivMB) MB, ở giây $($peak.Giay)"
"Tăng cao nhất so với mức nền: ws $($peak.WsMB - $base.WsMB) MB, priv $($peak.PrivMB - $base.PrivMB) MB"
