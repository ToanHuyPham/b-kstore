//! Đường phát MP3, MP4 cho khung web không phát được từ `bookdoc://` (WebKitGTK trên Linux).
//!
//! Chỉ nghe ở 127.0.0.1 nên không máy nào khác tới được, cổng do hệ điều hành chọn, và chỉ mở khi người dùng nghe hay thêm
//! âm thanh, video. Địa chỉ có một đoạn ngẫu nhiên đổi mỗi lần chạy app: chương trình khác trên máy không biết đoạn đó thì
//! không đọc được gì. Chỉ trả âm thanh và video, từng đoạn một nên không nạp cả file vào bộ nhớ.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use super::bookdoc::{Found, Original, Resource, range_of, resource};
use crate::files;

/// Trình phát mở vài kết nối một lúc khi tua. Nhiều hơn thế này thì không phải trình phát của app.
const MAX_OPEN: usize = 16;
/// Phần đầu của request dài hơn vậy thì bỏ.
const MAX_HEAD: u64 = 16 * 1024;
const CHUNK: u64 = 256 * 1024;

/// Mở máy chủ, trả về gốc địa chỉ, ví dụ `http://127.0.0.1:41234/{đoạn ngẫu nhiên}/`. Sau gốc là đúng phần đường dẫn của
/// `bookdoc://`: `original/{revision_id}` hay `import/{item_id}`.
pub fn start(find: impl Fn(Resource) -> Option<Found> + Send + Sync + 'static) -> std::io::Result<String> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let host = listener.local_addr()?.to_string();
    let key = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    let base = format!("http://{host}/{key}/");
    let prefix = format!("/{key}");
    let (find, open) = (Arc::new(find), Arc::new(AtomicUsize::new(0)));
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            if open.fetch_add(1, Ordering::Relaxed) >= MAX_OPEN {
                open.fetch_sub(1, Ordering::Relaxed);
                continue;
            }
            let (find, open, host, prefix) = (Arc::clone(&find), Arc::clone(&open), host.clone(), prefix.clone());
            std::thread::spawn(move || {
                // Trình phát đóng kết nối giữa chừng là chuyện thường khi tua.
                let _ = serve(stream, &host, &prefix, &*find);
                open.fetch_sub(1, Ordering::Relaxed);
            });
        }
    });
    Ok(base)
}

struct Asked {
    path: String,
    range: Option<String>,
}

fn serve(mut stream: TcpStream, host: &str, prefix: &str, find: &dyn Fn(Resource) -> Option<Found>) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    let asked = read_head(&stream, host)?;
    let found = asked.as_ref().and_then(|a| Some((find_media(a.path.strip_prefix(prefix)?, find)?, a.range.as_deref())));
    let Some((file, range)) = found else {
        return stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    };
    let Ok(total) = files::len(&file.path) else {
        return stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    };
    let (status, (start, end)) = match range.map(|r| range_of(r, total)) {
        Some(None) => {
            return write!(
                stream,
                "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{total}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
        }
        Some(Some(part)) => ("206 Partial Content", part),
        None => ("200 OK", (0, total.saturating_sub(1))),
    };
    let len = if total == 0 { 0 } else { end - start + 1 };
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: {}\r\nContent-Length: {len}\r\nAccept-Ranges: bytes\r\n",
        file.mime
    )?;
    if range.is_some() {
        write!(stream, "Content-Range: bytes {start}-{end}/{total}\r\n")?;
    }
    stream.write_all(b"X-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n")?;
    let mut sent = 0;
    while sent < len {
        let part = files::read_range(&file.path, start + sent, CHUNK.min(len - sent)).map_err(std::io::Error::other)?;
        if part.is_empty() {
            break;
        }
        stream.write_all(&part)?;
        sent += part.len() as u64;
    }
    Ok(())
}

/// Đọc phần đầu của request. `None` khi không phải GET, sai dạng, hay `Host` không phải địa chỉ này: trang web lạ trỏ
/// tên miền của nó về 127.0.0.1 thì `Host` vẫn là tên miền đó.
fn read_head(stream: &TcpStream, host: &str) -> std::io::Result<Option<Asked>> {
    let mut lines = BufReader::new(stream.take(MAX_HEAD)).lines();
    let first = lines.next().transpose()?.unwrap_or_default();
    let mut words = first.split(' ');
    let (method, path) = (words.next(), words.next().unwrap_or_default().to_owned());
    let (mut range, mut right_host) = (None, false);
    for line in lines {
        let line = line?;
        if line.is_empty() {
            return Ok((method == Some("GET") && right_host).then_some(Asked { path, range }));
        }
        let Some((name, value)) = line.split_once(':') else { continue };
        match name.to_ascii_lowercase().as_str() {
            "host" => right_host = value.trim() == host,
            "range" => range = Some(value.trim().to_owned()),
            _ => {}
        }
    }
    Ok(None)
}

/// File âm thanh hay video ở `path`. Thứ khác thì coi như không có.
fn find_media(path: &str, find: &dyn Fn(Resource) -> Option<Found>) -> Option<Original> {
    let wanted = resource(path).filter(|r| matches!(r, Resource::Original(_) | Resource::Import(_)))?;
    match find(wanted)? {
        Found::File(file) if file.mime.starts_with("audio/") || file.mime.starts_with("video/") => Some(file),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Bản 1 là MP3 dài 1.000.000 byte, bản 2 là PDF.
    fn server() -> (tempfile::TempDir, String, Vec<u8>) {
        let dir = tempfile::tempdir().unwrap();
        let bytes: Vec<u8> = (0..1_000_000u32).map(|i| (i % 251) as u8).collect();
        let path = dir.path().join("a");
        std::fs::write(&path, &bytes).unwrap();
        let base = start(move |r| {
            let mime = match r {
                Resource::Original(1) => "audio/mpeg",
                Resource::Original(2) => "application/pdf",
                _ => return None,
            };
            Some(Original { path: path.clone(), mime: mime.into() }.into())
        });
        (dir, base.unwrap(), bytes)
    }

    /// Gửi `path` tới đúng cổng của `base`, trả về phần đầu và nội dung.
    fn ask(base: &str, method: &str, path: &str, host: Option<&str>, range: &str) -> (String, Vec<u8>) {
        let address = base.strip_prefix("http://").unwrap().split('/').next().unwrap();
        let mut stream = TcpStream::connect(address).unwrap();
        write!(stream, "{method} {path} HTTP/1.1\r\nHost: {}\r\n{range}\r\n", host.unwrap_or(address)).unwrap();
        let mut all = Vec::new();
        stream.read_to_end(&mut all).unwrap();
        let end = all.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
        (String::from_utf8(all[..end].to_vec()).unwrap(), all[end + 4..].to_vec())
    }

    #[test]
    fn tra_ca_file_hay_dung_doan_duoc_xin() {
        let (_dir, base, bytes) = server();
        let path = format!("/{}original/1", base.splitn(4, '/').nth(3).unwrap());
        let (head, body) = ask(&base, "GET", &path, None, "");
        assert!(head.starts_with("HTTP/1.1 200 ") && head.contains("Content-Type: audio/mpeg"), "{head}");
        assert_eq!(body, bytes);
        let (head, body) = ask(&base, "GET", &path, None, "Range: bytes=10-\r\n");
        assert!(head.starts_with("HTTP/1.1 206 ") && head.contains("Content-Range: bytes 10-999999/1000000"), "{head}");
        assert_eq!(body, bytes[10..]);
        let (head, body) = ask(&base, "GET", &path, None, "range: bytes=5-9\r\n");
        assert!(head.contains("Content-Length: 5"), "{head}");
        assert_eq!(body, bytes[5..10]);
        assert!(ask(&base, "GET", &path, None, "Range: bytes=2000000-\r\n").0.starts_with("HTTP/1.1 416 "));
    }

    #[test]
    fn khong_dung_dia_chi_thi_khong_doc_duoc_gi() {
        let (_dir, base, _) = server();
        let key = base.splitn(4, '/').nth(3).unwrap();
        let refused = |method: &str, path: &str, host: Option<&str>| {
            let (head, body) = ask(&base, method, path, host, "");
            head.starts_with("HTTP/1.1 404 ") && body.is_empty()
        };
        assert!(refused("GET", "/original/1", None), "thiếu đoạn ngẫu nhiên");
        assert!(refused("GET", &format!("/{}/original/1", "0".repeat(64)), None), "sai đoạn ngẫu nhiên");
        assert!(refused("GET", &format!("/{key}original/1"), Some("trang-la.example")), "tên miền lạ trỏ về máy này");
        assert!(refused("POST", &format!("/{key}original/1"), None));
        assert!(refused("GET", &format!("/{key}original/2"), None), "chỉ âm thanh và video");
        assert!(refused("GET", &format!("/{key}view/1/index.html"), None));
        assert!(refused("GET", &format!("/{key}original/9"), None));
    }
}
