//! Câu SQL và migration.

use std::path::{Path, PathBuf};

use rusqlite::config::DbConfig;
use rusqlite::{Connection, ErrorCode, OpenFlags, TransactionBehavior};

use crate::files;

/// File database nằm ngay trong thư mục Thư viện.
const DB_FILE: &str = "library.db";

/// Ghi vào header của `library.db` để nhận ra database của BookStore ("BKST").
const APPLICATION_ID: i32 = 0x424B_5354;

/// Mỗi phần tử đưa database lên một bản. `user_version` của SQLite là số migration đã chạy.
/// Bản đã phát hành thì không sửa, chỉ thêm vào cuối. Mỗi ticket thêm bảng của mô-đun mình.
const MIGRATIONS: &[&str] = &[include_str!("migrations/0001-settings.sql")];

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("database hỏng: {0}")]
    Damaged(String),
    #[error("không phải database của BookStore")]
    Foreign,
    #[error("database ở bản {0}, mới hơn app")]
    Newer(i64),
    #[error("nâng cấp database lỗi: {0}")]
    Migration(rusqlite::Error),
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
    #[cfg_attr(not(test), expect(dead_code, reason = "từ ticket 09 mới đọc ghi Sách"))]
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

    /// Mở `library.db` đang có, nâng lên bản mới nhất nếu cần.
    /// Bên gọi phải `inspect` trước và đang giữ khóa Thư viện.
    pub fn open(library_dir: &Path) -> Result<Db, StoreError> {
        Self::open_with(library_dir, MIGRATIONS)
    }

    fn open_with(library_dir: &Path, migrations: &[&str]) -> Result<Db, StoreError> {
        let mut conn = connect(library_dir, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        let version = supported_version(&conn, migrations)?;
        if version < migrations.len() {
            let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
            migrate(&tx, version, migrations)?;
            tx.commit().map_err(StoreError::Migration)?;
        }
        Ok(Db { conn })
    }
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
        tx.execute_batch(sql).map_err(StoreError::Migration)?;
    }
    tx.pragma_update(None, "user_version", migrations.len() as u32).map_err(StoreError::Migration)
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
