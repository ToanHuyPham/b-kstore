//! Bảng `settings`: mỗi key một giá trị JSON.

use rusqlite::{Connection, OptionalExtension};

/// Giá trị JSON đã lưu của `key`, nếu có.
pub fn get(c: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    c.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0)).optional()
}

pub fn set(c: &Connection, key: &str, json: &str) -> rusqlite::Result<()> {
    c.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        [key, json],
    )?;
    Ok(())
}
