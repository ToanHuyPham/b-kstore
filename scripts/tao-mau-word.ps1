# Nhờ Word thật tạo file mẫu cho test: mau.docx (tiêu đề, danh sách, bảng, ảnh, đậm, nghiêng), mat-khau.docx, co-macro.docm.
# Word chạy ẩn, không đụng file Word đang mở.
#   powershell -ExecutionPolicy Bypass -File scripts\tao-mau-word.ps1
$ErrorActionPreference = 'Stop'
$out = Join-Path (Split-Path $PSScriptRoot -Parent) 'src-tauri\mau'
Add-Type -AssemblyName System.Drawing
$png = Join-Path ([IO.Path]::GetTempPath()) 'mau-anh.png'
$bitmap = New-Object Drawing.Bitmap 120, 80
$graphics = [Drawing.Graphics]::FromImage($bitmap)
$graphics.Clear([Drawing.Color]::SteelBlue)
$graphics.FillEllipse([Drawing.Brushes]::Orange, 30, 10, 60, 60)
$bitmap.Save($png, [Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose(); $bitmap.Dispose()

$word = New-Object -ComObject Word.Application
try {
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $doc = $word.Documents.Add()
  $sel = $word.Selection
  # -2 Heading 1, -3 Heading 2, -1 Normal, -49 List Bullet, -50 List Number, -63 Title
  function Add-Line([int]$style, [string]$text) { $sel.Style = $doc.Styles.Item([ref]$style); $sel.TypeText($text); $sel.TypeParagraph() }
  Add-Line (-63) 'Báo cáo quý 4'
  Add-Line (-2) 'Kết quả'
  $sel.Style = $doc.Styles.Item([ref]-1)
  $sel.TypeText('Doanh thu '); $sel.Font.Bold = 1; $sel.TypeText('tăng mạnh'); $sel.Font.Bold = 0
  $sel.TypeText(' so với '); $sel.Font.Italic = 1; $sel.TypeText('cùng kỳ'); $sel.Font.Italic = 0; $sel.TypeText('.')
  $sel.TypeParagraph()
  Add-Line (-49) 'Mục một'
  Add-Line (-49) 'Mục hai'
  Add-Line (-50) 'Bước đầu'
  Add-Line (-50) 'Bước sau'
  Add-Line (-3) 'Bảng số liệu'
  $sel.Style = $doc.Styles.Item([ref]-1)
  $table = $doc.Tables.Add($sel.Range, 2, 2)
  $table.Cell(1, 1).Range.Text = 'Tháng'; $table.Cell(1, 2).Range.Text = 'Tiền'
  $table.Cell(2, 1).Range.Text = 'Mười hai'; $table.Cell(2, 2).Range.Text = '1.500.000'
  [void]$sel.EndKey([ref]6)
  $sel.TypeParagraph()
  [void]$sel.InlineShapes.AddPicture($png, $false, $true)
  $sel.TypeParagraph()
  $link = $doc.Hyperlinks.Add($sel.Range, 'https://example.com/a', '', '', 'Xem thêm')
  [void]$sel.EndKey([ref]6)
  foreach ($name in 'mau.docx', 'mat-khau.docx', 'co-macro.docm') {
    $path = Join-Path $out $name
    if (Test-Path $path) { Remove-Item $path }
  }
  # File mẫu nằm trong git: không để lại tên tài khoản Office.
  $doc.RemovePersonalInformation = $true
  # 16 là .docx, 13 là .docm.
  $doc.SaveAs2([ref](Join-Path $out 'mau.docx'), [ref]16)
  $doc.SaveAs2([ref](Join-Path $out 'co-macro.docm'), [ref]13)
  $doc.SaveAs2([ref](Join-Path $out 'mat-khau.docx'), [ref]16, [ref]$false, [ref]'abc')
  $doc.Close([ref]0)
} finally {
  $word.Quit([ref]0)
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word)
  Remove-Item $png
}
