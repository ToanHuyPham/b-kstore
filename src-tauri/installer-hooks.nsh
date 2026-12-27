; Trước ticket 34 app tên là BookStore. Gỡ bản tên cũ trước khi cài, để máy không có hai app cùng dùng một Thư viện.
; Bộ gỡ cũ chạy với /S nên không xóa Thư viện, backup hay cài đặt. Cài đặt do app tự chuyển sang ở lần mở đầu.
!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R1 HKCU "Software\bookstore\BookStore" ""
  ${If} $R1 != ""
  ${AndIf} ${FileExists} "$R1\bookstore.exe"
  ${AndIf} ${FileExists} "$R1\uninstall.exe"
    !insertmacro CheckIfAppIsRunning "$R1\bookstore.exe" "BookStore"
    ; _?= để đợi gỡ xong hẳn. Khi đó bộ gỡ không tự xóa được chính nó.
    ExecWait '"$R1\uninstall.exe" /S _?=$R1' $R2
    ${If} $R2 = 0
      Delete "$R1\uninstall.exe"
      RMDir "$R1"
      DeleteRegKey HKCU "Software\bookstore\BookStore"
      DeleteRegKey /ifempty HKCU "Software\bookstore"
    ${EndIf}
  ${EndIf}
!macroend
