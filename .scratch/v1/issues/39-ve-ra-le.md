# 39. Vẽ ra ngoài lề

Status: DONE (2026-12-28)
Blocked by: 33, 38

Story: US-49, US-53. Người dùng yêu cầu 28/12/2026: vẽ hình ở khoảng trống bên cạnh bài, hoặc ở đâu cũng vẽ được. Chỉ cần mở app lên là thấy, không cần lưu ra file.

## Việc

- `src/ui/read/textInk.ts`: lớp nét phủ cả hai bên lề, dùng chung cho đọc và viết. `src/ui/padInk.ts`: nét ở lề khi viết.
- `src/ui/read/pdfPages.ts`: vẽ, tẩy ở lề và khe giữa hai Trang.
- `services/strokes.rs`: điểm của nét trên Trang được nằm ngoài Trang. Không đổi bảng, không có migration.

## Comments

**2026-12-28, tự chốt theo đề xuất:**

- Bỏ rule ở ticket 29 "nét kéo ra ngoài Trang thì dừng ở mép Trang".
- Nét ở lề bám vào đầu đoạn văn ngang với nó, thay vì chữ gần nhất: chữ gần nhất ở cuối dòng, đổi bề rộng là nó nhảy chỗ.
- Nét ở chỗ trống nằm cách nét khác không quá 2,5 cỡ chữ thì bám chung chỗ với nét đó, để một hình nhiều nét không rời ra.
- Cửa sổ hẹp làm nét ở lề bị khuất thì có thanh kéo ngang, chữ vẫn ở giữa. PDF thì thu nhỏ để thấy lại.
- Chưa có bút cho ảnh, bảng tính, Sơ đồ, âm thanh và video, như trước.

Kiểm bằng `scripts/thu-ve-ra-le.mjs`, các script giao diện còn lại và test Rust. Chưa thử bút cảm ứng.
