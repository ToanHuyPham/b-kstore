# File Office mẫu

Dùng cho `src/platform/windows/office/tests.rs`. Tạo ngày 25/12/2026 bằng Office 16, đã xóa tên người tạo.

| File | Nội dung |
| --- | --- |
| `word.docx`, `word.doc` | "Quyển sách mẫu Word" |
| `excel.xlsx`, `excel.xls` | "Quyển sách mẫu Excel" ở ô A1 |
| `powerpoint.pptx`, `powerpoint.ppt` | Một slide, tiêu đề "Quyển sách mẫu PowerPoint" |
| `*-password.*` | Như trên, đặt password mở file là `bi-mat` |
| `powerpoint-co-link.pptx` | Một bảng link tự động tới `C:\khong-co\nguon.xlsx`, chữ đang lưu là "GIATRICU". Test thay đường dẫn này lúc chạy |
| `macro.doc`, `macro.xls` | Có macro vô hại, xem dưới |

## Macro

Chỉ để kiểm rằng app không cho macro chạy. Macro chỉ chèn chữ vào chính file đang mở:

```vb
' macro.doc, module ThisDocument
Private Sub Document_Open()
    Me.Range.InsertBefore "MACRO DA CHAY "
End Sub

' macro.xls, module ThisWorkbook
Private Sub Workbook_Open()
    Me.Worksheets(1).Range("A2").Value = "MACRO DA CHAY"
End Sub
```

Đã đối chứng: mở qua COM với `AutomationSecurity` mặc định thì cả hai macro đều chạy.
