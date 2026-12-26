//! Lưu File gốc ra ngoài (US-31), Xuất sách (US-32).
//! Phần chép chạy trên một "kế hoạch" đã đọc sẵn từ database, nên không giữ khóa Thư viện lúc chép file lớn.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;

use super::books::live_book;
use super::reader::live_document;
use super::{Error, Library, text};
use crate::files;
use crate::platform::{DiskSpace, WebMark};
use crate::store::{books as books_sql, reader as sql};

/// Tên folder của Sách, của Mục và tên file dài tối đa bấy nhiêu đơn vị UTF-16, chưa kể số thứ tự và đuôi.
/// Cộng lại khoảng 200, để cả đường dẫn nằm trong 260 ký tự mà nhiều app Windows còn giới hạn.
const MAX_BOOK: usize = 60;
const MAX_SECTION: usize = 50;
const MAX_DOCUMENT: usize = 80;

/// Một File gốc sẽ được chép ra.
struct Source {
    title: String,
    revision_id: i64,
    original: PathBuf,
    hash: String,
    size: u64,
    from_web: bool,
}

/// Lưu File gốc của một Tài liệu.
pub struct SavePlan {
    source: Source,
    library: PathBuf,
    disk: Arc<dyn DiskSpace>,
    web: Arc<dyn WebMark>,
}

/// Xuất một quyển Sách.
pub struct ExportPlan {
    /// Tên folder của Sách.
    name: String,
    /// Folder của mọi Mục, kể cả Mục trống.
    sections: Vec<String>,
    /// File gốc, và chỗ của nó tính từ folder của Sách.
    files: Vec<(Source, PathBuf)>,
    library: PathBuf,
    disk: Arc<dyn DiskSpace>,
    web: Arc<dyn WebMark>,
}

/// Kết quả Xuất sách.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Exported {
    pub folder: PathBuf,
    /// Số Tài liệu đã chép.
    pub document_count: usize,
    /// Tên các Tài liệu có File gốc bị hỏng nên không có trong folder.
    pub damaged: Vec<String>,
}

impl Library {
    /// Tên file lúc thêm vào của bản đang dùng, để điền sẵn vào hộp lưu.
    pub fn original_name(&self, document_id: i64) -> Result<String, Error> {
        Ok(live_document(self.db.conn(), document_id)?.file_name)
    }

    pub fn save_plan(&self, document_id: i64) -> Result<SavePlan, Error> {
        let row = live_document(self.db.conn(), document_id)?;
        Ok(SavePlan { source: self.source(row), library: self.path.clone(), disk: Arc::clone(&self.disk), web: Arc::clone(&self.web) })
    }

    pub fn export_plan(&self, book_id: i64) -> Result<ExportPlan, Error> {
        let c = self.db.conn();
        let book = live_book(c, book_id)?;
        let sections = books_sql::sections(c, book_id)?;
        let documents = books_sql::documents(c, book_id)?;
        let mut folders = Vec::new();
        let mut files = Vec::new();
        for (i, section) in sections.iter().enumerate() {
            let folder = numbered(i, sections.len(), &windows_name(&section.title, MAX_SECTION));
            let inside: Vec<_> = documents.iter().filter(|d| d.section_id == section.id).collect();
            for (j, d) in inside.iter().enumerate() {
                let row = sql::open_row(c, d.id, None)?.ok_or(Error::DocumentNotFound(d.id))?;
                let name = numbered(j, inside.len(), &windows_name(&d.title, MAX_DOCUMENT));
                let name = match row.file_name.rsplit_once('.') {
                    Some((_, ext)) => format!("{name}.{ext}"),
                    None => name,
                };
                files.push((self.source(row), Path::new(&folder).join(name)));
            }
            folders.push(folder);
        }
        Ok(ExportPlan {
            name: windows_name(&book.title, MAX_BOOK),
            sections: folders,
            files,
            library: self.path.clone(),
            disk: Arc::clone(&self.disk),
            web: Arc::clone(&self.web),
        })
    }

    fn source(&self, row: sql::OpenRow) -> Source {
        Source {
            title: row.title,
            revision_id: row.revision_id,
            original: files::original_path(&self.path, &row.blob_hash),
            hash: row.blob_hash,
            size: row.size_bytes,
            from_web: row.from_web,
        }
    }
}

impl SavePlan {
    /// Chép File gốc thành file `target`. `target` đang có thì bị thay, hộp lưu của Windows đã hỏi rồi;
    /// File gốc hỏng thì `target` còn nguyên.
    pub fn run(&self, target: &Path) -> Result<(), Error> {
        let dir = target.parent().ok_or_else(|| Error::DirNotWritable(target.to_owned()))?;
        check_target(dir, &self.library)?;
        check_room(&*self.disk, dir, self.source.size)?;
        self.source.copy_to(dir, target, &*self.web)
    }
}

impl ExportPlan {
    /// Tạo folder của Sách trong `parent` rồi chép từng file. `progress(đã xong, tổng số)` được gọi trước mỗi file
    /// và khi xong hết. File gốc hỏng thì bỏ qua và báo tên; lỗi khác thì xóa folder vừa tạo.
    pub fn run(&self, parent: &Path, mut progress: impl FnMut(usize, usize)) -> Result<Exported, Error> {
        check_target(parent, &self.library)?;
        check_room(&*self.disk, parent, self.files.iter().map(|(s, _)| s.size).sum())?;
        let folder = files::create_unique_dir(parent, &self.name)?;
        let copied = self.copy_all(&folder, &mut progress);
        if copied.is_err()
            && let Err(e) = files::remove_dir(&folder)
        {
            eprintln!("Chưa xóa được folder xuất dở: {e}");
        }
        let damaged = copied?;
        Ok(Exported { folder, document_count: self.files.len() - damaged.len(), damaged })
    }

    /// Trả về tên các Tài liệu có File gốc hỏng.
    fn copy_all(&self, folder: &Path, progress: &mut dyn FnMut(usize, usize)) -> Result<Vec<String>, Error> {
        for section in &self.sections {
            files::create_dir(&folder.join(section))?;
        }
        let mut damaged = Vec::new();
        for (i, (source, path)) in self.files.iter().enumerate() {
            progress(i, self.files.len());
            let target = folder.join(path);
            match source.copy_to(target.parent().expect("file nằm trong folder của Mục"), &target, &*self.web) {
                Err(Error::OriginalDamaged(_)) => damaged.push(source.title.clone()),
                other => other?,
            }
        }
        progress(self.files.len(), self.files.len());
        Ok(damaged)
    }
}

impl Source {
    /// Chép ra file tạm trong `dir`, đúng mã băm rồi mới đổi tên thành `target`.
    fn copy_to(&self, dir: &Path, target: &Path, web: &dyn WebMark) -> Result<(), Error> {
        let copied = files::copy_hashing(&self.original, dir).map_err(|e| match e {
            files::CopyError::Read { .. } => Error::OriginalDamaged(self.revision_id),
            files::CopyError::Write(e) => e.into(),
        })?;
        let done = if copied.sha256 == self.hash {
            files::rename(&copied.path, target).map_err(Error::from)
        } else {
            Err(Error::OriginalDamaged(self.revision_id))
        };
        if done.is_err() {
            let _ = files::remove(&copied.path);
        }
        done?;
        // File tải từ mạng thì bản lưu ra cũng có dấu đó, để Office vẫn mở ở Protected View.
        if self.from_web
            && let Err(e) = web.mark(target)
        {
            eprintln!("Không đặt được dấu tải từ mạng: {e}");
        }
        Ok(())
    }
}

/// Không ghi vào thư mục của Thư viện, và phải ghi được.
fn check_target(dir: &Path, library: &Path) -> Result<(), Error> {
    if !dir.is_absolute() || files::is_inside(dir, library) || !files::is_writable_dir(dir) {
        return Err(Error::DirNotWritable(dir.to_owned()));
    }
    Ok(())
}

/// Không đọc được chỗ trống thì cứ chép.
pub(super) fn check_room(disk: &dyn DiskSpace, dir: &Path, need: u64) -> Result<(), Error> {
    match disk.free_bytes(dir) {
        Ok(free) if free < need => Err(Error::NoRoom { need_bytes: need, free_bytes: free }),
        _ => Ok(()),
    }
}

/// "01 Cơ bản". Có từ 100 thứ trở lên thì mọi số đều có 3 chữ số, để xếp theo tên vẫn đúng thứ tự đọc.
fn numbered(index: usize, total: usize, name: &str) -> String {
    let width = total.to_string().len().max(2);
    format!("{:0width$} {name}", index + 1)
}

/// Tên đặt được trên Windows: ký tự cấm thành dấu gạch ngang, tối đa `max` đơn vị UTF-16.
fn windows_name(title: &str, max: usize) -> String {
    let title: String = title.chars().map(|c| if r#"\/:*?"<>|"#.contains(c) { '-' } else if c.is_control() { ' ' } else { c }).collect();
    let mut units = 0;
    let cut: String = text::clean_name(&title)
        .chars()
        .take_while(|c| {
            units += c.len_utf16();
            units <= max
        })
        .collect();
    // Windows tự bỏ dấu chấm và dấu cách ở cuối tên.
    let name = cut.trim_end_matches(['.', ' ']);
    let stem = name.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.ends_with(|c: char| c.is_ascii_digit()));
    if name.is_empty() || reserved { format!("-{name}") } else { name.to_owned() }
}

#[cfg(test)]
mod tests;
