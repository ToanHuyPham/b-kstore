-- Cài đặt của Thư viện. value là JSON. Chỉ nhận các key trong bảng giá trị mặc định của spec.
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
