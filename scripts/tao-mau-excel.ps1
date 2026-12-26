# Nhờ Excel thật tạo file mẫu cho test: mau.xlsx, mau.xls, và mau.json ghi đúng chữ Excel hiện trong từng ô.
# Chạy lại khi thêm định dạng cần thử. Excel chạy ẩn, không đụng file Excel đang mở.
#   powershell -ExecutionPolicy Bypass -File scripts\tao-mau-excel.ps1
$ErrorActionPreference = 'Stop'
$out = Join-Path (Split-Path $PSScriptRoot -Parent) 'src-tauri\mau'
$dong = [string][char]0x20AB
$cells = @(
  @(1234567.891, '#,##0.00'), @(1500000, "#,##0 `"$dong`""), @(-1500000, "#,##0 `"$dong`";[Red](#,##0 `"$dong`")"),
  @(1500000, "#,##0\ [`$$dong-42A]"), @(0, '_-* #,##0_-;-* #,##0_-;_-* "-"_-;_-@_-'), @(0.256, '0%'), @(0.2565, '0.00%'),
  @(2.5, '0'), @(1.005, '0.00'), @(-0.4, '0'), @(0.5, '#.##'), @(1234567, '#,##0,'), @(1234567, '0.0,,"M"'),
  @(12345.678, '0.00E+00'), @(0.00012, '0.0E+00'), @(912345678, '0000 000 000'), @(42, '"No. "00000'), @(-5, '0;;'),
  @(150, '[>=100]"big";"small"'), @(50, '[>=100]"big";"small"'), @(0.1234, '0.0##'), @(12, '0.0#'),
  @(46382, 'dd/mm/yyyy'), @(46382, 'm/d/yyyy'), @(46382, '[$-409]d-mmm-yy;@'), @(46382, 'yyyy-mm-dd'), @(46382.5625, 'dd/mm/yyyy hh:mm'),
  @(46382.5625, 'h:mm AM/PM'), @(46382.99999, 'hh:mm:ss'), @(46382.9999, 'h:mm'), @(1.25, '[h]:mm'), @(0.0205, 'mm:ss.0'), @(60, 'dd/mm/yyyy'), @(1, '[$-409]dddd'),
  @(46382, '[$-409]dddd, mmmm dd, yyyy'),
  @(3, 'General'), @(1.5, 'General'), @(0.3333333333333333, 'General'), @(79123456789, 'General'), @(1.5E+20, 'General'), @(-1234.5, 'General'),
  @(0.0000015, 'General'), @(1234567.125, 'General'), @(1234.5, '#,##0.00_);(#,##0.00)'), @(-1234.5, '#,##0.00_);(#,##0.00)')
)
$excel = New-Object -ComObject Excel.Application
try {
  $excel.Visible = $false
  $excel.DisplayAlerts = $false
  $book = $excel.Workbooks.Add()
  while ($book.Worksheets.Count -lt 3) { [void]$book.Worksheets.Add([Type]::Missing, $book.Worksheets.Item($book.Worksheets.Count)) }
  $s = $book.Worksheets.Item(1); $s.Name = 'So'
  $s.Columns.Item(2).ColumnWidth = 60
  $expected = @()
  for ($i = 0; $i -lt $cells.Count; $i++) {
    $row = $i + 1
    $s.Cells.Item($row, 1).NumberFormat = '@'
    $s.Cells.Item($row, 1).Value2 = $cells[$i][1]
    $s.Cells.Item($row, 2).NumberFormat = $cells[$i][1]
    $s.Cells.Item($row, 2).Value2 = [double]$cells[$i][0]
    $expected += $s.Cells.Item($row, 2).Text
  }
  $t = $book.Worksheets.Item(2); $t.Name = "Th$([char]0xE1)ng 12"
  $t.Range('A1').Value2 = "T$([char]0xEA)n"; $t.Range('B1').Value2 = 'Gi' + [char]0xE1; $t.Range('C1').Value2 = 'VAT'
  $t.Range('A2').Value2 = 'But'; $t.Range('B2').Value2 = 10; $t.Range('C2').Formula = '=B2*10%'; $t.Range('C2').NumberFormat = '0.0'
  $t.Range('A4').Formula = '=1/0'; $t.Range('B4').Formula = '=1=1'; $t.Range('C4').Formula = '="a"&"b"'
  $t.Range('A5').Value2 = "hai`ndong"
  $h = $book.Worksheets.Item(3); $h.Name = 'An'; $h.Range('A1').Value2 = 'giau'; $h.Visible = 0
  $intl = @{ decimal = $excel.International(3); thousand = $excel.International(4) }
  # File mẫu nằm trong git: không để lại tên tài khoản Office.
  $book.RemovePersonalInformation = $true
  foreach ($f in @('mau.xlsx', 51), @('mau.xls', 56)) {
    $path = Join-Path $out $f[0]
    if (Test-Path $path) { Remove-Item $path }
    $book.SaveAs($path, $f[1])
  }
  $book.SaveAs((Join-Path $out 'mat-khau.xlsx'), 51, 'abc')
  $book.SaveAs((Join-Path $out 'mat-khau.xls'), 56, 'abc')
  $book.Close($false)
  $json = @{ decimal = $intl.decimal; thousand = $intl.thousand; cells = $expected } | ConvertTo-Json -Depth 4
  [IO.File]::WriteAllText((Join-Path $out 'mau.json'), $json)
} finally {
  $excel.Quit()
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($excel)
}
