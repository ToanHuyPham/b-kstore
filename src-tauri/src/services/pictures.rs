//! Ảnh dán (US-54): ảnh người dùng đặt tự do lên Trang hay lên chữ, thường ở chỗ trống. File gốc không đổi.
//!
//! Chỗ đặt ảnh ghi như một Nét bút có `picture`, xem `strokes.rs`. Ở đây chỉ lo file ảnh: cất vào `originals/`, trả ra cho giao
//! diện, và dọn khi không còn chỗ nào dùng. Bỏ một Ảnh dán thì file còn tới lần mở app sau, để Hoàn tác được.

use std::path::PathBuf;

use super::edit::image_ext;
use super::import::attached_image_mime;
use super::{Error, Library};
use crate::files;
use crate::store::{books as blobs, pictures as sql};

/// Giao diện nạp cả ảnh một lần, nên không quá `MAX_WHOLE` của `commands/bookdoc.rs`.
const MAX_BYTES: u64 = 32 * 1024 * 1024;

impl Library {
    /// Ảnh dán nặng tối đa bấy nhiêu byte.
    pub fn picture_limit(&self) -> Result<u64, Error> {
        Ok(self.edit_image_limit()?.min(MAX_BYTES))
    }

    /// Cất một ảnh để dán. Trả về mã băm, dùng cho `add_stroke` hay bản nháp.
    pub fn add_picture(&mut self, bytes: &[u8]) -> Result<String, Error> {
        image_ext(bytes, self.picture_limit()?)?;
        let size = bytes.len() as u64;
        self.check_disk(size)?;
        let hash = files::sha256_hex(bytes);
        files::store_original(&self.path, &hash, bytes)?;
        let tx = self.db.transaction()?;
        blobs::insert_blob(&tx, &hash, size)?;
        sql::insert(&tx, &hash)?;
        tx.commit()?;
        Ok(hash)
    }

    /// File của Ảnh dán và kiểu MIME của nó, để protocol `bookdoc://picture/` trả về.
    pub fn picture_file(&self, hash: &str) -> Result<Option<(PathBuf, &'static str)>, Error> {
        if !sql::exists(self.db.conn(), hash)? {
            return Ok(None);
        }
        let path = files::original_path(&self.path, hash);
        let mime = match files::read_range(&path, 0, 512) {
            // Chỉ ảnh PNG, JPG, WEBP, GIF và SVG vào được. SVG phải đọc cả file mới biết, nên phần còn lại là SVG.
            Ok(head) => attached_image_mime(&head).unwrap_or("image/svg+xml"),
            Err(_) => "application/octet-stream",
        };
        Ok(Some((path, mime)))
    }

    /// Bỏ các ảnh không còn chỗ nào dùng. File của chúng do `clean_leftovers` dọn ngay sau đó.
    pub(super) fn clean_pictures(&mut self) -> Result<(), Error> {
        let tx = self.db.transaction()?;
        for hash in sql::delete_unused(&tx)? {
            blobs::delete_blob_if_unused(&tx, &hash)?;
        }
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests;
