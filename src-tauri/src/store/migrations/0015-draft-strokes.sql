-- Mô-đun edit (ticket 38): vẽ thẳng lên bài đang viết.
-- JSON của mọi Nét bút trên chữ, như lúc đang viết. NULL là chưa vẽ, chưa tẩy gì so với Tài liệu.
-- Bấm Xong thì thay cho các nét của Tài liệu, Bỏ thay đổi thì mất theo dòng này.

ALTER TABLE edit_sessions ADD COLUMN strokes TEXT;
