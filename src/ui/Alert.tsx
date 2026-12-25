/** Câu báo lỗi của Rust, hiện nguyên văn. */
export function Alert({ message }: { message: string }) {
  return (
    <p className="alert" role="alert">
      {message}
    </p>
  );
}
