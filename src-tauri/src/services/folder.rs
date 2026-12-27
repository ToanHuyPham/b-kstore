//! Xem một thư mục của người dùng có những file nào thêm được, để thêm cả thư mục một lần (US-47).
//! Chỉ đọc tên file, không mở và không chép gì. Thêm từng file vẫn qua `import`.

use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::books::MAX_TITLE;
use super::import::ACCEPTED_EXTENSIONS;
use super::{Error, text};

/// Nhiều hơn thì người dùng gần như chắc chắn chọn nhầm, ví dụ cả ổ đĩa.
pub const MAX_FILES: usize = 2000;
/// Đi qua bấy nhiêu file và thư mục là dừng, để chọn nhầm cả ổ đĩa không phải chờ lâu.
const MAX_VISITED: usize = 50_000;

/// Thư mục đọc được thành Sách: mỗi thư mục có file là một Mục.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct FolderPlan {
    /// Tên thư mục.
    pub title: String,
    pub sections: Vec<FolderSection>,
    /// Các loại file app không đọc được, nhiều nhất đứng đầu.
    pub skipped: Vec<SkippedKind>,
    /// Số thư mục con không mở được.
    pub unreadable: usize,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct FolderSection {
    /// `A / B` với thư mục B nằm trong A. `None` là file nằm ngay trong thư mục đã chọn.
    pub title: Option<String>,
    pub paths: Vec<PathBuf>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct SkippedKind {
    /// Đuôi viết thường, không có dấu chấm. Trống là file không có đuôi.
    pub ext: String,
    pub count: usize,
}

/// `None` khi `folder` không phải thư mục. `library` là Thư viện đang mở: không lấy gì trong đó.
pub fn scan(folder: &Path, library: &Path) -> Result<Option<FolderPlan>, Error> {
    if !crate::files::is_dir(folder) {
        return Ok(None);
    }
    let library = &library.canonicalize().unwrap_or_else(|_| library.to_owned());
    if folder.canonicalize().is_ok_and(|f| f.starts_with(library)) {
        return Ok(Some(FolderPlan { title: title(&folder.to_string_lossy()), ..FolderPlan::default() }));
    }
    let mut walk = Walk { library, plan: FolderPlan::default(), skipped: BTreeMap::new(), files: 0, visited: 0 };
    let entries = std::fs::read_dir(folder).map_err(|e| Error::Io { path: folder.to_owned(), reason: e.to_string() })?;
    walk.dir(entries, &[])?;
    let mut plan = walk.plan;
    // Chọn cả ổ đĩa, ví dụ `D:\`, thì không có tên thư mục.
    let name = folder.file_name().map_or_else(|| folder.to_string_lossy(), OsStr::to_string_lossy);
    plan.title = title(&name);
    plan.skipped = walk.skipped.into_iter().map(|(ext, count)| SkippedKind { ext, count }).collect();
    plan.skipped.sort_by_key(|s| std::cmp::Reverse(s.count));
    Ok(Some(plan))
}

struct Walk<'a> {
    library: &'a Path,
    plan: FolderPlan,
    skipped: BTreeMap<String, usize>,
    files: usize,
    visited: usize,
}

impl Walk<'_> {
    /// Gom file trong một thư mục thành Mục, rồi tới các thư mục con. `names` là tên các thư mục từ thư mục đã chọn tới đây.
    fn dir(&mut self, entries: std::fs::ReadDir, names: &[String]) -> Result<(), Error> {
        let (mut files, mut dirs) = (Vec::new(), Vec::new());
        for e in entries.flatten() {
            self.visited += 1;
            if self.visited > MAX_VISITED {
                return Err(Error::FolderTooBig { max: MAX_FILES });
            }
            let name = e.file_name().to_string_lossy().into_owned();
            if is_system(&name) {
                continue;
            }
            // Link và junction thì bỏ, để không đi vòng tròn hay ra ngoài thư mục đã chọn.
            match e.file_type() {
                Ok(t) if t.is_dir() && e.path().canonicalize().is_ok_and(|p| p != self.library) => dirs.push((name, e.path())),
                Ok(t) if t.is_file() => {
                    let ext = e.path().extension().map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_default();
                    if ACCEPTED_EXTENSIONS.contains(&ext.as_str()) {
                        files.push((name, e.path()));
                    } else {
                        *self.skipped.entry(ext).or_default() += 1;
                    }
                }
                _ => {}
            }
        }
        self.files += files.len();
        if self.files > MAX_FILES {
            return Err(Error::FolderTooBig { max: MAX_FILES });
        }
        files.sort_by(|a, b| text::natural_cmp(&a.0, &b.0));
        dirs.sort_by(|a, b| text::natural_cmp(&a.0, &b.0));
        if !files.is_empty() {
            let title = (!names.is_empty()).then(|| title(&names.join(" / ")));
            self.plan.sections.push(FolderSection { title, paths: files.into_iter().map(|f| f.1).collect() });
        }
        for (name, path) in dirs {
            let Ok(entries) = std::fs::read_dir(path) else {
                self.plan.unreadable += 1;
                continue;
            };
            let mut names = names.to_vec();
            names.push(name);
            self.dir(entries, &names)?;
        }
        Ok(())
    }
}

/// File và thư mục của Windows, của Office đang mở, hay của công cụ lập trình: bỏ qua, không báo.
fn is_system(name: &str) -> bool {
    let name = name.to_lowercase();
    name.starts_with(['.', '$'])
        || name.starts_with("~$")
        || ["desktop.ini", "thumbs.db", "system volume information", "node_modules", "__macosx"].contains(&name.as_str())
}

/// Tên Sách hay Mục từ tên thư mục, cắt cho vừa.
fn title(name: &str) -> String {
    text::clean_name(name).chars().take(MAX_TITLE).collect::<String>().trim_end().to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(dir: &Path, names: &[&str]) {
        for n in names {
            let path = dir.join(n);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "x").unwrap();
        }
    }

    /// Tên Mục và tên các file trong đó.
    fn shown(plan: &FolderPlan) -> Vec<(Option<&str>, Vec<String>)> {
        let name = |p: &PathBuf| p.file_name().unwrap().to_string_lossy().into_owned();
        plan.sections.iter().map(|s| (s.title.as_deref(), s.paths.iter().map(name).collect())).collect()
    }

    #[test]
    fn moi_thu_muc_co_file_la_mot_muc_xep_theo_ten() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Học Docker");
        write(&root, &["10.md", "2.pdf", "Bài 10/a.txt", "Bài 2/b.DOCX", "Bài 2/Thêm/c.png", "Trống/ghi.log"]);
        let plan = scan(&root, Path::new("khong-co")).unwrap().unwrap();
        assert_eq!(plan.title, "Học Docker");
        let want: Vec<(Option<&str>, Vec<String>)> = vec![
            (None, vec!["2.pdf".into(), "10.md".into()]),
            (Some("Bài 2"), vec!["b.DOCX".into()]),
            (Some("Bài 2 / Thêm"), vec!["c.png".into()]),
            (Some("Bài 10"), vec!["a.txt".into()]),
        ];
        assert_eq!(shown(&plan), want);
        assert_eq!(plan.skipped, [SkippedKind { ext: "log".into(), count: 1 }]);
    }

    #[test]
    fn dem_loai_khong_doc_duoc_va_lang_le_bo_file_he_thong() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            &["a.md", "x.exe", "b/y.exe", "LICENSE", "Thumbs.db", "~$a.docx", ".git/c.md", "node_modules/d.md", "desktop.ini"],
        );
        let plan = scan(dir.path(), Path::new("khong-co")).unwrap().unwrap();
        assert_eq!(plan.sections.len(), 1);
        let skipped: Vec<_> = plan.skipped.iter().map(|s| (s.ext.as_str(), s.count)).collect();
        assert_eq!(skipped, [("exe", 2), ("", 1)]);
    }

    #[test]
    fn khong_phai_thu_muc_thi_none_va_khong_di_vao_thu_vien() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), &["a.md", "BokStorage/b.md"]);
        assert_eq!(scan(&dir.path().join("a.md"), Path::new("x")).unwrap(), None);
        assert_eq!(scan(&dir.path().join("khong-co"), Path::new("x")).unwrap(), None);
        let plan = scan(dir.path(), &dir.path().join("BokStorage")).unwrap().unwrap();
        assert_eq!(shown(&plan), [(None, vec!["a.md".to_owned()])]);
        assert!(scan(&dir.path().join("BokStorage"), &dir.path().join("BokStorage/../BokStorage")).unwrap().unwrap().sections.is_empty());
    }

    #[test]
    fn qua_nhieu_file_thi_bao_va_ten_dai_thi_cat() {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..=MAX_FILES {
            std::fs::write(dir.path().join(format!("{i}.md")), "").unwrap();
        }
        assert!(matches!(scan(dir.path(), Path::new("x")), Err(Error::FolderTooBig { max: MAX_FILES })));
        assert_eq!(title(&"ă".repeat(300)).chars().count(), MAX_TITLE);
    }
}
