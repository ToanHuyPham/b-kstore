# Kiểm US-03 trên app thật: chỉ một cửa sổ, nhớ vị trí, màn hình cũ không còn thì về màn hình chính.
# Hai việc này do plugin và Windows làm nên cargo test và Vitest không kiểm được.
# Cấu hình nằm ở thư mục tạm, không đụng tới Thư viện thật. Cửa sổ app sẽ hiện lên vài lần, khoảng 20 giây.
#
#   npm run tauri build -- --no-bundle
#   .\scripts\thu-cua-so.ps1
#   .\scripts\thu-cua-so.ps1 -Exe duong\dan\bokstorage.exe

param([string] $Exe = "$env:LOCALAPPDATA\BookStore-dev\target\release\bokstorage.exe")
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Win {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MonitorInfo { public int Size; public Rect Monitor, Work; public uint Flags; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int ht, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr m, ref MonitorInfo i);
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr p);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int max);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  public static void Close(IntPtr h) { PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); } // WM_CLOSE
  // Cửa sổ app của tiến trình pid. Không dùng Process.MainWindowHandle, vì nó hay lấy nhầm cửa sổ ẩn của plugin.
  public static IntPtr Find(int pid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, p) => {
      uint owner; GetWindowThreadProcessId(h, out owner);
      var title = new StringBuilder(64); GetWindowText(h, title, 64);
      if (owner == pid && IsWindowVisible(h) && title.ToString() == "BokStorage") { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static string Where(IntPtr h) { Rect r; GetWindowRect(h, out r); return r.Left + "," + r.Top + " " + (r.Right - r.Left) + "x" + (r.Bottom - r.Top); }
  public static bool OnPrimary(IntPtr h) {
    IntPtr m = MonitorFromWindow(h, 0); // 0: không nằm trên màn hình nào thì trả null
    if (m == IntPtr.Zero) return false;
    var i = new MonitorInfo(); i.Size = Marshal.SizeOf(i); GetMonitorInfo(m, ref i);
    return (i.Flags & 1) == 1;
  }
}
'@
[void][Win]::SetProcessDPIAware()

$mutex = $null
if ([Threading.Mutex]::TryOpenExisting('com.bookstore.desktop-sim', [ref] $mutex)) {
  $mutex.Dispose()
  throw 'BokStorage đang mở. Hãy đóng app rồi chạy lại.'
}
if (-not (Test-Path $Exe)) { throw "Không thấy $Exe. Hãy build trước." }

$tam = Join-Path ([IO.Path]::GetTempPath()) "bokstorage-thu-$PID"
New-Item -ItemType Directory $tam | Out-Null
$cu = @{ APPDATA = $env:APPDATA; WEBVIEW2_USER_DATA_FOLDER = $env:WEBVIEW2_USER_DATA_FOLDER }
$started = @()

function Wait-Until([scriptblock] $Condition, [string] $What, [int] $Seconds = 15) {
  $until = (Get-Date).AddSeconds($Seconds)
  while (-not (& $Condition)) {
    if ((Get-Date) -gt $until) { throw "SAI: chờ $Seconds giây mà chưa $What" }
    Start-Sleep -Milliseconds 100
  }
}
function Open-App {
  $p = Start-Process $Exe -PassThru
  $script:started += $p
  Wait-Until { $p.HasExited -or [Win]::Find($p.Id) -ne 0 } 'thấy cửa sổ'
  if ($p.HasExited) { throw 'SAI: app tắt ngay khi mở' }
  Start-Sleep -Milliseconds 800 # cửa sổ hiện rồi plugin mới đặt lại vị trí
  @{ Process = $p; Window = [Win]::Find($p.Id) }
}
function Close-App($a) {
  [Win]::Close($a.Window)
  Wait-Until { $a.Process.HasExited } 'tắt được app'
}
function Assert([bool] $Ok, [string] $What) {
  if (-not $Ok) { throw "SAI: $What" }
  "đúng: $What"
}

try {
  $env:APPDATA = $tam
  $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $tam 'webview2'

  $app = Open-App
  [void][Win]::SetWindowPos($app.Window, 0, 140, 90, 1010, 710, 0x14)
  Start-Sleep -Milliseconds 300
  $truoc = [Win]::Where($app.Window)
  Close-App $app

  $app = Open-App
  $sau = [Win]::Where($app.Window)
  Assert ($sau -eq $truoc) "nhớ vị trí và kích thước cửa sổ ($truoc; mở lại: $sau)"

  [void][Win]::ShowWindow($app.Window, 6) # thu nhỏ
  Wait-Until { [Win]::IsIconic($app.Window) } 'thu nhỏ được cửa sổ'
  $hai = Start-Process $Exe -PassThru
  $started += $hai
  Wait-Until { $hai.HasExited } 'thấy lần mở thứ hai tự tắt'
  Wait-Until { -not [Win]::IsIconic($app.Window) } 'thấy cửa sổ cũ hiện lại'
  Wait-Until { [Win]::GetForegroundWindow() -eq $app.Window } 'thấy cửa sổ cũ lên trước'
  Assert (-not $app.Process.HasExited) 'mở lần hai thì cửa sổ đang có lên trước, không mở thêm'
  Close-App $app

  $file = Join-Path $tam 'BokStorage\window.json'
  $state = Get-Content $file -Raw | ConvertFrom-Json
  foreach ($k in 'x', 'prev_x') { $state.main.$k = -30000 }
  [IO.File]::WriteAllText($file, ($state | ConvertTo-Json -Depth 5))
  $app = Open-App
  Assert ([Win]::OnPrimary($app.Window)) "màn hình cũ không còn thì hiện ở màn hình chính ($([Win]::Where($app.Window)))"
  Close-App $app
} finally {
  foreach ($k in $cu.Keys) { [Environment]::SetEnvironmentVariable($k, $cu[$k], 'Process') }
  foreach ($p in $started) { if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force } }
  Start-Sleep -Milliseconds 500 # WebView2 nhả file
  Remove-Item $tam -Recurse -Force -ErrorAction SilentlyContinue
}
