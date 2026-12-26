//! Đọc file bên trong một gói zip: .docx, .xlsx, .epub, .zip. Không bao giờ giải nén ra đĩa,
//! nên tên file lạ như `../../x` không ghi được đi đâu.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;

use unicode_normalization::UnicodeNormalization;
use zip::ZipArchive;
use zip::result::ZipError;

use super::Error;

/// Giới hạn lúc thêm file, chặn gói nhỏ mà bung ra rất lớn.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    pub max_files: usize,
    /// Tổng cỡ sau khi giải nén.
    pub max_bytes: u64,
}

struct Entry {
    index: usize,
    name: String,
    crc: u32,
    size: u64,
}

pub struct Archive {
    zip: ZipArchive<BufReader<File>>,
    /// Theo `key` của đường dẫn.
    files: HashMap<String, Entry>,
}

impl Archive {
    /// Mở gói. Có `limits` thì giải nén thử để đếm cỡ thật, vì cỡ ghi trong gói có thể là số giả;
    /// việc này cũng kiểm luôn mã CRC của từng file.
    pub fn open(path: &Path, limits: Option<Limits>) -> Result<Archive, Error> {
        let file = File::open(path).map_err(|e| Error::Io { path: path.to_owned(), reason: e.to_string() })?;
        let mut zip = ZipArchive::new(BufReader::new(file)).map_err(zip_error)?;
        if limits.is_some_and(|l| zip.len() > l.max_files) {
            return Err(Error::FileCorrupt);
        }
        let mut files = HashMap::new();
        for index in 0..zip.len() {
            let entry = zip.by_index_raw(index).map_err(zip_error)?;
            if entry.is_dir() {
                continue;
            }
            if limits.is_some() && entry.encrypted() {
                return Err(Error::FilePassword);
            }
            let name = entry.name().map_err(zip_error)?.replace('\\', "/");
            let name = name.trim_start_matches('/').to_owned();
            files.entry(key(&name)).or_insert(Entry { index, name, crc: entry.crc32(), size: entry.size() });
        }
        if let Some(l) = limits {
            let mut left = l.max_bytes;
            for index in 0..zip.len() {
                let entry = zip.by_index(index).map_err(zip_error)?;
                let n = std::io::copy(&mut entry.take(left + 1), &mut std::io::sink()).map_err(|_| Error::FileCorrupt)?;
                left = left.checked_sub(n).ok_or(Error::FileCorrupt)?;
            }
        }
        Ok(Archive { zip, files })
    }

    /// Nội dung một file. `None` khi trong gói không có file này.
    pub fn read(&mut self, path: &str) -> Result<Option<Vec<u8>>, Error> {
        let Some(entry) = self.files.get(&key(path)) else { return Ok(None) };
        let mut out = Vec::new();
        self.zip.by_index(entry.index).map_err(zip_error)?.read_to_end(&mut out).map_err(|_| Error::FileCorrupt)?;
        Ok(Some(out))
    }

    pub fn contains(&self, path: &str) -> bool {
        self.files.contains_key(&key(path))
    }

    /// Đường dẫn thật của mọi file, theo `key`.
    pub fn names(&self) -> HashMap<String, String> {
        self.files.iter().map(|(k, e)| (k.clone(), e.name.clone())).collect()
    }

    /// Đường dẫn của từng file theo mã CRC-32 và cỡ.
    pub fn names_by_content(&self) -> HashMap<(u32, u64), String> {
        self.files.values().map(|e| ((e.crc, e.size), e.name.clone())).collect()
    }
}

/// Khóa so đường dẫn: không phân biệt hoa thường như Windows, và cùng một dạng dấu, vì macOS tách dấu ra khỏi chữ.
pub fn key(path: &str) -> String {
    path.nfc().flat_map(char::to_lowercase).collect()
}

pub fn zip_error(e: ZipError) -> Error {
    match e {
        ZipError::InvalidPassword => Error::FilePassword,
        _ => Error::FileCorrupt,
    }
}
