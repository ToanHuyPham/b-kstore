//! Câu SQL và migration.

pub mod backups;
pub mod bookmarks;
pub mod highlights;
pub mod strokes;
pub mod pictures;
pub mod ocr;
pub mod books;
pub mod edit;
pub mod import;
pub mod reader;
pub mod revisions;
pub mod search;
pub mod settings;
pub mod trash;

use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::backup::{Backup, Progress, StepResult};
use rusqlite::config::DbConfig;
use rusqlite::functions::FunctionFlags;
use rusqlite::{Connection, ErrorCode, MAIN_DB, OpenFlags, TransactionBehavior};

// Câu trong `books`, `settings` nhận `&Conn`, nên chạy được cả trong giao dịch `Tx`.
pub use rusqlite::{Connection as Conn, Error as SqlError, Transaction as Tx};

use crate::files;

/// File database nằm ngay trong thư mục Thư viện.
const DB_FILE: &str = "library.db";

/// Bản chép `library.db` ngay trước lần nâng cấp database gần nhất, nằm cạnh nó (US-36).
/// Lần nâng sau chép đè lên, nên chỉ có một bản.
const COPY_BEFORE_UPGRADE: &str = "library-before-upgrade.db";

/// Ghi vào header của `library.db` để nhận ra database của BokStorage ("BKST").
const APPLICATION_ID: i32 = 0x424B_5354;

/// Mỗi phần tử đưa database lên một bản. `user_version` của SQLite là số migration đã chạy.
/// Bản đã phát hành thì không sửa, chỉ thêm vào cuối. Mỗi ticket thêm bảng của mô-đun mình.
const MIGRATIONS: &[&str] = &[
    include_str!("migrations/0001-settings.sql"),
    include_str!("migrations/0002-books.sql"),
    include_str!("migrations/0003-import.sql"),
    include_str!("migrations/0004-edit.sql"),
    include_str!("migrations/0005-revisions.sql"),
    include_str!("migrations/0006-from-web.sql"),
    include_str!("migrations/0007-bookmarks.sql"),
    include_str!("migrations/0008-search.sql"),
    include_str!("migrations/0009-backups.sql"),
    include_str!("migrations/0010-highlights.sql"),
    include_str!("migrations/0011-strokes.sql"),
    include_str!("migrations/0012-ocr.sql"),
    include_str!("migrations/0013-diagrams.sql"),
    include_str!("migrations/0014-text-strokes.sql"),
    include_str!("migrations/0015-draft-strokes.sql"),
    include_str!("migrations/0016-pictures.sql"),
];

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("database hỏng: {0}")]
    Damaged(String),
    #[error("không phải database của BokStorage")]
    Foreign,
    #[error("database ở bản {0}, mới hơn app")]
    Newer(i64),
    #[error("nâng cấp database lỗi: {0}")]
    Migration(String),
    #[error(transparent)]
    Sqlite(rusqlite::Error),
}

impl From<rusqlite::Error> for StoreError {
    fn from(e: rusqlite::Error) -> Self {
        match e.sqlite_error_code() {
            Some(ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt) => StoreError::Damaged(e.to_string()),
            _ => StoreError::Sqlite(e),
        }
    }
}

pub fn db_path(library_dir: &Path) -> PathBuf {
    library_dir.join(DB_FILE)
}

pub fn copy_before_upgrade_path(library_dir: &Path) -> PathBuf {
    library_dir.join(COPY_BEFORE_UPGRADE)
}

/// File `-wal` nằm cạnh database khi đang mở, hoặc sót lại sau lần tắt đột ngột.
fn wal_path(library_dir: &Path) -> PathBuf {
    library_dir.join(format!("{DB_FILE}-wal"))
}

/// Bỏ `library.db` của một lần tạo hỏng. Chỉ gọi khi biết chắc trong đó chưa có dữ liệu.
pub fn remove(library_dir: &Path) {
    for file in [db_path(library_dir), wal_path(library_dir), library_dir.join(format!("{DB_FILE}-shm"))] {
        // Không xóa được thì lần tạo sau báo thư mục đang có file, người dùng chọn chỗ khác.
        let _ = files::remove(&file);
    }
}

/// Kết nối ghi duy nhất tới `library.db` của Thư viện đang mở.
pub struct Db {
    conn: Connection,
}

impl Db {
    /// Tạo `library.db` cho Thư viện mới. Mọi thứ nằm trong một giao dịch, nhưng lỗi thì có thể
    /// còn lại một file trống: bên gọi dọn bằng `remove`.
    pub fn create(library_dir: &Path) -> Result<Db, StoreError> {
        let flags = OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE;
        let mut conn = connect(library_dir, flags)?;
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.pragma_update(None, "application_id", APPLICATION_ID)?;
        migrate(&tx, 0, MIGRATIONS)?;
        let library_id = serde_json::Value::from(uuid::Uuid::new_v4().to_string());
        tx.execute("INSERT INTO settings (key, value) VALUES ('library_id', ?1)", [library_id.to_string()])?;
        tx.commit()?;
        Ok(Db { conn })
    }

    /// Mở `library.db` đang có, nâng lên bản mới nhất nếu cần (US-36).
    /// Bên gọi phải `inspect` trước và đang giữ khóa Thư viện.
    pub fn open(library_dir: &Path) -> Result<Db, StoreError> {
        Self::open_with(library_dir, MIGRATIONS)
    }

    fn open_with(library_dir: &Path, migrations: &[&str]) -> Result<Db, StoreError> {
        let mut conn = connect(library_dir, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        let version = supported_version(&conn, migrations)?;
        if version < migrations.len() {
            upgrade(&mut conn, library_dir, version, migrations)?;
        }
        Ok(Db { conn })
    }

    /// Để đọc. Ghi thì dùng `transaction`.
    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    /// Mở giao dịch ghi. Bỏ giá trị trả về mà chưa `commit` thì không đổi gì.
    pub fn transaction(&mut self) -> rusqlite::Result<Tx<'_>> {
        self.conn.transaction_with_behavior(TransactionBehavior::Immediate)
    }
}

/// Nâng database từ bản `from` lên bản mới nhất. Chép `library.db` trước; không chép được thì không nâng.
/// Nâng lỗi thì đưa database về đúng bản vừa chép.
fn upgrade(conn: &mut Connection, library_dir: &Path, from: usize, migrations: &[&str]) -> Result<(), StoreError> {
    let copy = copy_before_upgrade_path(library_dir);
    save_copy(conn, &copy)
        .map_err(|e| StoreError::Migration(format!("không chép được library.db trước khi nâng cấp: {e}")))?;
    let migrated = (|| {
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(migration_error)?;
        migrate(&tx, from, migrations)?;
        tx.commit().map_err(migration_error)
    })();
    if let Err(e) = migrated {
        // Giao dịch bị bỏ nên database thường vẫn là bản cũ. Vẫn chép lại từ bản đã chép,
        // vì một migration có thể lỡ ghi ra ngoài giao dịch.
        if let Err(restore) = conn.restore(MAIN_DB, &copy, None::<fn(Progress)>) {
            return Err(StoreError::Migration(format!("{e}; không đưa được về bản cũ: {restore}")));
        }
        return Err(e);
    }
    Ok(())
}

/// Chép database đang mở ra `copy` bằng Backup API của SQLite: có cả phần còn nằm trong `-wal`,
/// và chép xong là đã nằm trên đĩa. Bản của lần nâng trước, hoặc bản chép dở lúc mất điện, bị bỏ đi.
fn save_copy(conn: &Connection, copy: &Path) -> Result<(), String> {
    for suffix in ["", "-journal", "-wal", "-shm"] {
        let mut file = copy.as_os_str().to_owned();
        file.push(suffix);
        match files::remove(Path::new(&file)) {
            Err(e) if !e.is_not_found() => return Err(e.to_string()),
            _ => {}
        }
    }
    let mut dst = Connection::open(copy).map_err(|e| e.to_string())?;
    Backup::new(conn, &mut dst)
        .and_then(|b| b.run_to_completion(1000, Duration::ZERO, None))
        .map_err(|e| e.to_string())?;
    // Bản chép là một file duy nhất, mở ra xem cũng không tạo -wal bên cạnh.
    dst.pragma_update(None, "journal_mode", "DELETE").map_err(|e| e.to_string())
}

/// Chép `library.db` của Thư viện đang mở vào thư mục `to`, thành một file duy nhất.
/// Dùng kết nối riêng và chép một lượt, nên app vẫn đọc và ghi được trong lúc đó.
pub fn copy_database(library_dir: &Path, to: &Path) -> Result<(), StoreError> {
    let src = Connection::open_with_flags(db_path(library_dir), OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut dst = Connection::open(db_path(to))?;
    let copied = Backup::new(&src, &mut dst)?.step(-1)?;
    if copied != StepResult::Done {
        let busy = rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_BUSY);
        return Err(StoreError::Sqlite(rusqlite::Error::SqliteFailure(busy, None)));
    }
    dst.pragma_update(None, "journal_mode", "DELETE")?;
    Ok(())
}

/// Mở `library.db` trong `dir` chỉ để đọc, không tạo file nào bên cạnh. File phải đứng yên, ví dụ trong bản backup.
pub fn read_only(dir: &Path) -> Result<Connection, StoreError> {
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI;
    Ok(Connection::open_with_flags(immutable_uri(&db_path(dir)), flags)?)
}

fn migration_error(e: rusqlite::Error) -> StoreError {
    StoreError::Migration(e.to_string())
}

/// Kiểm `library.db` mà không làm đổi byte nào trong thư mục Thư viện.
/// Mở bình thường thì SQLite tự tạo `-wal`, `-shm` và gộp `-wal` vào database, kể cả khi database hỏng.
/// Bên gọi phải biết chắc không ai đang mở Thư viện này.
pub fn inspect(library_dir: &Path) -> Result<(), StoreError> {
    let path = db_path(library_dir);
    if files::len(&path).is_ok_and(|len| len == 0) {
        // SQLite coi file 0 byte là database mới, nhưng Thư viện thì không bao giờ như vậy.
        return Err(StoreError::Damaged("file trống".into()));
    }
    let conn = if files::is_file(&wal_path(library_dir)) {
        // Lần trước tắt đột ngột: dữ liệu mới nhất còn nằm trong -wal nên phải đọc cả nó.
        // Giữ riêng thì SQLite không tạo -shm; không gộp -wal lúc đóng.
        let conn = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)?;
        conn.pragma_update(None, "locking_mode", "EXCLUSIVE")?;
        conn
    } else {
        let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI;
        Connection::open_with_flags(immutable_uri(&path), flags)?
    };
    let application_id: i32 = conn.pragma_query_value(None, "application_id", |r| r.get(0))?;
    if application_id != APPLICATION_ID {
        return Err(StoreError::Foreign);
    }
    // Xem bản trước khi kiểm hỏng, vì bản mới hơn có thể dùng thứ app này chưa hiểu.
    supported_version(&conn, MIGRATIONS)?;
    let result: String = conn.query_row("PRAGMA quick_check(1)", [], |r| r.get(0))?;
    if result != "ok" {
        return Err(StoreError::Damaged(result));
    }
    Ok(())
}

/// Địa chỉ để SQLite chỉ đọc file, không khóa và không tạo file nào bên cạnh.
fn immutable_uri(path: &Path) -> String {
    let path = path.to_string_lossy().replace('\\', "/");
    let path = path.replace('%', "%25").replace('?', "%3F").replace('#', "%23");
    let slash = if path.starts_with('/') { "" } else { "/" };
    format!("file://{slash}{path}?immutable=1")
}

fn connect(library_dir: &Path, flags: OpenFlags) -> rusqlite::Result<Connection> {
    let conn = Connection::open_with_flags(db_path(library_dir), flags | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", true)?;
    // Trigger của doc_texts gọi hàm này để ghi chỉ mục tìm kiếm.
    let flags = FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC;
    conn.create_scalar_function("fold", 1, flags, |ctx| Ok(crate::fold::fold(ctx.get_raw(0).as_str()?)))?;
    Ok(conn)
}

/// Số migration database đã chạy. Nhiều hơn số app này biết là database do bản app mới hơn tạo.
fn supported_version(conn: &Connection, migrations: &[&str]) -> Result<usize, StoreError> {
    let version: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    usize::try_from(version).ok().filter(|v| *v <= migrations.len()).ok_or(StoreError::Newer(version))
}

/// Đưa database từ bản `from` lên bản mới nhất. Bên gọi giữ giao dịch, nên lỗi giữa chừng thì không đổi gì.
fn migrate(tx: &Connection, from: usize, migrations: &[&str]) -> Result<(), StoreError> {
    for sql in &migrations[from..] {
        tx.execute_batch(sql).map_err(migration_error)?;
    }
    tx.pragma_update(None, "user_version", migrations.len() as u32).map_err(migration_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ADD_NOTES: &str = "CREATE TABLE notes (id INTEGER PRIMARY KEY); INSERT INTO notes (id) VALUES (7);";
    const BROKEN: &str = "CREATE TABLE half (id INTEGER PRIMARY KEY); INSERT INTO khong_co VALUES (1);";

    fn library_id(db: &Db) -> String {
        db.conn.query_row("SELECT value FROM settings WHERE key = 'library_id'", [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn mo_bang_app_moi_hon_thi_nang_cap_va_giu_du_lieu_cu() {
        let dir = tempfile::tempdir().unwrap();
        let id = library_id(&Db::create(dir.path()).unwrap());
        let newer_app = [MIGRATIONS, &[ADD_NOTES]].concat();

        for _ in 0..2 {
            // Lần hai không chạy lại migration: chạy lại thì CREATE TABLE sẽ lỗi.
            let db = Db::open_with(dir.path(), &newer_app).unwrap();
            assert_eq!(library_id(&db), id);
            let note: i64 = db.conn.query_row("SELECT id FROM notes", [], |r| r.get(0)).unwrap();
            assert_eq!(note, 7);
        }
        assert!(matches!(Db::open(dir.path()), Err(StoreError::Newer(_))), "app cũ không mở bản đã nâng");
    }

    fn user_version(conn: &Connection) -> i64 {
        conn.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap()
    }

    fn has_table(conn: &Connection, name: &str) -> bool {
        conn.query_row("SELECT count(*) FROM sqlite_schema WHERE name = ?1", [name], |r| r.get::<_, i64>(0)).unwrap() > 0
    }

    /// Mở bản chép trước lần nâng cấp, chỉ đọc.
    fn open_copy(dir: &Path) -> Connection {
        Connection::open_with_flags(copy_before_upgrade_path(dir), OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap()
    }

    // US-36: chép library.db trước khi nâng cấp

    #[test]
    fn nang_cap_thi_chep_library_db_truoc_khi_nang() {
        let dir = tempfile::tempdir().unwrap();
        let id = library_id(&Db::create(dir.path()).unwrap());
        let newer_app = [MIGRATIONS, &[ADD_NOTES]].concat();

        let db = Db::open_with(dir.path(), &newer_app).unwrap();
        assert!(has_table(&db.conn, "notes"));
        drop(db);

        let copy = open_copy(dir.path());
        assert_eq!(user_version(&copy), MIGRATIONS.len() as i64, "bản chép là bản trước khi nâng");
        assert!(!has_table(&copy, "notes"));
        let copy_id: String =
            copy.query_row("SELECT value FROM settings WHERE key = 'library_id'", [], |r| r.get(0)).unwrap();
        assert_eq!(copy_id, id);
        let application_id: i32 = copy.pragma_query_value(None, "application_id", |r| r.get(0)).unwrap();
        assert_eq!(application_id, APPLICATION_ID);
    }

    #[test]
    fn khong_can_nang_cap_thi_khong_chep() {
        let dir = tempfile::tempdir().unwrap();
        drop(Db::create(dir.path()).unwrap());
        drop(Db::open(dir.path()).unwrap());
        assert!(!copy_before_upgrade_path(dir.path()).exists());
    }

    #[test]
    fn lan_nang_cap_sau_chep_de_len_ban_cua_lan_truoc() {
        let dir = tempfile::tempdir().unwrap();
        drop(Db::create(dir.path()).unwrap());
        let v2 = [MIGRATIONS, &[ADD_NOTES]].concat();
        let v3 = [MIGRATIONS, &[ADD_NOTES, "CREATE TABLE marks (id INTEGER PRIMARY KEY);"]].concat();
        drop(Db::open_with(dir.path(), &v2).unwrap());
        drop(Db::open_with(dir.path(), &v3).unwrap());

        let copy = open_copy(dir.path());
        assert_eq!(user_version(&copy), v2.len() as i64);
        assert!(has_table(&copy, "notes") && !has_table(&copy, "marks"));
        drop(copy);
        let others: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .filter(|n| n.starts_with("library-"))
            .collect();
        assert_eq!(others, [COPY_BEFORE_UPGRADE], "chỉ giữ một bản chép");
    }

    #[test]
    fn ban_chep_co_ca_du_lieu_con_nam_trong_wal_sau_mat_dien() {
        let open = tempfile::tempdir().unwrap();
        let db = Db::create(open.path()).unwrap();
        db.conn.execute("INSERT INTO settings (key, value) VALUES ('theme', '\"dark\"')", []).unwrap();
        // Chép lúc database còn mở: dòng vừa ghi chỉ nằm trong -wal, giống hệt lúc vừa mất điện.
        let dir = tempfile::tempdir().unwrap();
        for f in ["library.db", "library.db-wal"] {
            std::fs::copy(open.path().join(f), dir.path().join(f)).unwrap();
        }

        drop(Db::open_with(dir.path(), &[MIGRATIONS, &[ADD_NOTES]].concat()).unwrap());
        let theme: String =
            open_copy(dir.path()).query_row("SELECT value FROM settings WHERE key = 'theme'", [], |r| r.get(0)).unwrap();
        assert_eq!(theme, "\"dark\"");
    }

    #[test]
    fn khong_chep_duoc_thi_khong_nang_cap() {
        let dir = tempfile::tempdir().unwrap();
        drop(Db::create(dir.path()).unwrap());
        // Chỗ của bản chép đang là một thư mục có file: không bỏ đi được, cũng không chép vào được.
        std::fs::create_dir(copy_before_upgrade_path(dir.path())).unwrap();
        std::fs::write(copy_before_upgrade_path(dir.path()).join("x"), b"").unwrap();

        let newer_app = [MIGRATIONS, &[ADD_NOTES]].concat();
        match Db::open_with(dir.path(), &newer_app) {
            Err(StoreError::Migration(reason)) => assert!(reason.contains("không chép được"), "{reason}"),
            other => panic!("cần Migration, nhận {:?}", other.map(|_| ())),
        }
        let db = Db::open(dir.path()).unwrap();
        assert_eq!(user_version(&db.conn), MIGRATIONS.len() as i64);
        assert!(!has_table(&db.conn, "notes"));
    }

    #[test]
    fn migration_lo_ghi_ra_ngoai_giao_dich_roi_loi_thi_dung_lai_ban_da_chep() {
        let dir = tempfile::tempdir().unwrap();
        let id = library_id(&Db::create(dir.path()).unwrap());
        // Tự COMMIT giữa chừng: bảng half đã nằm hẳn trong database trước khi lỗi.
        let escaping = "COMMIT; CREATE TABLE half (id INTEGER PRIMARY KEY); BEGIN; INSERT INTO khong_co VALUES (1);";
        let broken_app = [MIGRATIONS, &[ADD_NOTES, escaping]].concat();

        assert!(matches!(Db::open_with(dir.path(), &broken_app), Err(StoreError::Migration(_))));

        let db = Db::open(dir.path()).unwrap();
        assert_eq!(library_id(&db), id);
        assert_eq!(user_version(&db.conn), MIGRATIONS.len() as i64);
        assert!(!has_table(&db.conn, "half") && !has_table(&db.conn, "notes"));
        let mode: String = db.conn.pragma_query_value(None, "journal_mode", |r| r.get(0)).unwrap();
        assert_eq!(mode, "wal");
        let check: String = db.conn.query_row("PRAGMA integrity_check", [], |r| r.get(0)).unwrap();
        assert_eq!(check, "ok");
        assert!(copy_before_upgrade_path(dir.path()).is_file(), "vẫn giữ bản chép");
    }

    #[test]
    fn thu_vien_tao_o_ban_chua_co_sach_thi_mo_ra_co_bang_sach_va_giu_library_id() {
        let dir = tempfile::tempdir().unwrap();
        let flags = OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE;
        let mut conn = connect(dir.path(), flags).unwrap();
        let tx = conn.transaction().unwrap();
        tx.pragma_update(None, "application_id", APPLICATION_ID).unwrap();
        migrate(&tx, 0, &MIGRATIONS[..1]).unwrap();
        tx.execute("INSERT INTO settings (key, value) VALUES ('library_id', '\"cu\"')", []).unwrap();
        tx.commit().unwrap();
        drop(conn);

        inspect(dir.path()).unwrap();
        let db = Db::open(dir.path()).unwrap();
        assert_eq!(library_id(&db), "\"cu\"");
        let tables: i64 = db
            .conn
            .query_row(
                "SELECT count(*) FROM sqlite_schema WHERE type = 'table'
                 AND name IN ('books', 'sections', 'tags', 'book_tags', 'documents', 'blobs', 'trash_items', 'reading_states')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(tables, 8);
    }

    #[test]
    fn nang_cap_loi_giua_chung_thi_database_con_nguyen_ban_cu() {
        let dir = tempfile::tempdir().unwrap();
        let id = library_id(&Db::create(dir.path()).unwrap());
        let broken_app = [MIGRATIONS, &[ADD_NOTES, BROKEN]].concat();

        assert!(matches!(Db::open_with(dir.path(), &broken_app), Err(StoreError::Migration(_))));

        let db = Db::open(dir.path()).unwrap();
        assert_eq!(library_id(&db), id);
        let tables: i64 = db
            .conn
            .query_row("SELECT count(*) FROM sqlite_schema WHERE name IN ('notes', 'half')", [], |r| r.get(0))
            .unwrap();
        assert_eq!(tables, 0);
    }
}
