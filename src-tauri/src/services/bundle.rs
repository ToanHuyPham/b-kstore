//! File .zip gồm đúng một .md hay .html, kèm ảnh và CSS (US-12).
//! Đọc thẳng từng file bên trong, không bao giờ giải nén ra đĩa, nên tên file lạ như `../../x` không ghi được đi đâu.

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufReader, Read, Seek, Write};
use std::path::Path;

use zip::{ZipArchive, ZipWriter};

use super::Error;
use super::archive::{Limits, key, zip_error};
use super::import::Kind;

/// Ảnh được dùng trong .zip. File loại khác, trừ CSS, bị bỏ qua.
const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "svg"];

pub struct Bundle {
    archive: ZipArchive<BufReader<File>>,
    main: usize,
    kind: Kind,
    /// Thư mục chứa file chính trong .zip, rỗng khi nằm ở ngoài cùng. Địa chỉ ảnh tính từ đây.
    dir: String,
    /// Đường dẫn của file chính trong .zip.
    main_name: String,
    /// Ảnh và CSS, theo `key` của đường dẫn.
    files: HashMap<String, (usize, String)>,
}

impl Bundle {
    /// Mở .zip và tìm file chính. Có `limits` thì kiểm luôn giới hạn, trước khi giải nén bất cứ thứ gì.
    pub fn open(path: &Path, limits: Option<Limits>) -> Result<Bundle, Error> {
        let file = File::open(path).map_err(|e| Error::Io { path: path.to_owned(), reason: e.to_string() })?;
        let mut archive = ZipArchive::new(BufReader::new(file)).map_err(zip_error)?;
        let too_large = |l: Limits| Error::ZipTooLarge { max_files: l.max_files, max_mb: l.max_bytes >> 20 };
        let (mut count, mut bytes, mut encrypted) = (0usize, 0u64, false);
        let mut mains = Vec::new();
        let mut files = HashMap::new();
        for i in 0..archive.len() {
            let entry = archive.by_index_raw(i).map_err(zip_error)?;
            if entry.is_dir() {
                continue;
            }
            count += 1;
            bytes = bytes.saturating_add(entry.size());
            if let Some(l) = limits
                && (count > l.max_files || bytes > l.max_bytes)
            {
                return Err(too_large(l));
            }
            let Some(name) = clean_path(&entry.name().map_err(zip_error)?) else { continue };
            let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
            let kind = match ext.as_str() {
                "md" => Some(Kind::Md),
                "html" | "htm" => Some(Kind::Html),
                e if e == "css" || IMAGE_EXTENSIONS.contains(&e) => None,
                _ => continue,
            };
            encrypted |= entry.encrypted();
            match kind {
                Some(kind) => mains.push((i, kind, name)),
                None => drop(files.entry(key(&name)).or_insert((i, name))),
            }
        }
        let [(main, kind, name)] = mains.as_slice() else {
            return Err(Error::ZipContentInvalid);
        };
        if encrypted {
            return Err(Error::FilePassword);
        }
        let dir = name.rsplit_once('/').map(|(d, _)| d.to_owned()).unwrap_or_default();
        let (main, kind, main_name) = (*main, *kind, name.clone());
        let mut bundle = Bundle { archive, main, kind, dir, main_name, files };
        if let Some(l) = limits {
            // Cỡ ghi trong .zip có thể là số giả: giải nén thử, đếm cỡ thật. Việc này cũng kiểm luôn mã CRC.
            let mut left = l.max_bytes;
            let used: Vec<usize> = bundle.files.values().map(|(i, _)| *i).chain([main]).collect();
            for i in used {
                let entry = bundle.archive.by_index(i).map_err(zip_error)?;
                let n = std::io::copy(&mut entry.take(left + 1), &mut std::io::sink()).map_err(|_| Error::FileCorrupt)?;
                left = left.checked_sub(n).ok_or_else(|| too_large(l))?;
            }
        }
        Ok(bundle)
    }

    pub fn kind(&self) -> Kind {
        self.kind
    }

    pub fn dir(&self) -> &str {
        &self.dir
    }

    pub fn main_name(&self) -> &str {
        &self.main_name
    }

    /// Chép mọi file trừ file chính sang .zip khác, không giải nén. `keep` nhận đường dẫn, trả `false` là bỏ file đó.
    pub fn copy_files<W: Write + Seek>(&mut self, out: &mut ZipWriter<W>, keep: impl Fn(&str) -> bool) -> Result<(), Error> {
        let mut seen = HashSet::from([key(&self.main_name)]);
        for i in 0..self.archive.len() {
            let entry = self.archive.by_index_raw(i).map_err(zip_error)?;
            let Some(name) = clean_path(&entry.name().map_err(zip_error)?).filter(|_| !entry.is_dir()) else { continue };
            if keep(&name) && seen.insert(key(&name)) {
                out.raw_copy_file_rename(entry, name).map_err(zip_error)?;
            }
        }
        Ok(())
    }

    /// Đường dẫn thật của ảnh và CSS, theo `key`.
    pub fn names(&self) -> HashMap<String, String> {
        self.files.iter().map(|(k, (_, name))| (k.clone(), name.clone())).collect()
    }

    /// Nội dung file .md hay .html.
    pub fn main(&mut self) -> Result<Vec<u8>, Error> {
        self.read_at(self.main)
    }

    /// Nội dung một ảnh hay CSS. `None` khi không có file này.
    pub fn read(&mut self, path: &str) -> Result<Option<Vec<u8>>, Error> {
        let Some((i, _)) = self.files.get(&key(path)) else { return Ok(None) };
        self.read_at(*i).map(Some)
    }

    fn read_at(&mut self, i: usize) -> Result<Vec<u8>, Error> {
        let mut out = Vec::new();
        self.archive.by_index(i).map_err(zip_error)?.read_to_end(&mut out).map_err(|_| Error::FileCorrupt)?;
        Ok(out)
    }
}

/// Đường dẫn gọn, ngăn bằng `/`, không có `.` hay `..`. `None` với file hệ thống như `__MACOSX/._a.md`, `.DS_Store`.
fn clean_path(raw: &str) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    for part in raw.split(['/', '\\']) {
        match part {
            "" | "." => {}
            ".." => drop(parts.pop()),
            p if p.starts_with('.') || p == "__MACOSX" => return None,
            p => parts.push(p),
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}
