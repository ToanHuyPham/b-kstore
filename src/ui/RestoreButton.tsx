/** Khôi phục từ backup làm ở ticket 25. Tới lúc đó nút này tắt. */
export function RestoreButton() {
  return (
    <button type="button" disabled title="Bản này chưa khôi phục được từ backup">
      Khôi phục từ backup
    </button>
  );
}
