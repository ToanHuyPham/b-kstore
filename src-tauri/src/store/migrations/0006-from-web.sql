-- Sửa bằng Office (ticket 19): file lúc thêm vào có dấu "tải từ mạng" của hệ điều hành. Bản làm việc đưa cho
-- Office mang lại dấu này, để Office mở nó ở Protected View và chặn macro như với file tải về.

ALTER TABLE revisions ADD COLUMN from_web INTEGER NOT NULL DEFAULT 0;
