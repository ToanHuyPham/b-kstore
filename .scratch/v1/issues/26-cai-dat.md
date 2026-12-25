# 26. Bộ cài, cập nhật, gỡ app

Status: DONE (2026-12-25)
Blocked by: 08
Spec: `docs/ban-nhap/index.html`. US-36

## Việc cần làm

NSIS cài cho riêng tài khoản, chép library.db trước khi nâng cấp database, README về SmartScreen.

## Xong khi

- Mọi tiêu chí của US-36 thử trên máy thật.

## Comments

**2026-12-25, đã làm.**

- `store::Db::open` cần nâng cấp thì chép `library.db` thành `library-before-upgrade.db` cạnh nó, bằng Backup API của SQLite (có cả phần còn trong `-wal`, chép xong là đã nằm trên đĩa). Bản chép là một file duy nhất (journal `DELETE`), lần nâng sau chép đè lên. Không chép được thì không nâng, báo `MIGRATION_FAILED`.
- Nâng lỗi thì giao dịch bị bỏ, rồi vẫn chép ngược bản đã chép vào database đang mở, phòng migration lỡ ghi ra ngoài giao dịch. Sau đó báo `MIGRATION_FAILED` ("Không nâng cấp được Thư viện."), màn hình lỗi Thư viện có Thử lại như cũ.
- Bộ cài NSIS cho riêng tài khoản (đã có từ ticket 02), thêm giao diện tiếng Việt. Không có updater, app không tự kiểm bản mới.
- `README.md`: cài, SmartScreen, Smart App Control, cập nhật, gỡ.
- Spec: thêm `library-before-upgrade.db` vào cây thư mục Thư viện. `docs/phan-quyen.md`: ghi việc chép trước khi nâng.

Đã kiểm: `cargo test`, `cargo clippy --all-targets`, `npm test`, `npm run typecheck`. Test mới ở `store/` (chép trước khi nâng, không cần nâng thì không chép, lần sau chép đè, bản chép có dữ liệu trong `-wal`, không chép được thì không nâng, migration tự COMMIT giữa chừng rồi lỗi thì về đúng bản đã chép) và `services/` (mở Thư viện cũ thì chép rồi nâng, nâng lỗi thì báo và Thư viện giữ nguyên, lần sau vẫn nhớ để Thử lại). Đã thử bỏ bước chép ngược thì test tự COMMIT đỏ.

Trên máy thật, tài khoản không phải admin, Thư viện mẫu và thư mục backup giả trong `%LOCALAPPDATA%\BookStore-dev\thu-26\`. Ba bộ cài build từ branch này: A (0.1.0), B (0.1.1, thêm một migration thử) và C (0.1.2, thêm một migration lỗi); B và C không commit.
- Cài: bộ cài có `requestedExecutionLevel asInvoker`, chạy im lặng và chạy qua giao diện (UI Automation, chụp bằng PrintWindow) đều không hỏi quyền admin, cài vào `%LOCALAPPDATA%\BookStore`, có BookStore trong Start Menu. Mở app thấy màn hình chính của Thư viện mẫu.
- Cập nhật: cài B đè lên A trong lúc A đang mở. Bộ cài đóng A, `config.json` giữ nguyên. Mở B: Thư viện lên bản 2, có `library-before-upgrade.db` ở bản 1, đủ dữ liệu, `integrity_check` ok.
- Nâng cấp lỗi: cài C, mở app thấy "Không nâng cấp được Thư viện.". `library.db` vẫn ở bản 2, không có bảng của migration lỗi. Cài lại B (bản cũ hơn) thì mở được Thư viện như thường.
- Gỡ: im lặng, im lặng với `/DELETEAPPDATA`, và qua giao diện có chọn ô "Xóa dữ liệu ứng dụng". Cả ba lần: Thư viện, thư mục backup và `%APPDATA%\BookStore` giữ nguyên từng byte (so SHA-256); thư mục cài, Start Menu, biểu tượng ngoài Desktop, khóa registry đều mất. Ô Xóa dữ liệu chỉ xóa `%APPDATA%\com.bookstore.desktop` và `%LOCALAPPDATA%\com.bookstore.desktop`. Cài lại thì app mở lại đúng Thư viện cũ.
- Trước khi thử đã chép lưu bản BookStore 0.1.0 đang cài, `%APPDATA%\BookStore` (lúc đó chưa có), dữ liệu WebView2, hai shortcut và hai khóa registry; thử xong đã trả lại như cũ, `bookstore.exe` cùng SHA-256.

Chưa thử: cảnh báo SmartScreen. File build trên máy không có Mark of the Web nên không hiện cảnh báo, còn giả lập thì Windows sẽ gửi thông tin file lên dịch vụ SmartScreen. README viết theo các bước chuẩn của Windows.

Để lại cho ticket sau:
- Ticket 09 thêm migration 0002: Thư viện đang có sẽ được chép trước khi nâng lần đầu.
- Ticket 25: backup không cần chép `library-before-upgrade.db`; Khôi phục từ backup không tạo file này.
- Trang spec đã publish chưa cập nhật dòng mới trong cây thư mục Thư viện.

**Cần người dùng chốt:**
- Bản chép trước khi nâng: tên `library-before-upgrade.db`, nằm trong thư mục Thư viện, chỉ giữ bản của lần nâng gần nhất. Đề xuất: giữ như vậy, không tự xóa.
- Không chép được vì ổ đầy thì chỉ báo câu chung "Không nâng cấp được Thư viện.", lý do nằm trong `details`. Đề xuất: giữ câu chung, tới khi có ticket báo hết chỗ trống trên ổ.
- Ô "Xóa dữ liệu ứng dụng" của trình gỡ (có sẵn trong bộ cài của Tauri) xóa `%APPDATA%\com.bookstore.desktop` và `%LOCALAPPDATA%\com.bookstore.desktop`. Ai đặt Thư viện bên trong hai thư mục này rồi chọn ô đó thì mất Thư viện. Đề xuất: lúc tạo hoặc mở Thư viện từ chối hai thư mục này, làm ở một ticket nhỏ sau.
- Bộ cài và trình gỡ dùng tiếng Việt cho khớp với app. Đề xuất: giữ.
