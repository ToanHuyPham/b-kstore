/** Màn hình chính khi chưa có Sách. Lưới Sách và nút Tạo Sách làm ở ticket 09, chọn thư mục backup ở ticket 25. */
export function Home() {
  return (
    <>
      <h1>Tất cả Sách</h1>
      <p className="notice" role="note">
        Bạn chưa chọn thư mục backup. Nên chọn ổ khác hoặc USB, để hỏng máy vẫn còn Sách.
      </p>
      <p className="muted">Chưa có Sách nào.</p>
      <button type="button" className="primary" disabled title="Bản này chưa tạo được Sách">
        Tạo Sách
      </button>
    </>
  );
}
