-- Mô-đun revisions (ticket 18): vì sao một bản thành Bản cũ, để ghi trong danh sách Bản cũ.
-- NULL với Sách, Mục, Tài liệu trong Thùng rác.

ALTER TABLE trash_items ADD COLUMN reason TEXT CHECK (reason IN ('edited', 'office', 'replaced', 'restored'));

-- Trước bản này chỉ có sửa trong app tạo ra Bản cũ.
UPDATE trash_items SET reason = 'edited' WHERE kind = 'revision';
