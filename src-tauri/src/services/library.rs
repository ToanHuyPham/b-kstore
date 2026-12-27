use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};

use super::Error;
use super::import::Imports;
use crate::files::{self, FileError};
use crate::platform::{CloudFolders, DiskSpace, LibraryLock, LibraryLockGuard, RegionFormat, WebMark};
use crate::store::bookmarks::BookmarkRow;
use crate::store::highlights::HighlightRow;
use crate::store::{self, Db, StoreError};

/// Màn hình app mở ra lúc khởi động, hoặc sau khi tạo, mở Thư viện.
#[derive(Debug)]
pub enum AppState {
    /// Chưa có Thư viện nào: màn hình Bắt đầu (US-01). `suggested_path` điền sẵn vào ô đường dẫn.
    Start { suggested_path: Option<PathBuf> },
    /// Thư viện đang mở: màn hình chính.
    Home { library_path: PathBuf },
    /// Thư viện đã dùng lần trước không mở được (US-02). `suggested_path` dùng khi người dùng chọn tạo mới.
    LibraryError { library_path: PathBuf, error: Error, suggested_path: Option<PathBuf> },
}

/// Kết quả kiểm một thư mục định đặt Thư viện mới.
#[derive(Debug)]
pub struct PathCheck {
    /// Nằm trong OneDrive: nên chọn chỗ khác, nhưng vẫn tạo được.
    pub onedrive: bool,
    /// Lý do không tạo được ở đây, nếu có.
    pub error: Option<Error>,
}

/// Những thứ ở ngoài Thư viện mà việc mở Thư viện cần tới.
pub struct Surroundings {
    /// Thư mục chứa config.json.
    pub config_dir: PathBuf,
    pub home_dir: Option<PathBuf>,
    pub lock: Box<dyn LibraryLock>,
    pub cloud: Box<dyn CloudFolders>,
    pub disk: Arc<dyn DiskSpace>,
    pub region: Arc<dyn RegionFormat>,
    pub web: Arc<dyn WebMark>,
}

/// Một lần chạy app: mỗi lúc chỉ có tối đa một Thư viện đang mở.
pub struct LibrarySession {
    around: Surroundings,
    library: Option<Library>,
}

/// Thư viện đang mở. Thứ tự trường là thứ tự đóng: đóng database xong mới nhả khóa.
/// Việc với Sách, Mục, Nhãn nằm ở `books`, cài đặt ở `settings`.
pub struct Library {
    pub(super) path: PathBuf,
    pub(super) db: Db,
    /// `request_id` của các lần Tạo Sách đã xong, để bấm Tạo hai lần vẫn chỉ có một Sách.
    pub(super) created_books: HashMap<String, i64>,
    /// Bookmark xóa gần nhất, để Hoàn tác.
    pub(super) deleted_bookmark: Option<BookmarkRow>,
    /// Đoạn tô vừa bỏ, để Hoàn tác.
    pub(super) deleted_highlight: Option<HighlightRow>,
    /// File đang thêm dở.
    pub(super) imports: Imports,
    pub(super) disk: Arc<dyn DiskSpace>,
    pub(super) region: Arc<dyn RegionFormat>,
    pub(super) web: Arc<dyn WebMark>,
    _lock: LibraryLockGuard,
}

impl Library {
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Mở xong thì dọn phần dở của lần tắt app giữa chừng (US-13), rồi xóa hẳn thứ đã quá hạn trong Thùng rác (US-30).
    fn new(
        path: &Path,
        db: Db,
        lock: LibraryLockGuard,
        disk: Arc<dyn DiskSpace>,
        region: Arc<dyn RegionFormat>,
        web: Arc<dyn WebMark>,
    ) -> Self {
        let mut library = Library {
            path: path.to_owned(),
            db,
            created_books: HashMap::new(),
            deleted_bookmark: None,
            deleted_highlight: None,
            imports: Imports::default(),
            disk,
            region,
            web,
            _lock: lock,
        };
        if let Err(e) = library.clean_drafts() {
            eprintln!("Chưa dọn được drafts/: {e}");
        }
        if let Err(e) = library.purge_expired() {
            eprintln!("Chưa xóa hẳn được thứ đã quá hạn trong Thùng rác: {e}");
        }
        library.clean_leftovers();
        if let Err(e) = library.close_interrupted_backup() {
            eprintln!("Chưa ghi được lần backup bị tắt giữa chừng: {e}");
        }
        library
    }

    /// Thư viện mới tạo trong `path`, không khóa, ổ đĩa còn nhiều chỗ. Chỉ cho test của `services/`.
    #[cfg(test)]
    pub(super) fn create_for_test(path: &Path) -> Self {
        Library::for_test(path, Db::create(path).unwrap(), Arc::new(test_disk::Plenty))
    }

    /// Mở lại Thư viện ở `path`, như lần mở app sau. Chỉ cho test của `services/`.
    #[cfg(test)]
    pub(super) fn reopen_for_test(path: &Path) -> Self {
        Library::for_test(path, Db::open(path).unwrap(), Arc::new(test_disk::Plenty))
    }

    /// Như `reopen_for_test`, với ổ đĩa giả `disk`.
    #[cfg(test)]
    pub(super) fn reopen_with_disk_for_test(path: &Path, disk: Arc<dyn DiskSpace>) -> Self {
        Library::for_test(path, Db::open(path).unwrap(), disk)
    }

    #[cfg(test)]
    fn for_test(path: &Path, db: Db, disk: Arc<dyn DiskSpace>) -> Self {
        Library::new(path, db, Box::new(()), disk, Arc::new(test_disk::Viet), Arc::new(test_disk::Web))
    }
}

/// Ổ đĩa và cách viết số giả cho test.
#[cfg(test)]
pub(super) mod test_disk {
    use std::path::Path;

    /// Số và ngày kiểu Việt Nam, dù máy chạy test đặt kiểu nào.
    pub struct Viet;
    impl crate::platform::RegionFormat for Viet {
        fn region(&self) -> crate::platform::Region {
            crate::platform::Region::vietnamese()
        }
    }

    /// Dấu "tải từ mạng" giả: file có dấu khi cạnh nó có file cùng tên thêm `.web`.
    pub struct Web;
    impl Web {
        pub fn beside(path: &Path) -> std::path::PathBuf {
            path.with_added_extension("web")
        }
    }
    impl crate::platform::WebMark for Web {
        fn is_marked(&self, path: &Path) -> bool {
            Web::beside(path).is_file()
        }
        fn mark(&self, path: &Path) -> std::io::Result<()> {
            std::fs::write(Web::beside(path), "")
        }
    }

    /// Còn rất nhiều chỗ.
    pub struct Plenty;
    impl crate::platform::DiskSpace for Plenty {
        fn free_bytes(&self, _: &Path) -> std::io::Result<u64> {
            Ok(u64::MAX / 2)
        }

        fn same_drive(&self, _: &Path, _: &Path) -> bool {
            true
        }
    }

    /// Còn đúng `0` byte.
    pub struct Free(pub u64);
    impl crate::platform::DiskSpace for Free {
        fn free_bytes(&self, _: &Path) -> std::io::Result<u64> {
            Ok(self.0)
        }

        fn same_drive(&self, _: &Path, _: &Path) -> bool {
            true
        }
    }
}

impl LibrarySession {
    pub fn new(around: Surroundings) -> Self {
        LibrarySession { around, library: None }
    }

    /// Màn hình cần hiện. Chưa mở Thư viện nào thì thử mở Thư viện đã dùng gần nhất.
    pub fn state(&mut self) -> Result<AppState, Error> {
        if let Some(library) = &self.library {
            return Ok(AppState::Home { library_path: library.path.clone() });
        }
        let Some(library_path) = self.last_library_path()? else {
            return Ok(AppState::Start { suggested_path: self.suggested_path() });
        };
        match self.open_library(&library_path) {
            Ok(library) => {
                self.library = Some(library);
                Ok(AppState::Home { library_path })
            }
            Err(error) => {
                Ok(AppState::LibraryError { library_path, error, suggested_path: self.suggested_path() })
            }
        }
    }

    fn suggested_path(&self) -> Option<PathBuf> {
        self.around.home_dir.as_ref().map(|home| home.join("BokStorage"))
    }

    /// Kiểm thư mục định đặt Thư viện mới. Không tạo gì.
    pub fn check_path(&self, path: &Path) -> PathCheck {
        let onedrive = self.around.cloud.onedrive_roots().iter().any(|root| files::is_inside(path, root));
        PathCheck { onedrive, error: check_new_library_dir(path).err() }
    }

    /// Tạo Thư viện mới trong một thư mục trống, mở luôn và nhớ cho lần sau.
    pub fn create(&mut self, path: &Path) -> Result<AppState, Error> {
        self.library = None;
        check_new_library_dir(path)?;
        files::create_dir(path).map_err(|_| Error::DirNotWritable(path.to_owned()))?;
        let lock = self.lock(path)?;
        let (disk, region, web) =
            (Arc::clone(&self.around.disk), Arc::clone(&self.around.region), Arc::clone(&self.around.web));
        let created = Db::create(path)
            .map_err(|e| store_error(path, e))
            .and_then(|db| self.enter(Library::new(path, db, lock, disk, region, web)));
        if created.is_err() {
            // Thư mục trống và đã khóa được, nên library.db trong đó là của lần tạo hỏng này.
            // Để lại thì bấm Tạo lần nữa sẽ bị báo thư mục đang có file khác.
            store::remove(path);
        }
        created
    }

    /// Mở Thư viện có sẵn và nhớ cho lần sau. Không mở được thì vẫn nhớ Thư viện cũ.
    pub fn open(&mut self, path: &Path) -> Result<AppState, Error> {
        self.library = None;
        let library = self.open_library(path)?;
        self.enter(library)
    }

    /// Mở Thư viện vừa khôi phục từ backup. Không mở được thì quay về Thư viện đang dùng.
    pub fn open_restored(&mut self, path: &Path) -> Result<AppState, Error> {
        self.open(path).inspect_err(|_| {
            if let Err(e) = self.state() {
                eprintln!("Không mở lại được Thư viện đang dùng: {e}");
            }
        })
    }

    /// Ổ đĩa, để kiểm chỗ trống khi chưa mở Thư viện nào.
    pub fn disk(&self) -> Arc<dyn DiskSpace> {
        Arc::clone(&self.around.disk)
    }

    /// Đóng Thư viện lúc tắt app.
    pub fn close(&mut self) {
        self.library = None;
    }

    /// Thư viện đang mở, để làm việc với Sách. Chưa mở thì báo `NoLibrary`.
    pub fn library(&mut self) -> Result<&mut Library, Error> {
        self.library.as_mut().ok_or(Error::NoLibrary)
    }

    fn enter(&mut self, library: Library) -> Result<AppState, Error> {
        let library_path = library.path.clone();
        files::write_json(&self.config_file(), &Config { library_path: library_path.clone() })?;
        self.library = Some(library);
        Ok(AppState::Home { library_path })
    }

    fn open_library(&self, path: &Path) -> Result<Library, Error> {
        if !files::is_dir(path) {
            return Err(Error::LibraryNotFound(path.to_owned()));
        }
        if !files::is_file(&store::db_path(path)) {
            return Err(Error::NotALibrary(path.to_owned()));
        }
        if self.around.lock.is_locked(path) {
            return Err(Error::LibraryLocked(path.to_owned()));
        }
        // Kiểm xong mới khóa, vì khóa là tạo file: Thư viện hỏng hay mới hơn app thì không ghi gì vào đó.
        store::inspect(path).map_err(|e| store_error(path, e))?;
        let lock = self.lock(path)?;
        let db = Db::open(path).map_err(|e| store_error(path, e))?;
        let Surroundings { disk, region, web, .. } = &self.around;
        Ok(Library::new(path, db, lock, Arc::clone(disk), Arc::clone(region), Arc::clone(web)))
    }

    fn lock(&self, path: &Path) -> Result<LibraryLockGuard, Error> {
        match self.around.lock.try_lock(path) {
            Ok(Some(guard)) => Ok(guard),
            Ok(None) => Err(Error::LibraryLocked(path.to_owned())),
            Err(e) => Err(Error::Io { path: path.to_owned(), reason: e.to_string() }),
        }
    }

    /// `config.json` hỏng thì coi như chưa chọn Thư viện: Sách nằm trong `library.db` nên không mất,
    /// người dùng mở lại thư mục Thư viện là xong.
    fn last_library_path(&self) -> Result<Option<PathBuf>, Error> {
        match files::read_json::<Config>(&self.config_file()) {
            Ok(config) => Ok(config.map(|c| c.library_path)),
            Err(FileError::Json { .. }) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    fn config_file(&self) -> PathBuf {
        self.around.config_dir.join("config.json")
    }
}

/// `config.json`: đường dẫn Thư viện phải biết trước khi mở database.
#[derive(Debug, Serialize, Deserialize)]
struct Config {
    library_path: PathBuf,
}

pub(super) fn check_new_library_dir(path: &Path) -> Result<(), Error> {
    if files::has_entries(path) {
        return Err(Error::DirNotEmpty(path.to_owned()));
    }
    if !path.is_absolute() || !files::is_writable_dir(path) {
        return Err(Error::DirNotWritable(path.to_owned()));
    }
    Ok(())
}

pub(super) fn store_error(library_dir: &Path, e: StoreError) -> Error {
    match e {
        StoreError::Damaged(_) => Error::LibraryDamaged(library_dir.to_owned()),
        StoreError::Foreign => Error::NotALibrary(library_dir.to_owned()),
        StoreError::Newer(_) => Error::LibraryNewer(library_dir.to_owned()),
        StoreError::Migration(reason) => Error::MigrationFailed { path: library_dir.to_owned(), reason },
        StoreError::Sqlite(e) => Error::Io { path: store::db_path(library_dir), reason: e.to_string() },
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;
    use std::sync::{Arc, Mutex};

    use super::*;
    use tempfile::TempDir;

    /// Một "máy" riêng cho mỗi test, nằm trong %TEMP%, ngoài OneDrive: có thư mục cấu hình,
    /// thư mục người dùng và một thư mục giả làm OneDrive.
    struct Machine {
        root: TempDir,
        lock: FakeLock,
    }

    /// Khóa nằm trong bộ nhớ, dùng chung cho mọi lần mở app trên "máy". Khóa thật test ở `platform/`.
    #[derive(Clone, Default)]
    struct FakeLock(Arc<Mutex<LockTable>>);

    #[derive(Default)]
    struct LockTable {
        held: HashSet<PathBuf>,
        times_taken: usize,
    }

    struct FakeLockGuard(FakeLock, PathBuf);
    impl Drop for FakeLockGuard {
        fn drop(&mut self) {
            self.0.0.lock().unwrap().held.remove(&self.1);
        }
    }

    impl LibraryLock for FakeLock {
        fn try_lock(&self, dir: &Path) -> std::io::Result<Option<LibraryLockGuard>> {
            let mut table = self.0.lock().unwrap();
            if !table.held.insert(dir.to_owned()) {
                return Ok(None);
            }
            table.times_taken += 1;
            Ok(Some(Box::new(FakeLockGuard(self.clone(), dir.to_owned()))))
        }

        fn is_locked(&self, dir: &Path) -> bool {
            self.0.lock().unwrap().held.contains(dir)
        }
    }

    struct FakeOneDrive(PathBuf);
    impl CloudFolders for FakeOneDrive {
        fn onedrive_roots(&self) -> Vec<PathBuf> {
            vec![self.0.clone()]
        }
    }

    impl Machine {
        fn new() -> Self {
            let root = tempfile::tempdir().unwrap();
            for dir in ["home", "OneDrive"] {
                std::fs::create_dir(root.path().join(dir)).unwrap();
            }
            Machine { root, lock: FakeLock::default() }
        }

        fn path(&self, p: &str) -> PathBuf {
            self.root.path().join(p)
        }

        /// Mở app. Bỏ giá trị trả về là tắt app.
        fn start_app(&self) -> LibrarySession {
            LibrarySession::new(Surroundings {
                config_dir: self.path("config"),
                home_dir: Some(self.path("home")),
                lock: Box::new(self.lock.clone()),
                cloud: Box::new(FakeOneDrive(self.path("OneDrive"))),
                disk: Arc::new(test_disk::Plenty),
                region: Arc::new(test_disk::Viet),
                web: Arc::new(test_disk::Web),
            })
        }

        fn write_config(&self, text: &str) {
            std::fs::create_dir_all(self.path("config")).unwrap();
            std::fs::write(self.path("config/config.json"), text).unwrap();
        }
    }

    fn assert_home(state: Result<AppState, Error>, path: &Path) {
        match state {
            Ok(AppState::Home { library_path }) => assert_eq!(library_path, path),
            other => panic!("cần Home {path:?}, nhận {other:?}"),
        }
    }

    #[test]
    fn chua_co_thu_vien_thi_bat_dau_voi_duong_dan_goi_y_trong_thu_muc_nguoi_dung() {
        let m = Machine::new();
        match m.start_app().state() {
            Ok(AppState::Start { suggested_path }) => assert_eq!(suggested_path, Some(m.path("home/BokStorage"))),
            other => panic!("cần Start, nhận {other:?}"),
        }
    }

    #[test]
    fn config_hong_thi_coi_nhu_chua_chon_thu_vien() {
        for broken in ["{ library_path: ", "", "{}", "[1]"] {
            let m = Machine::new();
            m.write_config(broken);
            assert!(matches!(m.start_app().state(), Ok(AppState::Start { .. })), "{broken:?}");
        }
    }

    #[test]
    fn tao_xong_thi_vao_man_hinh_chinh_va_lan_sau_tu_mo_lai() {
        let m = Machine::new();
        let path = m.path("home/Sách/BokStorage");

        let mut app = m.start_app();
        assert_home(app.create(&path), &path);
        assert_home(app.state(), &path);
        assert!(path.join("library.db").is_file(), "tự tạo thư mục chưa có và library.db");
        drop(app);

        assert_home(m.start_app().state(), &path);
    }

    /// Mọi file trong thư mục và nội dung của chúng, để so trước và sau.
    fn contents(dir: &Path) -> Vec<(PathBuf, Vec<u8>)> {
        let mut all: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .map(|p| (p.clone(), std::fs::read(&p).unwrap()))
            .collect();
        all.sort();
        all
    }

    /// Thư viện đã tạo xong, app đã tắt.
    fn closed_library(m: &Machine) -> PathBuf {
        let path = m.path("home/BokStorage");
        m.start_app().create(&path).unwrap();
        path
    }

    // US-01: chọn chỗ đặt Thư viện mới

    #[test]
    fn thu_muc_trong_hoac_chua_co_thi_tao_duoc_va_kiem_khong_de_lai_gi() {
        let m = Machine::new();
        std::fs::create_dir(m.path("trong")).unwrap();
        for dir in ["trong", "home/chua-co/BokStorage"] {
            let check = m.start_app().check_path(&m.path(dir));
            assert!(check.error.is_none(), "{dir}: {:?}", check.error);
            assert!(!check.onedrive, "{dir}");
        }
        assert_eq!(std::fs::read_dir(m.path("trong")).unwrap().count(), 0);
        assert_eq!(std::fs::read_dir(m.path("home")).unwrap().count(), 0, "mới kiểm thì chưa tạo thư mục");
    }

    #[test]
    fn thu_muc_dang_co_file_khac_thi_khong_tao_duoc() {
        let m = Machine::new();
        let path = m.path("home/Tai");
        std::fs::create_dir(&path).unwrap();
        std::fs::write(path.join("ghi-chu.txt"), b"file khac").unwrap();
        let before = contents(&path);

        let mut app = m.start_app();
        assert!(matches!(app.check_path(&path).error, Some(Error::DirNotEmpty(p)) if p == path));
        assert!(matches!(app.create(&path), Err(Error::DirNotEmpty(p)) if p == path));
        assert_eq!(contents(&path), before);
        assert!(matches!(m.start_app().state(), Ok(AppState::Start { .. })), "không nhớ thư mục tạo hỏng");
    }

    #[test]
    fn khong_ghi_duoc_vao_thu_muc_thi_khong_tao_duoc() {
        let m = Machine::new();
        // Chỗ này không bao giờ thành thư mục được, vì cha của nó là một file.
        std::fs::write(m.path("home/file.txt"), b"").unwrap();
        for path in [m.path("home/file.txt/BokStorage"), m.path("home/file.txt")] {
            let mut app = m.start_app();
            assert!(matches!(app.check_path(&path).error, Some(Error::DirNotWritable(p)) if p == path));
            assert!(matches!(app.create(&path), Err(Error::DirNotWritable(p)) if p == path));
        }
    }

    #[test]
    fn tao_loi_giua_chung_thi_don_sach_de_bam_tao_lai_duoc() {
        let m = Machine::new();
        // Chưa ghi được config.json: chỗ của thư mục cấu hình đang là một file.
        std::fs::write(m.path("config"), b"").unwrap();
        let path = m.path("home/BokStorage");
        let mut app = m.start_app();
        assert!(matches!(app.create(&path), Err(Error::Io { .. })));

        std::fs::remove_file(m.path("config")).unwrap();
        assert_home(app.create(&path), &path);
    }

    #[test]
    fn trong_onedrive_thi_canh_bao_nhung_van_tao_duoc() {
        let m = Machine::new();
        let mut app = m.start_app();
        for dir in ["OneDrive", "OneDrive/Tai lieu/BokStorage", "home/../OneDrive/BokStorage"] {
            let check = app.check_path(&m.path(dir));
            assert!(check.onedrive, "{dir}");
            assert!(check.error.is_none(), "{dir}: {:?}", check.error);
        }
        assert!(!app.check_path(&m.path("OneDrive khac/BokStorage")).onedrive, "chỉ giống tên ở phần đầu");

        let path = m.path("OneDrive/BokStorage");
        assert_home(app.create(&path), &path);
    }

    // US-02: mở Thư viện có sẵn

    #[test]
    fn dong_app_thi_moi_du_lieu_nam_gon_trong_library_db() {
        let m = Machine::new();
        let path = m.path("home/BokStorage");
        let mut app = m.start_app();
        app.create(&path).unwrap();
        app.close();
        let files: Vec<_> = contents(&path).into_iter().map(|(p, _)| p).collect();
        assert_eq!(files, [path.join("library.db")]);
    }

    #[test]
    fn chuyen_ca_thu_muc_sang_cho_khac_roi_chon_lai_thi_mo_duoc_va_nho_cho_moi() {
        let m = Machine::new();
        let old = closed_library(&m);
        let new = m.path("home/Sách 100% #1");
        std::fs::rename(&old, &new).unwrap();

        let mut app = m.start_app();
        match app.state() {
            Ok(AppState::LibraryError { library_path, error: Error::LibraryNotFound(p), .. }) => {
                assert_eq!((library_path, p), (old.clone(), old.clone()));
            }
            other => panic!("cần LibraryNotFound, nhận {other:?}"),
        }
        assert!(!old.exists(), "không được tự tạo Thư viện trống thay vào");

        assert_home(app.open(&new), &new);
        drop(app);
        assert_home(m.start_app().state(), &new);
    }

    #[test]
    fn thu_vien_mat_han_thi_tao_thu_vien_moi_o_cho_goi_y_duoc() {
        let m = Machine::new();
        let old = m.path("home/O ngoai");
        m.start_app().create(&old).unwrap();
        std::fs::remove_dir_all(&old).unwrap();

        let mut app = m.start_app();
        let new = match app.state() {
            Ok(AppState::LibraryError { suggested_path: Some(p), .. }) => p,
            other => panic!("cần LibraryError có đường dẫn gợi ý, nhận {other:?}"),
        };
        assert_eq!(new, m.path("home/BokStorage"));
        assert_home(app.create(&new), &new);
        drop(app);
        assert_home(m.start_app().state(), &new);
    }

    #[test]
    fn cam_lai_o_ngoai_roi_thu_lai_thi_mo_duoc() {
        let m = Machine::new();
        let path = closed_library(&m);
        std::fs::rename(&path, m.path("da-rut")).unwrap();
        let mut app = m.start_app();
        assert!(matches!(app.state(), Ok(AppState::LibraryError { .. })));

        std::fs::rename(m.path("da-rut"), &path).unwrap();
        assert_home(app.state(), &path);
    }

    #[test]
    fn thu_muc_khong_co_database_thi_khong_phai_thu_vien() {
        let m = Machine::new();
        let used = closed_library(&m);
        let other = m.path("home/Tai");
        std::fs::create_dir(&other).unwrap();
        std::fs::write(other.join("ghi-chu.txt"), b"file khac").unwrap();
        let before = contents(&other);

        assert!(matches!(m.start_app().open(&other), Err(Error::NotALibrary(p)) if p == other));
        assert_eq!(contents(&other), before);
        assert_home(m.start_app().state(), &used);
    }

    #[test]
    fn library_db_cua_app_khac_thi_khong_phai_thu_vien() {
        let m = Machine::new();
        let path = m.path("home/App khac");
        std::fs::create_dir(&path).unwrap();
        let conn = rusqlite::Connection::open(path.join("library.db")).unwrap();
        conn.execute_batch("CREATE TABLE songs (id INTEGER PRIMARY KEY)").unwrap();
        drop(conn);
        let before = contents(&path);

        assert!(matches!(m.start_app().open(&path), Err(Error::NotALibrary(p)) if p == path));
        assert_eq!(contents(&path), before);
    }

    /// Mở `path` phải báo hỏng, và mọi file trong đó còn nguyên từng byte.
    fn assert_damaged_and_untouched(m: &Machine, path: &Path) {
        let before = contents(path);
        let locks_before = m.lock.0.lock().unwrap().times_taken;
        match m.start_app().open(path) {
            Err(Error::LibraryDamaged(p)) => assert_eq!(p, path),
            other => panic!("cần LibraryDamaged, nhận {other:?}"),
        }
        assert_eq!(m.lock.0.lock().unwrap().times_taken, locks_before, "tạo file khóa cũng là ghi vào thư mục");
        assert_eq!(contents(path), before, "database hỏng thì không ghi gì thêm");
    }

    #[test]
    fn database_hong_thi_bao_hong_va_khong_ghi_gi_vao_thu_muc() {
        // Không còn là SQLite, trống trơn, và hỏng ở giữa file.
        for damage in [
            (|f| std::fs::write(f, b"khong phai sqlite, chi la chu thoi").unwrap()) as fn(&Path),
            |f| std::fs::write(f, b"").unwrap(),
            |f| {
                let mut bytes = std::fs::read(f).unwrap();
                bytes[4096..].fill(0xFF);
                std::fs::write(f, bytes).unwrap();
            },
        ] {
            let m = Machine::new();
            let path = closed_library(&m);
            damage(&path.join("library.db"));
            assert_damaged_and_untouched(&m, &path);
        }
    }

    /// Chép Thư viện đang mở, có dữ liệu mới chỉ nằm trong `-wal`: giống hệt lúc vừa mất điện.
    fn library_after_power_cut(m: &Machine) -> PathBuf {
        let path = closed_library(m);
        let conn = rusqlite::Connection::open(path.join("library.db")).unwrap();
        conn.execute("INSERT INTO settings (key, value) VALUES ('theme', '\"dark\"')", []).unwrap();
        let copy = m.path("home/Mat dien");
        std::fs::create_dir(&copy).unwrap();
        for f in ["library.db", "library.db-wal"] {
            std::fs::copy(path.join(f), copy.join(f)).unwrap();
        }
        copy
    }

    #[test]
    fn mat_dien_giua_chung_thi_lan_sau_van_mo_duoc_va_du_du_lieu() {
        let m = Machine::new();
        let path = library_after_power_cut(&m);

        assert_home(m.start_app().open(&path), &path);
        let conn = rusqlite::Connection::open(path.join("library.db")).unwrap();
        let theme: String =
            conn.query_row("SELECT value FROM settings WHERE key = 'theme'", [], |r| r.get(0)).unwrap();
        assert_eq!(theme, "\"dark\"");
    }

    #[test]
    fn mat_dien_ma_database_cung_hong_thi_khong_ghi_gi_vao_thu_muc() {
        let m = Machine::new();
        let path = library_after_power_cut(&m);
        std::fs::write(path.join("library.db"), vec![0xFF; 8192]).unwrap();
        assert_damaged_and_untouched(&m, &path);
    }

    #[test]
    fn thu_vien_do_ban_app_moi_hon_tao_thi_khong_mo_va_khong_ghi_gi() {
        let m = Machine::new();
        let path = closed_library(&m);
        let conn = rusqlite::Connection::open(path.join("library.db")).unwrap();
        conn.pragma_update(None, "user_version", 9999).unwrap();
        drop(conn);
        let before = contents(&path);

        assert!(matches!(m.start_app().open(&path), Err(Error::LibraryNewer(p)) if p == path));
        assert_eq!(contents(&path), before);
    }

    // US-36: nâng cấp database khi cập nhật app

    /// Đưa `library.db` về bản 0 bằng `sql`, như thể nó do một bản app cũ hơn mọi migration tạo ra.
    fn library_at_version_0(m: &Machine, sql: &str) -> PathBuf {
        let path = closed_library(m);
        let conn = rusqlite::Connection::open(path.join("library.db")).unwrap();
        conn.execute_batch(sql).unwrap();
        conn.pragma_update(None, "user_version", 0).unwrap();
        path
    }

    /// Câu SQL xóa mọi bảng của một Thư viện mới tạo, bảng tạo sau xóa trước. Bảng phụ của `search_fts` tự mất theo nó.
    fn drop_all_tables(m: &Machine) -> String {
        let dir = m.path("mau");
        std::fs::create_dir_all(&dir).unwrap();
        drop(store::Db::create(&dir).unwrap());
        let conn = rusqlite::Connection::open(dir.join("library.db")).unwrap();
        let mut stmt = conn.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'search_fts_%' ORDER BY rowid DESC").unwrap();
        let names: Vec<String> = stmt.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        names.iter().map(|n| format!("DROP TABLE {n};")).collect()
    }

    fn user_version(db: &Path) -> i64 {
        let conn = rusqlite::Connection::open(db).unwrap();
        conn.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap()
    }

    #[test]
    fn mo_thu_vien_cu_thi_chep_library_db_roi_moi_nang_cap() {
        let m = Machine::new();
        // Bản 0 chưa có bảng nào. Xóa mọi bảng mà các migration đã tạo, kể cả của migration thêm sau này.
        let path = library_at_version_0(&m, &drop_all_tables(&m));
        let fresh = m.path("moi");
        std::fs::create_dir_all(&fresh).unwrap();
        drop(store::Db::create(&fresh).unwrap());

        assert_home(m.start_app().state(), &path);
        assert_eq!(user_version(&path.join("library.db")), user_version(&fresh.join("library.db")));
        assert_eq!(user_version(&store::copy_before_upgrade_path(&path)), 0, "bản chép là bản trước khi nâng");
        let files: Vec<_> = contents(&path).into_iter().map(|(p, _)| p).collect();
        assert_eq!(files, [store::copy_before_upgrade_path(&path), path.join("library.db")]);
    }

    #[test]
    fn nang_cap_loi_thi_bao_khong_nang_cap_duoc_va_dung_lai_ban_cu() {
        let m = Machine::new();
        // Bảng settings vẫn còn, nên chạy lại migration 0001 sẽ lỗi.
        let path = library_at_version_0(&m, "INSERT INTO settings (key, value) VALUES ('theme', '\"dark\"')");
        let settings = |p: &Path| -> Vec<(String, String)> {
            let conn = rusqlite::Connection::open(p.join("library.db")).unwrap();
            let mut stmt = conn.prepare("SELECT key, value FROM settings ORDER BY key").unwrap();
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(Result::unwrap).collect()
        };
        let before = settings(&path);

        let mut app = m.start_app();
        match app.state() {
            Ok(AppState::LibraryError { error: Error::MigrationFailed { path: p, .. }, .. }) => assert_eq!(p, path),
            other => panic!("cần MigrationFailed, nhận {other:?}"),
        }
        assert!(!m.lock.is_locked(&path), "không giữ khóa Thư viện không mở được");
        drop(app);
        assert_eq!(settings(&path), before);
        assert_eq!(user_version(&path.join("library.db")), 0);
        assert!(matches!(
            m.start_app().state(),
            Ok(AppState::LibraryError { error: Error::MigrationFailed { .. }, .. })
        ), "lần sau vẫn nhớ Thư viện này để Thử lại");
    }

    // US-03: hai bản app không cùng mở một Thư viện

    #[test]
    fn thu_vien_dang_mo_o_noi_khac_thi_bao_va_dong_o_do_roi_thi_mo_duoc() {
        let m = Machine::new();
        let path = closed_library(&m);
        let mut first = m.start_app();
        assert_home(first.state(), &path);

        let mut second = m.start_app();
        assert!(matches!(
            second.state(),
            Ok(AppState::LibraryError { error: Error::LibraryLocked(p), .. }) if p == path
        ));

        drop(first);
        assert_home(second.state(), &path);
    }

    #[test]
    fn library_db_chay_wal_va_moi_thu_vien_mot_library_id() {
        let m = Machine::new();
        let ids: Vec<String> = ["home/Mot", "home/Hai"]
            .iter()
            .map(|dir| {
                m.start_app().create(&m.path(dir)).unwrap();
                let conn = rusqlite::Connection::open(m.path(dir).join("library.db")).unwrap();
                let mode: String = conn.pragma_query_value(None, "journal_mode", |r| r.get(0)).unwrap();
                assert_eq!(mode, "wal");
                conn.query_row("SELECT value FROM settings WHERE key = 'library_id'", [], |r| r.get(0)).unwrap()
            })
            .collect();
        assert_ne!(ids[0], ids[1]);
        for id in &ids {
            let id: String = serde_json::from_str(id).expect("value là JSON");
            assert_eq!(id.len(), 36, "UUID: {id}");
        }
    }
}
