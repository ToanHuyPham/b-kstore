# Đóng vai người dùng trong Word, Excel, PowerPoint thật: dùng cho thu-sua-office-that.mjs.
#   sua-office.ps1 -App word|excel|powerpoint -Path <bản làm việc> -Do luu|dong|password [-Text <chữ thêm vào>]
# Chỉ đụng tới đúng file ở -Path. `dong` tắt luôn app khi không còn file nào khác đang mở.
param([string]$App, [string]$Path, [string]$Do, [string]$Text = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Get-OpenFile {
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Milliseconds 500
        # Office vừa mở chưa đăng ký app, nhưng có đăng ký từng file. File chưa bị khóa thì chưa mở xong: nối lúc đó
        # COM sẽ tự mở một bản khác.
        try { [IO.File]::Open($Path, 'Open', 'Write', 'ReadWrite').Close(); continue } catch { }
        if ($i -lt 4) { continue }
        try {
            $d = [Runtime.InteropServices.Marshal]::BindToMoniker($Path)
            if ($d.FullName -eq $Path) { return $d }
        } catch { }
    }
    throw "Không thấy $Path đang mở trong $App"
}

$doc = Get-OpenFile
switch ($Do) {
    luu {
        switch ($App) {
            word { $doc.Content.InsertAfter($Text) }
            excel { $doc.Worksheets.Item(1).Range('A1').Value2 = $Text }
            default { $doc.Slides.Item(1).Shapes.AddTextbox(1, 10, 10, 400, 50).TextFrame.TextRange.Text = $Text }
        }
        $doc.Save()
    }
    password { $doc.Password = 'thu'; $doc.Content.InsertAfter(' khoa'); $doc.Save() }
    dong {
        $office = $doc.Application
        $list = switch ($App) { word { , $office.Documents } excel { , $office.Workbooks } default { , $office.Presentations } }
        switch ($App) { word { $doc.Close(0) } excel { $doc.Close($false) } default { $doc.Close() } }
        if ($list.Count -eq 0) { $office.Quit() }
    }
}
