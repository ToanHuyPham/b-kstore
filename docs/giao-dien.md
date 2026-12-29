# Giao diện đã chọn

Chọn ngày 25/12/2026: **Ba cột** (hướng B), kiểu app ghi chú, nền trong trong bằng Mica, đọc bằng cách cuộn dọc. Lần chọn trước cùng ngày là Kệ sách lật ngang (hướng D). Người dùng đổi sang B vì muốn giao diện đơn giản. Bản nháp bấm thử được nằm ở branch `prototype/giao-dien`, file `prototype/giao-dien.html`, hướng B.

## Bố cục

Cửa sổ chia ba cột:

| Cột | Nội dung |
| --- | --- |
| Trái | Ô Tìm, thẻ Đọc tiếp, danh sách Sách. Bấm vào một Sách thì mở ra các Mục và Tài liệu bên trong. Dưới cùng là Tạo Sách, Thùng rác, Cài đặt và giờ backup gần nhất |
| Giữa | Nội dung của màn hình đang mở |
| Phải | Thông tin và thao tác của Tài liệu đang mở. Chỉ có ở màn hình Đọc |

Cột trái ẩn, hiện được ở mọi màn hình bằng nút hình khung hai ngăn cạnh logo, hoặc Ctrl + \. Ẩn rồi thì nút đó nằm ở đầu thanh trên cùng, cột giữa chiếm luôn chỗ trống và không còn góc bo. App nhớ cho lần mở sau. Đổi ngay, không có hiệu ứng trượt, vì mỗi khung hình trượt là một lần PDF và chữ phải xếp lại.

## Màn hình

| Màn hình | Cột giữa |
| --- | --- |
| Màn hình chính | Thẻ lớn có bìa nhỏ và nút Đọc tiếp, các Tài liệu đọc dở khác, lưới Sách có bìa, Nhãn và số đã đọc. Sách đọc dở có thêm vạch tiến độ dưới bìa. Chưa Sách nào dùng Nhãn thì không hiện hàng lọc. Thêm cả thư mục và Sửa Nhãn nằm trong nút ⋯. Cột trái đang hiện thì bỏ thanh trên cùng, vì thanh đó không có gì ngoài tên màn hình |
| Mở Sách | Bìa, tên, mô tả, nút Đọc tiếp. Mỗi Mục là một khung, liệt kê Tài liệu kèm loại file và Trạng thái đọc. Cuối mỗi Mục có nút Viết mới và Sơ đồ mới. Mục trống là một dòng kéo thả gọn, danh sách đầy đủ các loại file hiện khi rê chuột |
| Đọc | Một cột chữ ở giữa, cuộn dọc. Cuối Tài liệu có hai nút Trước và Tiếp kèm tên Tài liệu. Cột phải từ trên xuống: nút Sửa, Viết mới; nút ⋯ chứa việc ít dùng (Bản cũ, Thay file, Lưu file gốc, Xóa); Trạng thái đọc; mục lục trong bài; Bookmark; Đoạn tô; Thông tin gập sẵn. Đọc theo chữ thì mục lục sáng ở phần đang đọc và tự cuộn theo |
| Tô chữ | Bôi đen chữ thì có hộp nhỏ ngay trên đoạn đó: bốn chấm màu (vàng, xanh lá, xanh dương, hồng) và nút Ghi chú. Bấm vào Đoạn tô thì hộp đó có thêm ô ghi chú và nút Bỏ tô. Đoạn có ghi chú thì gạch chân. Nền tối dùng bốn màu sẫm hơn, trừ PDF và HTML |
| Bút | Nút Bút trên thanh trên cùng, có khi đọc theo Trang và khi đọc theo chữ. Đang viết thì nút nằm trên thanh công cụ. Bật lên thì có thanh nổi ở đầu vùng đọc: bốn bút tròn (đỏ, xanh dương, xanh lá, đen), bút dạ vàng hình vuông, Tẩy, Hoàn tác, Xong. Nội dung không xê dịch khi bật tắt. Khi đọc theo chữ ở nền tối thì các màu bút sáng lên, bút đen thành trắng ngà; HTML và Trang luôn nền trắng nên giữ màu |
| Ảnh dán | Nút Dán ảnh ở cuối thanh bút. Ctrl + V và kéo thả thì không cần bật Bút. Ảnh vừa dán không quá 260 px, nằm dưới các nét. Bấm vào thì có viền màu nhấn, bốn núm tròn ở góc để đổi cỡ, nút xóa tròn ở trên. Đang kéo thì ảnh mờ đi một chút. Nền tối không đổi màu ảnh |
| Chữ trong ảnh | Ở cột phải, trên Thông tin, chỉ khi PDF có Trang là ảnh. Một câu nói còn bao nhiêu Trang, nút Đọc chữ trong ảnh; đang chạy thì có thanh tiến độ và nút Dừng |
| Đoạn tô của Sách | Mỗi Tài liệu một nhóm, theo thứ tự Mục lục. Mỗi đoạn có vạch màu ở mép trái, ghi chú chữ mờ ở dưới. Trên đầu có lọc theo màu và nút Chép tất cả |
| Tìm | Hộp nằm gần đầu cửa sổ, đè lên màn hình đang mở. Mở bằng ô Tìm ở cột trái hoặc Ctrl + K. Chưa gõ gì thì liệt kê tới 6 Sách đọc gần đây, Enter là mở. Từ khóa tô nền vàng, trong hộp và trong Tài liệu mở ra |
| Phím tắt | Hộp thoại rộng, mở bằng Ctrl + / hoặc nút ở góc trái dưới của Cài đặt. Chia theo màn hình, mỗi dòng có phím in đậm bên trái, việc bên phải. Nội dung lấy từ `src/ui/keys.ts`. Nút nào có phím tắt thì ghi trong chữ hiện khi rê chuột |
| Sắp xếp Mục lục | Kéo bằng tay cầm chấm ở đầu dòng: dòng đang kéo mờ đi, tên đi theo chuột, vạch màu nhấn chỉ chỗ sẽ thả. Có dòng được chọn thì thanh "Đã chọn N Tài liệu" dính ở cuối màn hình. Kéo thả trong app dùng `src/ui/useDrag.ts`, không dùng kéo thả của HTML5, vì Tauri giữ bộ nhận kéo thả của WebView2 để nhận file |
| Thùng rác | Mở ở cột trái. Mỗi lượt xóa một khung: tên đậm, dòng nhỏ có chỗ cũ, lúc xóa, còn mấy ngày; nút Khôi phục rồi Xóa hẳn. Câu báo vừa xóa, vừa khôi phục nằm ở giữa phía dưới, kèm nút Hoàn tác hoặc Mở; tự ẩn sau 10 giây, rê chuột vào thì ở lại. Câu báo vừa xóa có vạch màu nhấn 2 px ở mép dưới, cạn dần tới lúc ẩn |
| Viết | Một tờ giấy ở giữa, thanh công cụ dính trên đầu tờ giấy. Trên cùng có dòng "Đã lưu lúc …", nút Bỏ thay đổi và nút Xong. Con trỏ ở trong bảng thì hàng nút thêm, xóa dòng và cột treo dưới thanh công cụ, đè lên bài nên bài đứng yên. Cầm Bút thì thanh bút thay chỗ các nút định dạng, cao bằng nhau. Cuối thanh có nút A− và A+ đổi cỡ chữ cả bài; cả thanh nằm vừa một hàng ở bề rộng đầy đủ. Chữ, danh sách, ô việc và khối code đặt giống hệt lúc đọc. Không có cột phải |
| Vẽ tiếp | Hộp thoại mở khi bấm đúp vào một Hình vẽ tay trong bài đang viết. Vẽ mới thì dùng Bút ngay trên bài. Trên là các bút, Tẩy, Hoàn tác giống Bút khi đọc, dưới là khung giấy trắng tỉ lệ 10:6. Cửa sổ thấp thì khung nhỏ lại, không phải cuộn |
| Sơ đồ | Tên ở trên, dưới là khung vẽ. Thanh công cụ có Chọn, Kéo trang, Nối dây, Lùi lại, Làm lại, cỡ xem. Cột trái là các khối để thêm, cửa sổ hẹp hơn 1080 px thì chỉ còn hình. Chọn khối hay dây thì có ô sửa nổi ở góc phải. Giấy luôn trắng. Trong Bài viết thì khung này nằm trong hộp thoại rộng gần hết cửa sổ |

Mọi loại file đều cuộn dọc: PDF và slide nối Trang theo chiều dọc. Bảng tính hiện dạng bảng, cuộn được cả hai chiều.

## Chuyển màn hình và hiệu ứng

- Chuyển màn hình thì màn hình cũ ở lại tới khi màn hình mới có dữ liệu, không chớp trống.
- Về màn hình chính, hay đọc xong về Sách, thì đứng đúng chỗ đã cuộn. Mở Sách khác thì từ đầu.
- Hiệu ứng chỉ có lúc hiện ra, chỉ đổi độ mờ và nhích vài px, dưới 0,2 giây. Không có hiệu ứng lúc đóng. Windows tắt hiệu ứng thì app cũng tắt.
- Riêng danh sách (lưới Sách, Mục lục, Sắp xếp Mục lục, Thùng rác) thì cho thấy cái gì vừa đổi: dòng mất đi mờ dần trong 0,16 giây, dòng khác trượt tới chỗ mới trong 0,18 giây, dòng vừa hiện có vệt màu nhấn nhạt dần trong 1,4 giây. Vẫn chỉ dời chỗ và đổi độ mờ, không đổi chiều cao. Lọc theo Nhãn hay đổi cách xếp thì đổi ngay. Dùng component `Glide`, đừng viết riêng.
- Thanh cuộn mảnh, không có nút mũi tên.
- Chữ một hàng có `overflow: hidden` thì `line-height` từ 1.4 trở lên, thấp hơn sẽ cắt dấu nặng và đuôi chữ g, p.

## Cửa sổ trong trong

- Cửa sổ dùng hiệu ứng **Mica** của Windows 11, bật qua window effect của Tauri. Mica do Windows vẽ nên gần như không tốn máy.
- Cột trái nằm thẳng trên Mica. Cột giữa và cột phải là một lớp màu hơi trong, góc trên bên trái bo tròn 12 px.
- Không làm mờ bằng CSS (`backdrop-filter`), vì cách đó tốn GPU. Không dùng Acrylic, vì Acrylic giật khi kéo hoặc đổi kích thước cửa sổ.
- Windows tắt Transparency effects thì app dùng nền đặc.

## Màu

| Vai trò | Sáng | Tối |
| --- | --- | --- |
| Nền đặc (khi không có Mica) | `#F3F1EC` | `#1C1916` |
| Lớp cột giữa và phải | `#FCFBF9` độ đục 60% | `#1C1A18` độ đục 58% |
| Giấy (Tài liệu, khung soạn) | `#FFFFFF` | `#221F1B` |
| Chữ | `#1F1B16` | `#EDE6DC` |
| Chữ phụ | `#6F675D` | `#A39889` |
| Nhấn (nút chính, Tài liệu đang đọc) | `#9A3412` | `#F0A274` |
| Chữ trên nền nhấn | `#FFFFFF` | `#1C1916` |
| Nền cảnh báo (dải vàng: OneDrive, backup) | `#FFF4D6` | `#3A3112` |
| Nút Xóa | `#C0392B` | `#EF6B5B` |

Đường kẻ, nền khi rê chuột và nhãn loại file dùng màu chữ ở độ đục thấp, nên hợp với cả Mica lẫn nền đặc.

Bìa tự vẽ là một màu kèm tên Sách, app chọn màu ít Sách dùng nhất trong 8 màu: `#1F4E79`, `#B5372E`, `#1F5C4A`, `#E79AA0`, `#F3F1EA`, `#1C1B1A`, `#8CC0D6`, `#22303C`. Chữ trên bìa sáng hay tối tùy độ sáng của màu. Màu giữ nguyên khi đổi tên Sách.

## Chữ

- **Literata:** tên Sách, tên Tài liệu, tiêu đề, nội dung khi đọc và khi viết.
- **Be Vietnam Pro:** nút, nhãn, mọi chữ của giao diện.

Hai font đóng gói kèm app, vì app không dùng mạng. Khung đọc chờ Literata nạp xong rồi mới dàn trang, để chữ không nhảy và nét bút không lệch.

## Quy tắc

- Giữ đơn giản: không bóng đổ, không vệt màu trang trí, nhãn loại file màu xám.
- Mỗi màn hình chỉ có một nút màu nhấn.
- Trạng thái đọc luôn có hình kèm theo, không chỉ dựa vào màu: vòng rỗng, nửa vòng, dấu tích.
- Bản tối không đổi màu PDF, slide, ảnh và HTML.
- Cửa sổ hẹp hơn 1180 px thì ẩn cột phải; các nút Sửa, Viết mới và nút ⋯ lên thanh trên cùng; Word, Excel có hai chế độ xem thì bỏ Viết mới khỏi thanh trên, nút đó vẫn có ở màn hình Sách. Bookmark thành một nút trên thanh trên, danh sách mở trong hộp, có cả Đoạn tô. Hẹp hơn 820 px thì ẩn luôn cột trái, kể cả nút ẩn, hiện của nó.
