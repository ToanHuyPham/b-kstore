//! Protocol `bookdoc://`: giao diện nạp File gốc, Bản đọc và ảnh bìa qua địa chỉ nội bộ. File đọc từng đoạn theo Range.
//! Trên Windows, WebView2 thấy địa chỉ này dưới dạng `http://bookdoc.localhost/original/{revision_id}`
//! và `http://bookdoc.localhost/cover/{book_id}`. Trên Linux, WebKitGTK thấy đúng `bookdoc://localhost/original/{revision_id}`.

use std::path::PathBuf;

use tauri::http::{HeaderValue, Method, Request, Response, StatusCode, header};

use super::ApiError;
use crate::{files, services};

/// Thứ được xin qua `bookdoc://`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Resource {
    /// `/original/{revision_id}`: File gốc của một bản.
    Original(i64),
    /// `/cover/{book_id}`: ảnh bìa của một Sách.
    Cover(i64),
    /// `/import/{item_id}`: file đang thêm, nằm trong `tmp/`, để giao diện tạo Bản đọc.
    Import(uuid::Uuid),
    /// `/import/{item_id}/layout`: bản PDF Office vừa tạo cho file đang thêm.
    ImportLayout(uuid::Uuid),
    /// `/layout/{revision_id}`: bản PDF do Office tạo.
    Layout(i64),
    /// `/view/{revision_id}/index.html`: Bản đọc của .md, .txt, .html, .docx, .epub, là HTML đã lọc.
    View(i64),
    /// `/draft/{session_id}/{địa chỉ}`: ảnh của bài đang viết. Địa chỉ như viết trong bài, mã hóa thành một đoạn.
    Draft(uuid::Uuid, String),
    /// `/view/{revision_id}/{path}`: ảnh nằm trong .zip, .docx, .epub của Tài liệu.
    Attached(i64, String),
}

/// Thứ tìm được cho một `Resource`.
pub enum Found {
    File(Original),
    /// Cả nội dung đã nằm trong bộ nhớ, kèm kiểu MIME.
    Bytes(&'static str, Vec<u8>),
    Failed(ApiError),
}

impl From<Original> for Found {
    fn from(o: Original) -> Self {
        Found::File(o)
    }
}

/// File trên đĩa mà `find` tìm ra cho một `Resource`.
pub struct Original {
    pub path: PathBuf,
    pub mime: String,
}

/// Mỗi lần trả tối đa 8 MiB. Xin nhiều hơn thì nhận một phần, `Content-Range` cho biết phần nào.
pub const MAX_RANGE: u64 = 8 * 1024 * 1024;

/// Request không có Range (ví dụ `<img>`) chỉ được trả cả file khi file không quá 32 MiB.
/// File lớn hơn phải đọc từng đoạn. Nhờ vậy không request nào nạp cả file 300 MB vào bộ nhớ.
pub const MAX_WHOLE: u64 = 32 * 1024 * 1024;

/// Trả lời một request tới `bookdoc://`.
pub fn respond<F: Into<Found>>(
    req: &Request<Vec<u8>>,
    app_origin: &str,
    find: impl Fn(Resource) -> Option<F>,
) -> Response<Vec<u8>> {
    let mut res = match *req.method() {
        Method::GET => serve(req, &find).unwrap_or_else(Failure::into_response),
        Method::OPTIONS => Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET")
            .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range")
            .body(Vec::new())
            .expect("header hợp lệ"),
        _ => {
            let mut res = Failure::new(StatusCode::METHOD_NOT_ALLOWED, ApiError::method_not_allowed(req.method().as_str()))
                .into_response();
            res.headers_mut().insert(header::ALLOW, HeaderValue::from_static("GET, OPTIONS"));
            res
        }
    };
    let h = res.headers_mut();
    // File gốc là nội dung lạ: không cho trình duyệt đoán lại loại file, và nếu bị mở thẳng
    // (ví dụ SVG) thì chạy trong sandbox, không có script.
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("sandbox"));
    allow_app_origin(&mut res, req, app_origin);
    res
}

/// Origin mà WebView gửi kèm request từ trang `url`. Trên Linux trang của app là `tauri://localhost`: crate `url` coi scheme
/// lạ là không có origin và viết "null", trùng với origin của iframe sandbox, nên phải tự ghép.
pub fn origin_of(url: &tauri::Url) -> String {
    match (url.origin().is_tuple(), url.host_str()) {
        (true, _) | (_, None) => url.origin().ascii_serialization(),
        (false, Some(host)) => format!("{}://{host}", url.scheme()),
    }
}

/// Chỉ cửa sổ app (origin `app_origin`) đọc được nội dung và header `Content-Range` bằng `fetch`.
/// Khung đọc là iframe sandbox, origin "null", nên không đọc được bằng `fetch`. Nó vẫn tải được qua
/// `<img>` hay `<video>`; chặn việc đó là CSP của Khung đọc (`frameHtml.ts`): chỉ ảnh của chính Tài liệu đang mở.
fn allow_app_origin(res: &mut Response<Vec<u8>>, req: &Request<Vec<u8>>, app_origin: &str) {
    let h = res.headers_mut();
    h.insert(header::VARY, HeaderValue::from_static("Origin"));
    let from_app = req.headers().get(header::ORIGIN).is_some_and(|o| o.as_bytes() == app_origin.as_bytes());
    if let (true, Ok(origin)) = (from_app, HeaderValue::from_str(app_origin)) {
        h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        h.insert(header::ACCESS_CONTROL_EXPOSE_HEADERS, HeaderValue::from_static("Content-Range, Accept-Ranges"));
    }
}

fn serve<F: Into<Found>>(
    req: &Request<Vec<u8>>,
    find: &impl Fn(Resource) -> Option<F>,
) -> Result<Response<Vec<u8>>, Failure> {
    let not_found = || Failure::new(StatusCode::NOT_FOUND, ApiError::bookdoc_not_found(req.uri().path()));
    let resource = resource(req.uri().path()).ok_or_else(not_found)?;
    let original = match find(resource.clone()).ok_or_else(not_found)?.into() {
        Found::File(original) => original,
        // Bản đọc và ảnh trong .zip luôn trả cả bản.
        Found::Bytes(mime, body) => {
            return Ok(Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime)
                .header(header::CONTENT_LENGTH, body.len())
                .body(body)
                .expect("header hợp lệ"));
        }
        Found::Failed(error) => return Err(Failure::new(StatusCode::INTERNAL_SERVER_ERROR, error)),
    };
    let read_failed = |e| Failure::from_read_error(&resource, e);
    let total = files::len(&original.path).map_err(read_failed)?;
    let headers = Response::builder()
        .header(header::CONTENT_TYPE, &original.mime)
        .header(header::ACCEPT_RANGES, "bytes");
    let range = match req.headers().get(header::RANGE) {
        Some(value) => value.to_str().unwrap_or(""),
        None if total <= MAX_WHOLE => {
            let body = files::read_range(&original.path, 0, total).map_err(read_failed)?;
            return Ok(headers
                .status(StatusCode::OK)
                .header(header::CONTENT_LENGTH, body.len())
                .body(body)
                .expect("header hợp lệ"));
        }
        None => return Err(Failure::range_invalid("", total)),
    };
    let (start, end) = parse_range(range, total).ok_or_else(|| Failure::range_invalid(range, total))?;
    let body = files::read_range(&original.path, start, end - start + 1).map_err(read_failed)?;
    Ok(headers
        .status(StatusCode::PARTIAL_CONTENT)
        .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{total}"))
        .header(header::CONTENT_LENGTH, body.len())
        .body(body)
        .expect("header hợp lệ"))
}

/// Thứ được xin, từ đường dẫn `/original/{revision_id}`, `/view/{revision_id}/index.html`,
/// `/view/{revision_id}/{path}`, `/cover/{book_id}`,
/// `/draft/{session_id}/{địa chỉ}`, `/layout/{revision_id}`, `/import/{item_id}` hoặc `/import/{item_id}/layout`.
pub(super) fn resource(path: &str) -> Option<Resource> {
    let id = |rest: &str| digits(rest).and_then(|n| i64::try_from(n).ok());
    if let Some(rest) = path.strip_prefix("/original/") {
        id(rest).map(Resource::Original)
    } else if let Some(rest) = path.strip_prefix("/view/") {
        let (revision_id, path) = rest.split_once('/')?;
        let revision_id = id(revision_id)?;
        if path == "index.html" {
            return Some(Resource::View(revision_id));
        }
        let path = percent_encoding::percent_decode_str(path).decode_utf8().ok()?;
        Some(Resource::Attached(revision_id, path.into_owned()))
    } else if let Some(rest) = path.strip_prefix("/draft/") {
        let (id, address) = rest.split_once('/')?;
        let address = percent_encoding::percent_decode_str(address).decode_utf8().ok()?;
        Some(Resource::Draft(app_uuid(id)?, address.into_owned()))
    } else if let Some(rest) = path.strip_prefix("/import/") {
        let (id, layout) = rest.strip_suffix("/layout").map_or((rest, false), |id| (id, true));
        let id = app_uuid(id)?;
        Some(if layout { Resource::ImportLayout(id) } else { Resource::Import(id) })
    } else if let Some(rest) = path.strip_prefix("/layout/") {
        id(rest).map(Resource::Layout)
    } else {
        id(path.strip_prefix("/cover/")?).map(Resource::Cover)
    }
}

/// Mã app cấp ra. Chỉ nhận dạng có gạch nối, chữ thường.
fn app_uuid(id: &str) -> Option<uuid::Uuid> {
    uuid::Uuid::try_parse(id).ok().filter(|u| u.hyphenated().to_string() == id)
}

/// Số viết bằng chữ số thập phân, không dấu, không khoảng trắng.
fn digits(s: &str) -> Option<u64> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse().ok()
}

/// Request không trả được: mã HTTP, kèm lỗi dạng `{code, message, details}` làm nội dung.
struct Failure {
    status: StatusCode,
    content_range: Option<String>,
    error: ApiError,
}

impl Failure {
    fn new(status: StatusCode, error: ApiError) -> Self {
        Failure { status, content_range: None, error }
    }

    /// Lỗi khi đọc file của `resource`: file mất là `ORIGINAL_DAMAGED`, lỗi khác là `IO_ERROR`.
    fn from_read_error(resource: &Resource, e: files::FileError) -> Self {
        if e.is_not_found() {
            let error = match *resource {
                Resource::Original(revision_id) => ApiError::original_missing(revision_id),
                Resource::Cover(book_id) => ApiError::cover_missing(book_id),
                Resource::Layout(revision_id) => ApiError::original_missing(revision_id),
                Resource::Draft(..) => ApiError::bookdoc_not_found("/draft/"),
                Resource::Import(_) | Resource::ImportLayout(_) => ApiError::bookdoc_not_found("/import/"),
                Resource::View(revision_id) | Resource::Attached(revision_id, _) => ApiError::original_missing(revision_id),
            };
            Failure::new(StatusCode::NOT_FOUND, error)
        } else {
            Failure::new(StatusCode::INTERNAL_SERVER_ERROR, services::Error::from(e).into())
        }
    }

    /// 416 kèm độ dài file, để bên gọi biết xin lại đoạn nào. `range` rỗng là request không có Range
    /// mà file quá `MAX_WHOLE`.
    fn range_invalid(range: &str, total: u64) -> Self {
        Failure {
            status: StatusCode::RANGE_NOT_SATISFIABLE,
            content_range: Some(format!("bytes */{total}")),
            error: ApiError::range_invalid(range, total),
        }
    }

    fn into_response(self) -> Response<Vec<u8>> {
        let body = serde_json::to_vec(&self.error).expect("ApiError luôn đổi được ra JSON");
        let mut res = Response::builder()
            .status(self.status)
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::CONTENT_LENGTH, body.len());
        if let Some(cr) = self.content_range {
            res = res.header(header::CONTENT_RANGE, cr);
        }
        res.body(body).expect("header hợp lệ")
    }
}

/// Đọc header `Range` dạng `bytes=a-b`, `bytes=a-` hoặc `bytes=-n` (n byte cuối) với file dài `total`.
/// Trả về đoạn `[start, end]` tính cả hai đầu, đã cắt theo cuối file.
/// `None` khi sai dạng, có nhiều đoạn, hoặc đoạn nằm ngoài file. RFC 9110 cho phép bỏ qua Range sai dạng
/// rồi trả cả file; ở đây báo 416 thay vào, để không bao giờ phải nạp cả file lớn.
pub(super) fn range_of(value: &str, total: u64) -> Option<(u64, u64)> {
    let (first, last) = value.trim().strip_prefix("bytes=")?.split_once('-')?;
    let (start, end) = match (first.is_empty(), last.is_empty()) {
        (false, false) => (digits(first)?, digits(last)?),
        (false, true) => (digits(first)?, u64::MAX),
        (true, false) => {
            let n = digits(last)?;
            if n == 0 {
                return None;
            }
            (total.saturating_sub(n), u64::MAX)
        }
        (true, true) => return None,
    };
    if start > end || start >= total {
        return None;
    }
    Some((start, end.min(total - 1)))
}

/// Như `range_of`, nhưng mỗi lần không quá `MAX_RANGE`.
fn parse_range(value: &str, total: u64) -> Option<(u64, u64)> {
    range_of(value, total).map(|(start, end)| (start, end.min(start + MAX_RANGE - 1)))
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use tauri::http::{Request, StatusCode, header};

    use super::*;

    const APP: &str = "http://tauri.localhost";

    /// File mẫu `len` byte, byte thứ i có giá trị i % 251, nằm trong %TEMP%.
    fn sample(len: usize) -> tempfile::NamedTempFile {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        let bytes: Vec<u8> = (0..len).map(|i| (i % 251) as u8).collect();
        f.write_all(&bytes).unwrap();
        f
    }

    fn get(uri: &str, range: Option<&str>) -> Request<Vec<u8>> {
        let mut b = Request::get(uri).header(header::ORIGIN, APP);
        if let Some(r) = range {
            b = b.header(header::RANGE, r);
        }
        b.body(Vec::new()).unwrap()
    }

    /// Chỉ có bản 7, là file `f`.
    fn only_7(f: &tempfile::NamedTempFile) -> impl Fn(Resource) -> Option<Original> + '_ {
        move |r| (r == Resource::Original(7)).then(|| Original { path: f.path().to_owned(), mime: "application/pdf".into() })
    }

    fn header_of(res: &Response<Vec<u8>>, name: header::HeaderName) -> &str {
        res.headers().get(name).map(|v| v.to_str().unwrap()).unwrap_or("")
    }

    #[test]
    fn origin_cua_trang_tren_tung_he_dieu_hanh() {
        let origin = |url: &str| origin_of(&url.parse().unwrap());
        assert_eq!(origin("http://tauri.localhost/index.html"), "http://tauri.localhost");
        assert_eq!(origin("http://localhost:1420/"), "http://localhost:1420");
        assert_eq!(origin("tauri://localhost/index.html"), "tauri://localhost");
    }

    #[test]
    fn range_tra_dung_doan_byte() {
        let f = sample(1000);
        let res = respond(&get("http://bookdoc.localhost/original/7", Some("bytes=100-109")), APP, only_7(&f));

        assert_eq!(res.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(res.body(), &[100, 101, 102, 103, 104, 105, 106, 107, 108, 109]);
        assert_eq!(header_of(&res, header::CONTENT_RANGE), "bytes 100-109/1000");
        assert_eq!(header_of(&res, header::CONTENT_LENGTH), "10");
        assert_eq!(header_of(&res, header::CONTENT_TYPE), "application/pdf");
        assert_eq!(header_of(&res, header::ACCEPT_RANGES), "bytes");
    }

    #[test]
    fn range_khong_co_cuoi_thi_doc_toi_het_file() {
        let f = sample(1000);
        let res = respond(&get("http://bookdoc.localhost/original/7", Some("bytes=990-")), APP, only_7(&f));

        assert_eq!(res.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(res.body().len(), 10);
        assert_eq!(header_of(&res, header::CONTENT_RANGE), "bytes 990-999/1000");
    }

    #[test]
    fn moi_lan_tra_khong_qua_gioi_han_mot_doan() {
        let f = sample(MAX_RANGE as usize + 5000);
        let res = respond(&get("http://bookdoc.localhost/original/7", Some("bytes=1000-")), APP, only_7(&f));

        assert_eq!(res.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(res.body().len() as u64, MAX_RANGE);
        assert_eq!(res.body()[0], (1000 % 251) as u8);
        let last = 1000 + MAX_RANGE - 1;
        assert_eq!(header_of(&res, header::CONTENT_RANGE), format!("bytes 1000-{last}/{}", MAX_RANGE + 5000));
    }

    #[test]
    fn range_n_byte_cuoi() {
        let f = sample(1000);
        let res = respond(&get("http://bookdoc.localhost/original/7", Some("bytes=-5")), APP, only_7(&f));

        assert_eq!(res.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(header_of(&res, header::CONTENT_RANGE), "bytes 995-999/1000");
        assert_eq!(res.body(), &[995 % 251, 996 % 251, 997 % 251, 998 % 251, 999 % 251].map(|b: i32| b as u8));
    }

    #[test]
    fn range_vuot_cuoi_file_thi_cat_o_cuoi_file() {
        let f = sample(1000);
        let res = respond(&get("http://bookdoc.localhost/original/7", Some("bytes=900-5000")), APP, only_7(&f));

        assert_eq!(header_of(&res, header::CONTENT_RANGE), "bytes 900-999/1000");
        assert_eq!(res.body().len(), 100);
    }

    /// Lỗi trả về là JSON dạng `{code, message, details}` như mọi lỗi khác của app.
    fn error_of(res: &Response<Vec<u8>>) -> serde_json::Value {
        assert_eq!(header_of(res, header::CONTENT_TYPE), "application/json");
        serde_json::from_slice(res.body()).unwrap()
    }

    #[test]
    fn range_ngoai_file_hoac_sai_dang_thi_416() {
        let f = sample(1000);
        for bad in ["bytes=1000-", "bytes=500-100", "bytes=0-1,5-6", "items=0-5", "bytes=abc-", "bytes=-0", "bytes=-"] {
            let res = respond(&get("http://bookdoc.localhost/original/7", Some(bad)), APP, only_7(&f));

            assert_eq!(res.status(), StatusCode::RANGE_NOT_SATISFIABLE, "{bad}");
            assert_eq!(header_of(&res, header::CONTENT_RANGE), "bytes */1000", "{bad}");
            let e = error_of(&res);
            assert_eq!(e["code"], "VALIDATION_ERROR", "{bad}");
            assert_eq!(e["details"]["range"], bad, "{bad}");
        }
    }

    #[test]
    fn khong_co_range_thi_tra_ca_file_neu_file_nho() {
        let f = sample(1000);
        let res = respond(&get("http://bookdoc.localhost/original/7", None), APP, only_7(&f));

        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(res.body().len(), 1000);
        assert_eq!(res.body()[999], (999 % 251) as u8);
        assert_eq!(header_of(&res, header::ACCEPT_RANGES), "bytes");
        assert_eq!(header_of(&res, header::CONTENT_RANGE), "");
    }

    #[test]
    fn khong_co_range_ma_file_lon_thi_khong_nap_ca_file() {
        let f = sample(MAX_WHOLE as usize + 1);
        let res = respond(&get("http://bookdoc.localhost/original/7", None), APP, only_7(&f));

        assert_eq!(res.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert_eq!(header_of(&res, header::CONTENT_RANGE), format!("bytes */{}", MAX_WHOLE + 1));
        assert_eq!(error_of(&res)["code"], "VALIDATION_ERROR");
    }

    #[test]
    fn noi_dung_khong_chay_duoc_script_khi_mo_thang() {
        let f = sample(10);
        for res in [
            respond(&get("http://bookdoc.localhost/original/7", Some("bytes=0-1")), APP, only_7(&f)),
            respond(&get("http://bookdoc.localhost/original/7", None), APP, only_7(&f)),
            respond(&get("http://bookdoc.localhost/original/8", None), APP, only_7(&f)),
        ] {
            assert_eq!(header_of(&res, header::X_CONTENT_TYPE_OPTIONS), "nosniff");
            assert_eq!(header_of(&res, header::CONTENT_SECURITY_POLICY), "sandbox");
        }
    }

    #[test]
    fn ban_khong_co_hoac_dia_chi_la_thi_404() {
        let f = sample(10);
        for uri in [
            "http://bookdoc.localhost/original/8",
            "http://bookdoc.localhost/original/abc",
            "http://bookdoc.localhost/original/7/x",
            "http://bookdoc.localhost/original/+7",
            "http://bookdoc.localhost/original/",
            "http://bookdoc.localhost/view/7",
            "http://bookdoc.localhost/",
        ] {
            let res = respond(&get(uri, Some("bytes=0-1")), APP, only_7(&f));

            assert_eq!(res.status(), StatusCode::NOT_FOUND, "{uri}");
            assert_eq!(error_of(&res)["code"], "NOT_FOUND", "{uri}");
        }
    }

    #[test]
    fn file_goc_mat_tren_dia_thi_bao_original_damaged() {
        let dir = tempfile::tempdir().unwrap();
        let gone = dir.path().join("ab3f");
        let find = |_| Some(Original { path: gone.clone(), mime: "application/pdf".into() });
        let res = respond(&get("http://bookdoc.localhost/original/7", Some("bytes=0-1")), APP, find);

        assert_eq!(res.status(), StatusCode::NOT_FOUND);
        let e = error_of(&res);
        assert_eq!(e["code"], "ORIGINAL_DAMAGED");
        assert_eq!(e["details"]["revision_id"], 7);
    }

    #[test]
    fn anh_bia_tra_ca_file_theo_book_id() {
        let f = sample(100);
        let find = |r| {
            (r == Resource::Cover(3)).then(|| Original { path: f.path().to_owned(), mime: "image/png".into() })
        };
        let res = respond(&get("http://bookdoc.localhost/cover/3", None), APP, find);
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(res.body().len(), 100);
        assert_eq!(header_of(&res, header::CONTENT_TYPE), "image/png");

        for uri in ["http://bookdoc.localhost/cover/4", "http://bookdoc.localhost/cover/", "http://bookdoc.localhost/cover/x"] {
            assert_eq!(respond(&get(uri, None), APP, find).status(), StatusCode::NOT_FOUND, "{uri}");
        }
    }

    #[test]
    fn ban_doc_tra_ca_html_va_bao_loi_khi_file_goc_hong() {
        let find = |r| match r {
            Resource::View(7) => Some(Found::Bytes("text/html; charset=utf-8", "<p>Học</p>".into())),
            Resource::View(8) => Some(Found::Failed(services::Error::OriginalDamaged(8).into())),
            _ => None,
        };
        let res = respond(&get("http://bookdoc.localhost/view/7/index.html", None), APP, find);
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(header_of(&res, header::CONTENT_TYPE), "text/html; charset=utf-8");
        assert_eq!(header_of(&res, header::CONTENT_SECURITY_POLICY), "sandbox");
        assert_eq!(res.body(), "<p>Học</p>".as_bytes());

        let res = respond(&get("http://bookdoc.localhost/view/8/index.html", None), APP, find);
        assert_eq!(res.status(), StatusCode::INTERNAL_SERVER_ERROR);
        assert!(String::from_utf8_lossy(res.body()).contains("ORIGINAL_DAMAGED"));

        for path in ["/view/7", "/view/7/", "/view/7/../8/index.html", "/view/x/index.html", "/view/9/index.html"] {
            let res = respond(&get(&format!("http://bookdoc.localhost{path}"), None), APP, find);
            assert_eq!(res.status(), StatusCode::NOT_FOUND, "{path}");
        }
    }

    #[test]
    fn file_dang_them_doc_theo_item_id() {
        let f = sample(100);
        let id = uuid::Uuid::new_v4();
        let find = |r| {
            (r == Resource::Import(id)).then(|| Original { path: f.path().to_owned(), mime: "application/pdf".into() })
        };
        let res = respond(&get(&format!("http://bookdoc.localhost/import/{id}"), Some("bytes=0-9")), APP, find);
        assert_eq!(res.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(res.body().len(), 10);

        let other = uuid::Uuid::new_v4();
        let simple = id.simple().to_string();
        for uri in [format!("http://bookdoc.localhost/import/{other}"), format!("http://bookdoc.localhost/import/{simple}"), "http://bookdoc.localhost/import/../original/7".into()] {
            assert_eq!(respond(&get(&uri, None), APP, find).status(), StatusCode::NOT_FOUND, "{uri}");
        }
    }

    #[test]
    fn anh_cua_bai_dang_viet_theo_ma_lan_sua() {
        let id = uuid::Uuid::new_v4();
        let find = |r| (r == Resource::Draft(id, "ảnh/a b.png".into())).then(|| Found::Bytes("image/png", vec![1, 2]));
        let res = respond(&get(&format!("http://bookdoc.localhost/draft/{id}/%E1%BA%A3nh%2Fa%20b.png"), None), APP, find);
        assert_eq!((res.status(), header_of(&res, header::CONTENT_TYPE)), (StatusCode::OK, "image/png"));
        assert_eq!(res.body(), &[1, 2]);

        for path in [format!("{id}"), format!("{id}/"), format!("{id}/khac.png"), "x/a.png".into(), "../original/7".into()] {
            let res = respond(&get(&format!("http://bookdoc.localhost/draft/{path}"), None), APP, find);
            assert_eq!(res.status(), StatusCode::NOT_FOUND, "{path}");
        }
    }

    #[test]
    fn anh_bia_mat_tren_dia_thi_bao_original_damaged() {
        let dir = tempfile::tempdir().unwrap();
        let gone = dir.path().join("ab3f");
        let find = |_| Some(Original { path: gone.clone(), mime: "image/png".into() });
        let res = respond(&get("http://bookdoc.localhost/cover/3", None), APP, find);

        assert_eq!(res.status(), StatusCode::NOT_FOUND);
        let e = error_of(&res);
        assert_eq!(e["code"], "ORIGINAL_DAMAGED");
        assert_eq!(e["details"]["book_id"], 3);
    }

    fn request(method: &str, origin: &str) -> Request<Vec<u8>> {
        Request::builder()
            .method(method)
            .uri("http://bookdoc.localhost/original/7")
            .header(header::ORIGIN, origin)
            .header(header::RANGE, "bytes=0-1")
            .body(Vec::new())
            .unwrap()
    }

    #[test]
    fn cua_so_app_doc_duoc_header_cua_range() {
        let f = sample(10);
        for res in [
            respond(&request("GET", APP), APP, only_7(&f)),
            respond(&get("http://bookdoc.localhost/original/8", None), APP, only_7(&f)),
        ] {
            assert_eq!(header_of(&res, header::ACCESS_CONTROL_ALLOW_ORIGIN), APP);
            assert_eq!(header_of(&res, header::ACCESS_CONTROL_EXPOSE_HEADERS), "Content-Range, Accept-Ranges");
            assert_eq!(header_of(&res, header::VARY), "Origin");
        }
    }

    #[test]
    fn origin_khac_khong_duoc_mo_cors() {
        let f = sample(10);
        // Khung đọc là iframe sandbox nên origin của nó là "null".
        for origin in ["null", "http://localhost:1420", "http://evil.localhost"] {
            let res = respond(&request("GET", origin), APP, only_7(&f));
            assert_eq!(header_of(&res, header::ACCESS_CONTROL_ALLOW_ORIGIN), "", "{origin}");
        }
    }

    #[test]
    fn preflight_cho_phep_gui_range() {
        let f = sample(10);
        let res = respond(&request("OPTIONS", APP), APP, only_7(&f));

        assert_eq!(res.status(), StatusCode::NO_CONTENT);
        assert!(res.body().is_empty());
        assert_eq!(header_of(&res, header::ACCESS_CONTROL_ALLOW_ORIGIN), APP);
        assert_eq!(header_of(&res, header::ACCESS_CONTROL_ALLOW_METHODS), "GET");
        assert_eq!(header_of(&res, header::ACCESS_CONTROL_ALLOW_HEADERS), "Range");
    }

    #[test]
    fn chi_nhan_get() {
        let f = sample(10);
        for method in ["POST", "PUT", "DELETE"] {
            let res = respond(&request(method, APP), APP, only_7(&f));

            assert_eq!(res.status(), StatusCode::METHOD_NOT_ALLOWED, "{method}");
            assert_eq!(header_of(&res, header::ALLOW), "GET, OPTIONS", "{method}");
            assert_eq!(error_of(&res)["code"], "VALIDATION_ERROR", "{method}");
        }
    }

    #[test]
    fn anh_trong_zip_xin_theo_duong_dan_co_dau() {
        let find = |r| (r == Resource::Attached(7, "Hình/Sơ đồ.png".into())).then(|| Found::Bytes("image/png", vec![1, 2]));
        let res = respond(&get("http://bookdoc.localhost/view/7/H%C3%ACnh/S%C6%A1%20%C4%91%E1%BB%93.png", None), APP, find);
        assert_eq!((res.status(), header_of(&res, header::CONTENT_TYPE)), (StatusCode::OK, "image/png"));
        assert_eq!(res.body(), &[1, 2]);
        for uri in ["http://bookdoc.localhost/view/8/H%C3%ACnh/a.png", "http://bookdoc.localhost/view/x/a.png", "http://bookdoc.localhost/view/7"] {
            let missing = respond(&get(uri, None), APP, |_| None::<Found>);
            assert_eq!(missing.status(), StatusCode::NOT_FOUND, "{uri}");
        }
    }
}
