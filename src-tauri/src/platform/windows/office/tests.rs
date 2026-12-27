//! Test với Word, Excel, PowerPoint thật nên không chạy trong `cargo test` thường. Cách chạy:
//! `cargo test office -- --ignored`
//!
//! Test có mở cửa sổ Office để đóng vai người dùng. Nó chỉ đóng file mẫu do nó mở.

use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::thread::sleep;
use std::time::{Duration, Instant};

use tempfile::TempDir;

use super::{ComOffice, Job, by_com, close, collection, copy_file, image, prog_id, quit, window_class};
use crate::platform::windows::com::{Apartment, Limit, Obj};
use crate::platform::windows::process::{self, Process};
use crate::platform::{OfficeApp, OfficeError, OfficeFormat, OfficePdf};

const ENOUGH: Duration = Duration::from_secs(60);

/// Không kiểm máy in trước, để những test Excel không cần PDF vẫn chạy được trên máy không có máy in.
fn office() -> ComOffice {
    ComOffice { needs_printer: false, ..Default::default() }
}

fn sample(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/mau-office").join(name)
}

/// Chữ trong bản PDF, bỏ mọi khoảng trắng vì PDF ngắt chữ tùy ý.
fn text_of(pdf: &Path) -> String {
    pdf_extract::extract_text(pdf).unwrap().split_whitespace().collect()
}

/// Chuyển file mẫu `name` ra PDF, trả về chữ trong PDF.
fn converted(name: &str, format: OfficeFormat) -> String {
    converted_file(&sample(name), format)
}

fn converted_file(source: &Path, format: OfficeFormat) -> String {
    let dir = TempDir::new().unwrap();
    let pdf = dir.path().join("layout.pdf");
    office().export_pdf(source, format, &pdf, ENOUGH).unwrap();
    text_of(&pdf)
}

/// Test cùng một app chạy lần lượt, vì chúng đếm tiến trình của app đó. Ba app thì chạy song song.
fn alone(app: OfficeApp) -> MutexGuard<'static, ()> {
    static TURNS: [Mutex<()>; 3] = [const { Mutex::new(()) }; 3];
    TURNS[app as usize].lock().unwrap_or_else(PoisonError::into_inner)
}

/// Chờ `check` đúng, tối đa `seconds` giây.
fn wait_for(seconds: u64, what: &str, mut check: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(seconds);
    while !check() {
        assert!(Instant::now() < end, "chờ {seconds} giây mà không thấy: {what}");
        sleep(Duration::from_millis(100));
    }
}

/// Tiến trình của `app` được mở qua COM, không tính Office do người dùng mở.
fn com_pids(app: OfficeApp) -> Vec<u32> {
    let all = process::list().unwrap();
    all.iter().filter(|p| p.is(image(app)) && by_com(p, &all)).map(|p| p.pid).collect()
}

/// Tiến trình cũ hơn được phép mất đi: Word cần vài giây mới thoát hẳn sau lần chạy trước.
fn no_new_process(app: OfficeApp, before: &[u32]) -> bool {
    com_pids(app).iter().all(|pid| before.contains(pid))
}

/// Người dùng mở một file mẫu bằng chính app Office, như khi bấm đúp trong Explorer.
struct UserFile {
    app: OfficeApp,
    path: PathBuf,
    _dir: TempDir,
}

impl UserFile {
    fn open(name: &str, format: OfficeFormat) -> Self {
        let file = Self::start_opening(name, format);
        wait_for(20, "cửa sổ file của người dùng", || file.is_showing());
        file
    }

    fn start_opening(name: &str, format: OfficeFormat) -> Self {
        let app = format.app();
        let dir = TempDir::with_prefix("nguoi-dung-").unwrap();
        // Tên thư mục tạm là duy nhất, dùng luôn làm tên file để nhận ra cửa sổ.
        let path = dir.path().join(dir.path().file_name().unwrap()).with_extension(format.extension());
        std::fs::copy(sample(name), &path).unwrap();
        let exe = windows_registry::LOCAL_MACHINE
            .open(format!(r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{}", image(app)))
            .and_then(|key| key.get_string(""))
            .unwrap();
        #[expect(clippy::zombie_processes, reason = "Office chạy độc lập, test đóng nó bằng nút X")]
        Command::new(exe).arg(&path).stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap();
        UserFile { app, path, _dir: dir }
    }

    fn windows(&self) -> Vec<process::Window> {
        let stem = self.path.file_stem().unwrap().to_str().unwrap();
        visible_windows(self.app).into_iter().filter(|w| w.title.contains(stem)).collect()
    }

    fn is_showing(&self) -> bool {
        !self.windows().is_empty()
    }

    fn with_document<T>(&self, act: impl FnOnce(&Obj) -> windows::core::Result<T>) -> T {
        let _com = Apartment::enter().unwrap();
        act(&Obj::open_file(&self.path, &Limit::for_time(Duration::from_secs(10))).unwrap()).unwrap()
    }

    /// Như `with_document` cho Word, nối qua cửa sổ. File mở vào Word ẩn thì không nối được theo đường dẫn.
    fn with_word_window(&self, act: impl FnOnce(&Obj) -> windows::core::Result<()>) {
        let _com = Apartment::enter().unwrap();
        let pane = self.windows()[0].child(&["_WwF", "_WwB", "_WwG"]).unwrap();
        let window = Obj::behind_window(pane, &Limit::for_time(Duration::from_secs(10))).unwrap();
        act(&window.get_obj("Document").unwrap()).unwrap()
    }
}

impl Drop for UserFile {
    /// Chỉ đóng file mẫu, không đụng tới file thật bạn đang mở. Bấm X một file thì Excel đóng luôn các file
    /// khác cùng tiến trình, nên chỉ bấm X khi đó là cửa sổ duy nhất, còn không thì đóng riêng file này qua COM.
    fn drop(&mut self) {
        let windows = self.windows();
        let shared = visible_windows(self.app).iter().any(|w| {
            windows.iter().any(|mine| mine.pid == w.pid) && !windows.iter().any(|mine| mine.title == w.title)
        });
        if shared {
            self.with_document(|doc| close(self.app, doc));
        } else {
            windows.iter().for_each(process::Window::close);
        }
        let end = Instant::now() + Duration::from_secs(10);
        while self.is_showing() {
            if Instant::now() > end {
                return eprintln!("Chưa đóng được {}", self.path.display());
            }
            sleep(Duration::from_millis(100));
        }
    }
}

fn visible_windows(app: OfficeApp) -> Vec<process::Window> {
    process::windows_of_class(window_class(app)).into_iter().filter(|w| w.visible).collect()
}

const PACKAGE: &str = "http://schemas.openxmlformats.org/package/2006";
const RELS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

const MAIN: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

/// Cửa sổ của bản chép do lần chạy test này tạo ra, kể cả đang ẩn.
fn copy_windows(app: OfficeApp) -> Vec<process::Window> {
    let ours = format!("bokstorage-{}-", std::process::id());
    process::windows_of_class(window_class(app)).into_iter().filter(|w| w.title.contains(&ours)).collect()
}

/// Ghép một file Office tối thiểu từ các phần XML `(tên, loại, nội dung)`. `xml[0]` là phần chính.
fn write_package(path: &Path, xml: &[(&str, &str, String)], other: &[Part]) {
    let types: String = xml
        .iter()
        .map(|(name, content_type, _)| {
            format!(r#"<Override PartName="/{name}" ContentType="application/vnd.openxmlformats-officedocument.{content_type}+xml"/>"#)
        })
        .collect();
    let types = format!(
        r#"<Types xmlns="{PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>{types}</Types>"#
    );
    let mut parts = vec![
        ("[Content_Types].xml".to_owned(), types.into_bytes()),
        relationships("_rels/.rels", "officeDocument", xml[0].0),
    ];
    parts.extend(xml.iter().map(|(name, _, content)| ((*name).to_owned(), content.clone().into_bytes())));
    parts.extend_from_slice(other);
    write_parts(path, &parts);
}

/// Phần .rels có một liên kết `rId1` tới `target`.
fn relationships(name: &str, kind: &str, target: &str) -> Part {
    let xml = format!(
        r#"<Relationships xmlns="{PACKAGE}/relationships"><Relationship Id="rId1" Type="{RELS}/{kind}" Target="{target}"/></Relationships>"#
    );
    (name.to_owned(), xml.into_bytes())
}

/// File .docx có phần thân `body` (WordprocessingML).
fn write_docx(path: &Path, body: &str) {
    let document = format!(
        r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}</w:body></w:document>"#
    );
    write_package(path, &[("word/document.xml", "wordprocessingml.document.main", document)], &[]);
}

#[test]
#[ignore = "cần Word"]
fn word_docx_ra_pdf() {
    let _turn = alone(OfficeApp::Word);
    assert_eq!(converted("word.docx", OfficeFormat::Docx), "QuyểnsáchmẫuWord");
}

#[test]
#[ignore = "cần Word"]
fn word_doc_ra_pdf() {
    let _turn = alone(OfficeApp::Word);
    assert_eq!(converted("word.doc", OfficeFormat::Doc), "QuyểnsáchmẫuWord");
}

#[test]
#[ignore = "cần Excel và một máy in, kể cả Microsoft Print to PDF"]
fn excel_xlsx_ra_pdf() {
    let _turn = alone(OfficeApp::Excel);
    assert_eq!(converted("excel.xlsx", OfficeFormat::Xlsx), "QuyểnsáchmẫuExcel");
}

#[test]
#[ignore = "cần Excel và một máy in, kể cả Microsoft Print to PDF"]
fn excel_xls_ra_pdf() {
    let _turn = alone(OfficeApp::Excel);
    assert_eq!(converted("excel.xls", OfficeFormat::Xls), "QuyểnsáchmẫuExcel");
}

#[test]
#[ignore = "cần PowerPoint"]
fn powerpoint_pptx_ra_pdf() {
    let _turn = alone(OfficeApp::PowerPoint);
    assert_eq!(converted("powerpoint.pptx", OfficeFormat::Pptx), "QuyểnsáchmẫuPowerPoint");
}

#[test]
#[ignore = "cần PowerPoint"]
fn powerpoint_ppt_ra_pdf() {
    let _turn = alone(OfficeApp::PowerPoint);
    assert_eq!(converted("powerpoint.ppt", OfficeFormat::Ppt), "QuyểnsáchmẫuPowerPoint");
}

// Macro trong macro.doc và macro.xls chèn chữ "MACRO DA CHAY" ngay khi file được mở.

#[test]
#[ignore = "cần Word"]
fn word_khong_chay_macro() {
    let _turn = alone(OfficeApp::Word);
    assert_eq!(converted("macro.doc", OfficeFormat::Doc), "Noidungcomacro");
}

#[test]
#[ignore = "cần Excel và một máy in, kể cả Microsoft Print to PDF"]
fn excel_khong_chay_macro() {
    let _turn = alone(OfficeApp::Excel);
    assert_eq!(converted("macro.xls", OfficeFormat::Xls), "Noidungcomacro");
}

#[test]
#[ignore = "cần Word"]
fn word_khong_cap_nhat_link_ngoai() {
    let _turn = alone(OfficeApp::Word);
    let dir = TempDir::new().unwrap();
    let file = dir.path().join("co-link.docx");
    let target = sample("word.docx").to_string_lossy().replace('/', "\\").replace('\\', "\\\\");
    write_docx(
        &file,
        &format!(
            r#"<w:p><w:fldSimple w:instr=" LINK Word.Document.12 &quot;{target}&quot; &quot;&quot; \a \t "><w:r><w:t>Noi dung cu</w:t></w:r></w:fldSimple></w:p>"#
        ),
    );
    assert_eq!(converted_file(&file, OfficeFormat::Docx), "Noidungcu");
}

/// Ô A1 lấy giá trị từ `excel.xlsx`, giá trị lưu sẵn trong file là "GIATRICU".
/// Đã đối chứng: mở qua COM với `UpdateLinks` = 3 thì ô này đổi thành chữ trong `excel.xlsx`.
#[test]
#[ignore = "cần Excel và một máy in, kể cả Microsoft Print to PDF"]
fn excel_khong_cap_nhat_link_ngoai() {
    let _turn = alone(OfficeApp::Excel);
    let dir = TempDir::new().unwrap();
    let file = dir.path().join("co-link.xlsx");
    let source = sample("excel.xlsx").to_string_lossy().replace('\\', "/");
    let workbook = format!(
        r#"<workbook xmlns="{MAIN}" xmlns:r="{RELS}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets><externalReferences><externalReference r:id="rId2"/></externalReferences></workbook>"#
    );
    let sheet = format!(
        r#"<worksheet xmlns="{MAIN}"><sheetData><row r="1"><c r="A1" t="str"><f>[1]Sheet1!$A$1</f><v>GIATRICU</v></c></row></sheetData></worksheet>"#
    );
    let link = format!(
        r#"<externalLink xmlns="{MAIN}"><externalBook xmlns:r="{RELS}" r:id="rId1"><sheetNames><sheetName val="Sheet1"/></sheetNames><sheetDataSet><sheetData sheetId="0"><row r="1"><cell r="A1" t="str"><v>GIATRICU</v></cell></row></sheetData></sheetDataSet></externalBook></externalLink>"#
    );
    let mut workbook_rels = relationships("xl/_rels/workbook.xml.rels", "worksheet", "worksheets/sheet1.xml");
    let second = format!(
        r#"<Relationship Id="rId2" Type="{RELS}/externalLink" Target="externalLinks/externalLink1.xml"/></Relationships>"#
    );
    replace(&mut workbook_rels.1, "</Relationships>", &second);
    let mut link_rels =
        relationships("xl/externalLinks/_rels/externalLink1.xml.rels", "externalLinkPath", &format!("file:///{source}"));
    replace(&mut link_rels.1, "/></Relationships>", r#" TargetMode="External"/></Relationships>"#);
    write_package(
        &file,
        &[
            ("xl/workbook.xml", "spreadsheetml.sheet.main", workbook),
            ("xl/worksheets/sheet1.xml", "spreadsheetml.worksheet", sheet),
            ("xl/externalLinks/externalLink1.xml", "spreadsheetml.externalLink", link),
        ],
        &[workbook_rels, link_rels],
    );
    assert_eq!(converted_file(&file, OfficeFormat::Xlsx), "GIATRICU");
}

/// File có password phải báo lỗi ngay, không treo ở hộp thoại hỏi password cho tới khi hết giờ.
fn password_is_refused(name: &str, format: OfficeFormat) {
    let dir = TempDir::new().unwrap();
    let pdf = dir.path().join("layout.pdf");
    let start = Instant::now();
    let result = office().export_pdf(&sample(name), format, &pdf, Duration::from_secs(15));
    match result {
        Err(OfficeError::Failed { reason, .. }) if reason.contains("password") => {}
        other => panic!("cần Failed vì password, nhận {other:?} sau {:?}", start.elapsed()),
    }
    assert!(!pdf.exists());
}

#[test]
#[ignore = "cần Word"]
fn word_co_password_thi_bao_loi_ngay() {
    let _turn = alone(OfficeApp::Word);
    password_is_refused("word-password.docx", OfficeFormat::Docx);
}

#[test]
#[ignore = "cần Excel"]
fn excel_co_password_thi_bao_loi_ngay() {
    let _turn = alone(OfficeApp::Excel);
    password_is_refused("excel-password.xlsx", OfficeFormat::Xlsx);
}

#[test]
#[ignore = "cần PowerPoint"]
fn powerpoint_co_password_thi_bao_loi_ngay() {
    let _turn = alone(OfficeApp::PowerPoint);
    password_is_refused("powerpoint-password.pptx", OfficeFormat::Pptx);
}

/// File .docx có `paragraphs` đoạn chữ, càng nhiều thì Word làm càng lâu.
fn long_docx(dir: &TempDir, paragraphs: usize) -> PathBuf {
    let file = dir.path().join("dai.docx");
    let paragraph = format!("<w:p><w:r><w:t>{}</w:t></w:r></w:p>", "Mot doan chu dai cho Word dan trang. ".repeat(8));
    write_docx(&file, &paragraph.repeat(paragraphs));
    file
}

fn works_beside_user_file(name: &str, format: OfficeFormat, text: &str) {
    let user = UserFile::open(name, format);
    let before = com_pids(format.app());
    let title = user.windows()[0].title.clone();
    assert_eq!(converted(name, format), text);
    assert!(user.is_showing(), "file người dùng đang mở bị đóng");
    assert_eq!(user.windows()[0].title, title);
    wait_for(30, "Office do app mở đã thoát", || no_new_process(format.app(), &before));
}

#[test]
#[ignore = "cần Word"]
fn word_chay_duoc_khi_nguoi_dung_dang_mo_file_khac() {
    let _turn = alone(OfficeApp::Word);
    works_beside_user_file("word.docx", OfficeFormat::Docx, "QuyểnsáchmẫuWord");
}

#[test]
#[ignore = "cần Excel và một máy in, kể cả Microsoft Print to PDF"]
fn excel_chay_duoc_khi_nguoi_dung_dang_mo_file_khac() {
    let _turn = alone(OfficeApp::Excel);
    works_beside_user_file("excel.xlsx", OfficeFormat::Xlsx, "QuyểnsáchmẫuExcel");
}

#[test]
#[ignore = "cần PowerPoint"]
fn powerpoint_chay_duoc_khi_nguoi_dung_dang_mo_file_khac() {
    let _turn = alone(OfficeApp::PowerPoint);
    works_beside_user_file("powerpoint.pptx", OfficeFormat::Pptx, "QuyểnsáchmẫuPowerPoint");
}

/// Người dùng bấm đúp ngay lúc PowerPoint ẩn vừa làm xong và sắp thoát.
#[test]
#[ignore = "cần PowerPoint"]
fn powerpoint_vua_xong_viec_thi_file_nguoi_dung_mo_ra_van_con() {
    let _turn = alone(OfficeApp::PowerPoint);
    for _ in 0..3 {
        converted("powerpoint.pptx", OfficeFormat::Pptx);
        let user = UserFile::open("powerpoint.pptx", OfficeFormat::Pptx);
        converted("powerpoint.pptx", OfficeFormat::Pptx);
        sleep(Duration::from_secs(1));
        assert!(user.is_showing(), "file người dùng vừa mở bị đóng");
    }
}

/// Hết giờ thì trả lời ngay, tiến trình Office do app mở biến mất, file người dùng vẫn mở.
#[test]
#[ignore = "cần Word"]
fn word_het_gio_thi_chi_tat_tien_trinh_do_app_mo() {
    let _turn = alone(OfficeApp::Word);
    let user = UserFile::open("word.docx", OfficeFormat::Docx);
    let before = com_pids(OfficeApp::Word);
    let dir = TempDir::new().unwrap();
    let file = long_docx(&dir, 30_000);
    let pdf = dir.path().join("layout.pdf");

    let start = Instant::now();
    let result = office().export_pdf(&file, OfficeFormat::Docx, &pdf, Duration::from_secs(4));
    let took = start.elapsed();

    assert!(matches!(result, Err(OfficeError::TimedOut(OfficeApp::Word))), "{result:?}");
    assert!(took < Duration::from_secs(7), "mất {took:?}");
    assert!(no_new_process(OfficeApp::Word, &before), "còn tiến trình Word do app mở");
    assert!(user.is_showing(), "file người dùng đang mở bị đóng");
    let left: Vec<_> = std::fs::read_dir(dir.path()).unwrap().map(|e| e.unwrap().file_name()).collect();
    assert_eq!(left, ["dai.docx"], "còn file tạm hoặc PDF dở dang");
}

/// Hết giờ khi Word còn đang khởi động bình thường: không tắt ngang, Word tự thoát khi mở xong.
#[test]
#[ignore = "cần Word"]
fn word_het_gio_luc_dang_khoi_dong_thi_van_thoat() {
    let _turn = alone(OfficeApp::Word);
    let before = com_pids(OfficeApp::Word);
    let dir = TempDir::new().unwrap();
    let pdf = dir.path().join("layout.pdf");
    let result =
        office().export_pdf(&sample("word.docx"), OfficeFormat::Docx, &pdf, Duration::from_millis(50));
    assert!(matches!(result, Err(OfficeError::TimedOut(OfficeApp::Word))), "{result:?}");
    wait_for(30, "Word do app mở đã thoát", || no_new_process(OfficeApp::Word, &before));
    assert!(!pdf.exists());
}

/// Chờ Word do app mở hiện ra trong danh sách tiến trình.
fn hidden_word(before: &[u32]) -> u32 {
    let end = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(pid) = com_pids(OfficeApp::Word).into_iter().find(|pid| !before.contains(pid)) {
            return pid;
        }
        assert!(Instant::now() < end, "Word ẩn không chạy");
        sleep(Duration::from_millis(5));
    }
}

/// Word treo ngay lúc khởi động, chưa trả lời lần nào: hết giờ thì vẫn phải tắt nó, lần sau vẫn chạy được.
#[test]
#[ignore = "cần Word"]
fn word_treo_luc_khoi_dong_thi_bi_tat() {
    let _turn = alone(OfficeApp::Word);
    wait_for(30, "Word của test trước đã thoát", || com_pids(OfficeApp::Word).is_empty());
    let dir = TempDir::new().unwrap();
    let pdf = dir.path().join("layout.pdf");
    let office = office();
    let export = |timeout| office.export_pdf(&sample("word.docx"), OfficeFormat::Docx, &pdf, timeout);

    let start = Instant::now();
    let (result, hung) = std::thread::scope(|s| {
        let first = s.spawn(|| export(Duration::from_secs(3)));
        let pid = hidden_word(&[]);
        process::suspend(pid);
        (first.join().unwrap(), pid)
    });
    let took = start.elapsed();
    let killed = !com_pids(OfficeApp::Word).contains(&hung);
    if !killed {
        Process::open(hung).unwrap().kill().unwrap();
    }

    assert!(matches!(result, Err(OfficeError::TimedOut(OfficeApp::Word))), "{result:?}");
    assert!(killed, "còn Word bị treo do app mở");
    assert!(took < Duration::from_secs(18), "mất {took:?}");
    export(ENOUGH).unwrap();
    assert_eq!(text_of(&pdf), "QuyểnsáchmẫuWord");
}

/// Word treo hẳn trong lúc giữ file của người dùng: app không được tắt nó, nhưng hết giờ dọn dẹp thì
/// phải bỏ qua nó để chuyển được file sau.
#[test]
#[ignore = "cần Word"]
fn word_treo_han_khi_giu_file_nguoi_dung_thi_lan_sau_van_chay() {
    let _turn = alone(OfficeApp::Word);
    wait_for(30, "Word của test trước đã thoát", || com_pids(OfficeApp::Word).is_empty());
    let dir = TempDir::new().unwrap();
    let file = long_docx(&dir, 30_000);
    let pdf = dir.path().join("layout.pdf");
    let office = ComOffice { clean_up_time: Duration::from_secs(2), ..office() };

    let (first, hung, user) = std::thread::scope(|s| {
        let first = s.spawn(|| office.export_pdf(&file, OfficeFormat::Docx, &pdf, Duration::from_secs(10)));
        let pid = hidden_word(&[]);
        // Bấm đúp lúc Word ẩn vừa chạy, như `user_joins_hidden_word`. Đợi tới khi Word đã bận với bản chép
        // thì file người dùng không vào được Word này nữa, mà mở trong một Word mới sau khi app tắt Word ẩn.
        sleep(Duration::from_millis(200));
        let user = UserFile::start_opening("word.docx", OfficeFormat::Docx);
        let name = user.path.file_stem().unwrap().to_str().unwrap().to_owned();
        wait_for(20, "file người dùng vào Word ẩn", || {
            process::windows_of_class(window_class(OfficeApp::Word)).iter().any(|w| w.pid == pid && w.title.contains(&name))
        });
        process::suspend(pid);
        (first.join().unwrap(), pid, user)
    });
    let kept = com_pids(OfficeApp::Word).contains(&hung);
    let second = office.export_pdf(&sample("word.docx"), OfficeFormat::Docx, &pdf, Duration::from_secs(20));
    let _ = Process::open(hung).and_then(|p| p.kill());
    drop(user);

    assert!(matches!(first, Err(OfficeError::TimedOut(OfficeApp::Word))), "{first:?}");
    assert!(kept, "Word đang giữ file người dùng bị tắt");
    second.unwrap();
    assert_eq!(text_of(&pdf), "QuyểnsáchmẫuWord");
}

/// Windows ẩn đuôi file (mặc định của Windows) thì tiêu đề cửa sổ có thể không có đuôi.
#[test]
fn nhan_ra_cua_so_cua_ban_chep_du_co_duoi_file_hay_khong() {
    let dir = TempDir::new().unwrap();
    let job = Job::new(OfficeFormat::Docx, &dir.path().join("layout.pdf"), ENOUGH, ENOUGH).unwrap();
    let copy = job.copy.file_name().unwrap().to_str().unwrap();
    let stem = job.copy.file_stem().unwrap().to_str().unwrap();
    for own in [format!("{copy} - Word"), format!("{stem} - Word"), format!("{stem}  -  Read-Only - Word"), "Word".into()] {
        assert!(!job.is_user_title(&own), "{own}");
    }
    assert!(job.is_user_title("Luan van.docx - Word"));
    assert!(job.is_user_title("Luan van - Word"));
}

/// Bị tắt ngang thì lần sau Word tự mở lại file đang dở. Bản chép tạm của app không được hiện ra như vậy.
#[test]
#[ignore = "cần Word"]
fn word_bi_tat_ngang_thi_lan_sau_khong_hien_lai_ban_chep() {
    let _turn = alone(OfficeApp::Word);
    let dir = TempDir::new().unwrap();
    let file = long_docx(&dir, 30_000);
    let pdf = dir.path().join("layout.pdf");
    let result = office().export_pdf(&file, OfficeFormat::Docx, &pdf, Duration::from_secs(4));
    assert!(matches!(result, Err(OfficeError::TimedOut(_))), "{result:?}");

    let _user = UserFile::open("word.docx", OfficeFormat::Docx);
    sleep(Duration::from_secs(3));
    let recovered = copy_windows(OfficeApp::Word);
    recovered.iter().for_each(process::Window::close);
    assert!(recovered.is_empty(), "Word mở lại {recovered:?}");
}

type Part = (String, Vec<u8>);

fn read_parts(package: &Path) -> Vec<Part> {
    let mut zip = zip::ZipArchive::new(File::open(package).unwrap()).unwrap();
    (0..zip.len())
        .map(|i| {
            let mut part = zip.by_index(i).unwrap();
            let mut content = Vec::new();
            part.read_to_end(&mut content).unwrap();
            (part.name().unwrap().into_owned(), content)
        })
        .collect()
}

fn write_parts(package: &Path, parts: &[Part]) {
    let mut zip = zip::ZipWriter::new(File::create(package).unwrap());
    let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for (name, content) in parts {
        zip.start_file(name.as_str(), stored).unwrap();
        zip.write_all(content).unwrap();
    }
    zip.finish().unwrap();
}

fn part<'a>(parts: &'a mut [Part], name: &str) -> &'a mut Vec<u8> {
    &mut parts.iter_mut().find(|p| p.0 == name).unwrap().1
}

fn replace(content: &mut Vec<u8>, from: &str, to: &str) {
    let text = String::from_utf8(std::mem::take(content)).unwrap();
    assert!(text.contains(from));
    *content = text.replace(from, to).into_bytes();
}

/// File .pptx mẫu, nhân slide đầu lên `slides` lần.
fn long_pptx(dir: &TempDir, slides: usize) -> PathBuf {
    let mut parts = read_parts(&sample("powerpoint.pptx"));
    let slide = part(&mut parts, "ppt/slides/slide1.xml").clone();
    let slide_rels = part(&mut parts, "ppt/slides/_rels/slide1.xml.rels").clone();
    let (mut types, mut rels, mut ids) = (String::new(), String::new(), String::new());
    for n in 2..=slides {
        parts.push((format!("ppt/slides/slide{n}.xml"), slide.clone()));
        parts.push((format!("ppt/slides/_rels/slide{n}.xml.rels"), slide_rels.clone()));
        types += &format!(
            r#"<Override PartName="/ppt/slides/slide{n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>"#
        );
        rels += &format!(r#"<Relationship Id="rIdS{n}" Type="{RELS}/slide" Target="slides/slide{n}.xml"/>"#);
        ids += &format!(r#"<p:sldId id="{}" r:id="rIdS{n}"/>"#, 10_000 + n);
    }
    for (name, end, added) in [
        ("[Content_Types].xml", "</Types>", types),
        ("ppt/_rels/presentation.xml.rels", "</Relationships>", rels),
        ("ppt/presentation.xml", "</p:sldIdLst>", ids),
    ] {
        replace(part(&mut parts, name), end, &format!("{added}{end}"));
    }
    let file = dir.path().join("dai.pptx");
    write_parts(&file, &parts);
    file
}

/// Slide có một bảng link tự động tới file Excel khác. Chữ lưu trong slide là "GIATRICU".
fn converted_with_link_to(target: &Path) -> String {
    let dir = TempDir::new().unwrap();
    let file = dir.path().join("co-link.pptx");
    let mut parts = read_parts(&sample("powerpoint-co-link.pptx"));
    let target = target.to_string_lossy().replace('/', r"\");
    replace(part(&mut parts, "ppt/slides/_rels/slide1.xml.rels"), r"C:\khong-co\nguon.xlsx", &target);
    write_parts(&file, &parts);
    converted_file(&file, OfficeFormat::Pptx)
}

#[test]
#[ignore = "cần PowerPoint"]
fn powerpoint_khong_cap_nhat_link_ngoai() {
    let _turn = alone(OfficeApp::PowerPoint);
    assert_eq!(converted_with_link_to(&sample("excel.xlsx")), "GIATRICU");
}

#[test]
#[ignore = "cần PowerPoint và Excel"]
fn powerpoint_khong_cap_nhat_link_toi_file_dang_mo() {
    let _turns = (alone(OfficeApp::Excel), alone(OfficeApp::PowerPoint));
    let source = UserFile::open("excel.xlsx", OfficeFormat::Xlsx);
    assert_eq!(converted_with_link_to(&source.path), "GIATRICU");
}

/// PowerPoint chỉ có một tiến trình, dùng chung với người dùng: hết giờ thì không được tắt nó,
/// chỉ thôi chờ, đóng bản chép và trả lại cài đặt.
#[test]
#[ignore = "cần PowerPoint"]
fn powerpoint_het_gio_thi_khong_tat_app_nguoi_dung_dang_mo() {
    let _turn = alone(OfficeApp::PowerPoint);
    let user = UserFile::open("powerpoint.pptx", OfficeFormat::Pptx);
    let state = || {
        user.with_document(|doc| {
            let root = doc.get_obj("Application")?;
            Ok((root.get_obj(collection(OfficeApp::PowerPoint))?.get_i32("Count")?, root.get_i32("AutomationSecurity")?))
        })
    };
    let before = state();
    let dir = TempDir::new().unwrap();
    let file = long_pptx(&dir, 2_000);
    let pdf = dir.path().join("layout.pdf");

    let start = Instant::now();
    let result = office().export_pdf(&file, OfficeFormat::Pptx, &pdf, Duration::from_millis(1500));
    let took = start.elapsed();

    assert!(matches!(result, Err(OfficeError::TimedOut(OfficeApp::PowerPoint))), "{result:?}");
    assert!(took < Duration::from_secs(12), "mất {took:?}");
    assert!(user.is_showing(), "file người dùng đang mở bị đóng");
    wait_for(30, "bản chép đã đóng, cài đặt như cũ", || state() == before);
    assert!(!pdf.exists());
}

/// Người dùng bấm đúp một file đúng lúc Word ẩn đang chạy: Word mở file đó ngay trong tiến trình của app.
/// Dù chuyển xong hay hết giờ thì file đó vẫn phải còn mở.
fn user_joins_hidden_word(paragraphs: usize, timeout: Duration) -> Result<(), OfficeError> {
    let _turn = alone(OfficeApp::Word);
    let dir = TempDir::new().unwrap();
    let file = long_docx(&dir, paragraphs);
    let pdf = dir.path().join("layout.pdf");
    let before = com_pids(OfficeApp::Word);
    let (result, user) = std::thread::scope(|s| {
        let export = s.spawn(|| office().export_pdf(&file, OfficeFormat::Docx, &pdf, timeout));
        wait_for(10, "Word ẩn đã chạy", || !no_new_process(OfficeApp::Word, &before));
        sleep(Duration::from_millis(200));
        let user = UserFile::start_opening("word.docx", OfficeFormat::Docx);
        (export.join().unwrap(), user)
    });
    wait_for(40, "cửa sổ file của người dùng", || user.is_showing());
    wait_for(40, "bản chép của app đã đóng và xóa", || {
        let files = std::fs::read_dir(dir.path()).unwrap().map(|e| e.unwrap().file_name());
        copy_windows(OfficeApp::Word).is_empty() && files.filter(|n| n != "dai.docx" && n != "layout.pdf").count() == 0
    });
    assert!(user.is_showing(), "file người dùng vừa mở bị đóng");

    // Word này do app mở, nhưng giờ là của người dùng: sửa rồi bấm X thì Word vẫn phải hỏi lưu.
    user.with_word_window(|doc| doc.get_obj("Content")?.set("Text", "chua luu"));
    user.windows().iter().for_each(process::Window::close);
    sleep(Duration::from_secs(2));
    assert!(user.is_showing(), "Word đóng file chưa lưu mà không hỏi");
    let word = user.windows()[0].pid;
    let dialogs = process::windows_of_class("NUIDialog");
    dialogs.iter().filter(|w| w.visible && w.pid == word).for_each(process::Window::close);
    user.with_word_window(|doc| doc.set("Saved", true));
    result
}

#[test]
#[ignore = "cần Word"]
fn word_xong_viec_thi_khong_dong_file_nguoi_dung_vua_mo() {
    user_joins_hidden_word(6_000, ENOUGH).unwrap();
}

#[test]
#[ignore = "cần Word"]
fn word_het_gio_thi_khong_dong_file_nguoi_dung_vua_mo() {
    let result = user_joins_hidden_word(12_000, Duration::from_secs(4));
    assert!(matches!(result, Err(OfficeError::TimedOut(_))), "{result:?}");
}

/// Tắt app lúc đang chuyển file: Word ẩn không được chạy tiếp, và lần gọi đang chờ phải trả về ngay.
#[test]
#[ignore = "cần Word"]
fn tat_app_luc_dang_chuyen_thi_word_an_thoat_theo() {
    let _turn = alone(OfficeApp::Word);
    let dir = TempDir::new().unwrap();
    let file = long_docx(&dir, 12_000);
    let pdf = dir.path().join("layout.pdf");
    let before = com_pids(OfficeApp::Word);
    let office = office();
    std::thread::scope(|s| {
        let export = s.spawn(|| office.export_pdf(&file, OfficeFormat::Docx, &pdf, ENOUGH));
        wait_for(10, "Word ẩn đã chạy", || !no_new_process(OfficeApp::Word, &before));
        let start = Instant::now();
        office.shutdown();
        assert!(start.elapsed() < Duration::from_secs(16), "chờ {:?}", start.elapsed());
        assert!(matches!(export.join().unwrap(), Err(OfficeError::TimedOut(_))));
    });
    // Word đã nhận lệnh thoát, chỉ còn chờ nó tắt hẳn.
    wait_for(5, "Word ẩn đã thoát", || no_new_process(OfficeApp::Word, &before));
}

#[test]
#[ignore = "cần Excel, và Windows không có máy in nào"]
fn excel_khong_co_may_in_thi_bao_ngay_khong_mo_excel() {
    let _turn = alone(OfficeApp::Excel);
    let dir = TempDir::new().unwrap();
    let start = Instant::now();
    let result = ComOffice::default().export_pdf(&sample("excel.xlsx"), OfficeFormat::Xlsx, &dir.path().join("a.pdf"), ENOUGH);
    assert!(matches!(result, Err(OfficeError::NoPrinter)), "{result:?}");
    assert!(start.elapsed() < Duration::from_secs(2));
}

/// File .xlsx có `rows` dòng, càng nhiều thì Excel mở càng lâu.
fn long_xlsx(dir: &TempDir, rows: usize) -> PathBuf {
    let file = dir.path().join("dai.xlsx");
    let row = format!("<row>{}</row>", r#"<c t="inlineStr"><is><t>Mot o chu trong bang tinh</t></is></c>"#.repeat(10));
    let sheet = format!(r#"<worksheet xmlns="{MAIN}"><sheetData>{}</sheetData></worksheet>"#, row.repeat(rows));
    let workbook = format!(
        r#"<workbook xmlns="{MAIN}" xmlns:r="{RELS}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>"#
    );
    write_package(
        &file,
        &[
            ("xl/workbook.xml", "spreadsheetml.sheet.main", workbook),
            ("xl/worksheets/sheet1.xml", "spreadsheetml.worksheet", sheet),
        ],
        &[relationships("xl/_rels/workbook.xml.rels", "worksheet", "worksheets/sheet1.xml")],
    );
    file
}

#[test]
#[ignore = "cần Excel"]
fn excel_het_gio_thi_chi_tat_tien_trinh_do_app_mo() {
    let _turn = alone(OfficeApp::Excel);
    let user = UserFile::open("excel.xlsx", OfficeFormat::Xlsx);
    let before = com_pids(OfficeApp::Excel);
    let dir = TempDir::new().unwrap();
    let file = long_xlsx(&dir, 300_000);

    let pdf = dir.path().join("layout.pdf");
    let result = office().export_pdf(&file, OfficeFormat::Xlsx, &pdf, Duration::from_millis(1500));

    assert!(matches!(result, Err(OfficeError::TimedOut(OfficeApp::Excel))), "{result:?}");
    wait_for(10, "Excel do app mở đã bị tắt", || no_new_process(OfficeApp::Excel, &before));
    assert!(user.is_showing(), "file người dùng đang mở bị đóng");
}

#[test]
#[ignore = "cần PowerPoint"]
fn powerpoint_het_gio_thi_tat_tien_trinh_do_app_mo() {
    let _turn = alone(OfficeApp::PowerPoint);
    wait_for(30, "PowerPoint của test trước đã thoát", || com_pids(OfficeApp::PowerPoint).is_empty());
    let dir = TempDir::new().unwrap();
    let file = long_pptx(&dir, 2_000);
    let pdf = dir.path().join("layout.pdf");
    let result = office().export_pdf(&file, OfficeFormat::Pptx, &pdf, Duration::from_millis(2500));
    assert!(matches!(result, Err(OfficeError::TimedOut(OfficeApp::PowerPoint))), "{result:?}");
    assert!(com_pids(OfficeApp::PowerPoint).is_empty(), "còn tiến trình PowerPoint do app mở");
}

/// Đang chạy một mình thì xong việc là Office thoát, dù chuyển được hay không.
fn leaves_nothing_running(name: &str, format: OfficeFormat) {
    let app = format.app();
    let _turn = alone(app);
    wait_for(30, "Office của test trước đã thoát", || com_pids(app).is_empty());
    let dir = TempDir::new().unwrap();
    let _ = office().export_pdf(&sample(name), format, &dir.path().join("layout.pdf"), ENOUGH);
    wait_for(30, "Office do app mở đã thoát", || com_pids(app).is_empty());
}

#[test]
#[ignore = "cần Word"]
fn word_xong_viec_thi_thoat() {
    leaves_nothing_running("word.docx", OfficeFormat::Docx);
}

#[test]
#[ignore = "cần Excel"]
fn excel_xong_viec_thi_thoat() {
    leaves_nothing_running("excel.xlsx", OfficeFormat::Xlsx);
}

#[test]
#[ignore = "cần PowerPoint"]
fn powerpoint_xong_viec_thi_thoat() {
    leaves_nothing_running("powerpoint.pptx", OfficeFormat::Pptx);
}

/// Word lưu cài đặt này lúc thoát, nên chuyển file xong thì cài đặt của người dùng phải như cũ.
#[test]
#[ignore = "cần Word"]
fn word_giu_nguyen_cai_dat_cap_nhat_link_cua_nguoi_dung() {
    let _turn = alone(OfficeApp::Word);
    let updates_links = || {
        let _com = Apartment::enter().unwrap();
        let root = Obj::create(prog_id(OfficeApp::Word), &Limit::for_time(ENOUGH)).unwrap();
        let on = bool::try_from(&root.get_obj("Options").unwrap().get("UpdateLinksAtOpen").unwrap()).unwrap();
        quit(OfficeApp::Word, &root).unwrap();
        on
    };
    let before = updates_links();
    let own = com_pids(OfficeApp::Word);
    let dir = TempDir::new().unwrap();
    office()
        .export_pdf(&sample("word.docx"), OfficeFormat::Docx, &dir.path().join("layout.pdf"), ENOUGH)
        .unwrap();
    wait_for(30, "Word đã thoát và lưu cài đặt", || no_new_process(OfficeApp::Word, &own) || com_pids(OfficeApp::Word).is_empty());
    assert_eq!(updates_links(), before);
}

// Office còn giữ file mà người dùng vừa bấm Lưu: vẫn đọc được, và đọc đúng bản mới.

const NEW_TEXT: &str = "BAN VUA LUU";

#[test]
#[ignore = "cần Word"]
fn word_dang_giu_file_van_doc_duoc_ban_vua_luu() {
    let _turn = alone(OfficeApp::Word);
    for (name, format) in [("word.docx", OfficeFormat::Docx), ("word.doc", OfficeFormat::Doc)] {
        let user = UserFile::open(name, format);
        user.with_document(|doc| {
            doc.get_obj("Content")?.set("Text", NEW_TEXT)?;
            doc.call("Save", &[])
        });
        assert_eq!(converted_file(&user.path, format), "BANVUALUU", "{name}");
        assert!(user.is_showing(), "file người dùng đang mở bị đóng");
    }
}

#[test]
#[ignore = "cần PowerPoint"]
fn powerpoint_dang_giu_file_van_doc_duoc_ban_vua_luu() {
    let _turn = alone(OfficeApp::PowerPoint);
    for (name, format) in [("powerpoint.pptx", OfficeFormat::Pptx), ("powerpoint.ppt", OfficeFormat::Ppt)] {
        let user = UserFile::open(name, format);
        user.with_document(|doc| {
            let first = |of: &Obj| of.call_obj("Item", &[("Index", 1.into())]);
            let shape = first(&first(&doc.get_obj("Slides")?)?.get_obj("Shapes")?)?;
            shape.get_obj("TextFrame")?.get_obj("TextRange")?.set("Text", NEW_TEXT)?;
            doc.call("Save", &[])
        });
        assert_eq!(converted_file(&user.path, format), "BANVUALUU", "{name}");
        assert!(user.is_showing(), "file người dùng đang mở bị đóng");
    }
}

/// Không ra PDF để khỏi cần máy in: chép file đang bị giữ rồi tìm chữ mới trong bản chép.
#[test]
#[ignore = "cần Excel"]
fn excel_dang_giu_file_van_doc_duoc_ban_vua_luu() {
    let _turn = alone(OfficeApp::Excel);
    for (name, format) in [("excel.xlsx", OfficeFormat::Xlsx), ("excel.xls", OfficeFormat::Xls)] {
        let user = UserFile::open(name, format);
        user.with_document(|doc| {
            doc.get_obj("ActiveSheet")?.call_obj("Range", &[("Cell1", "A1".into())])?.set("Value2", NEW_TEXT)?;
            doc.call("Save", &[])
        });
        let dir = TempDir::new().unwrap();
        let copy = dir.path().join(name);
        copy_file(&user.path, &copy).unwrap();
        let found = match format {
            OfficeFormat::Xlsx => {
                let mut zip = zip::ZipArchive::new(File::open(&copy).unwrap()).unwrap();
                let mut strings = String::new();
                zip.by_name("xl/sharedStrings.xml").unwrap().read_to_string(&mut strings).unwrap();
                strings.contains(NEW_TEXT)
            }
            _ => std::fs::read(&copy).unwrap().windows(NEW_TEXT.len()).any(|w| w == NEW_TEXT.as_bytes()),
        };
        assert!(found, "{name}: bản chép không có chữ vừa lưu");
        assert!(user.is_showing(), "file người dùng đang mở bị đóng");
    }
}
