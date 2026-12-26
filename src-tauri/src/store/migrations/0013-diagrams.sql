-- Sơ đồ (ticket 32): ảnh .svg do app vẽ, bên trong có dữ liệu để sửa tiếp. Cột `kind` vẫn là 'image', vì đổi CHECK của
-- nó phải dựng lại cả bảng revisions. Mọi câu SELECT đọc hai cột này thành một loại 'diagram'.

ALTER TABLE revisions ADD COLUMN is_diagram INTEGER NOT NULL DEFAULT 0;
