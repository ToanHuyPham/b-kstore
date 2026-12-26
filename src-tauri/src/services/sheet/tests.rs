use std::path::PathBuf;

use super::*;

fn sample(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("mau").join(name)
}

struct Converted {
    dir: tempfile::TempDir,
    sheets: Vec<SheetInfo>,
    texts: Vec<TextPart>,
}

impl Converted {
    fn file(&self) -> PathBuf {
        self.dir.path().join(FILE)
    }

    /// Các dòng, mỗi dòng đủ mọi cột, ô trống là chữ trống.
    fn rows(&self, sheet: u32, from: u32, count: u32) -> Vec<Vec<String>> {
        let width = self.sheets[sheet as usize - 1].widths.len();
        let full = |row: Vec<Cell>| {
            let mut line = vec![String::new(); width];
            for Cell(column, text, _) in row {
                line[column as usize] = text;
            }
            line
        };
        rows(&self.file(), sheet, from, count).unwrap().into_iter().map(full).collect()
    }
}

fn converted(source: &Path, format: Format, max_rows: u32, region: &Region) -> Converted {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join(FILE);
    let (count, texts) = convert(source, format, &file, max_rows, region).unwrap();
    let sheets = info(&file).unwrap();
    assert_eq!(sheets.len(), count as usize);
    Converted { dir, sheets, texts }
}

fn from_csv(bytes: &[u8]) -> Converted {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a.csv");
    std::fs::write(&path, bytes).unwrap();
    converted(&path, Format::Csv, 50_000, &Region::vietnamese())
}

fn table(rows: &[&[&str]]) -> Vec<Vec<String>> {
    rows.iter().map(|r| r.iter().map(|c| (*c).to_owned()).collect()).collect()
}

/// `mau.json` là chữ Excel thật hiện ra cho từng ô, lấy bằng `scripts/tao-mau-excel.ps1`.
#[test]
fn xlsx_va_xls_hien_dung_nhu_excel() {
    let expected: serde_json::Value = serde_json::from_slice(&std::fs::read(sample("mau.json")).unwrap()).unwrap();
    let one = |key: &str| expected[key].as_str().unwrap().chars().next().unwrap();
    let region = Region { decimal: one("decimal"), thousand: one("thousand"), short_date: "m/d/yyyy".into() };
    let cells = expected["cells"].as_array().unwrap();
    for (name, format) in [("mau.xlsx", Format::Xlsx), ("mau.xls", Format::Xls)] {
        let rows = converted(&sample(name), format, 50_000, &region).rows(1, 0, 1000);
        assert_eq!(rows.len(), cells.len(), "{name}");
        for (row, cell) in rows.iter().zip(cells) {
            // Excel chèn dấu cách cho đủ bề rộng ô, chỗ này thì căn bằng CSS.
            assert_eq!(row[1].trim(), cell.as_str().unwrap().trim(), "{name}, định dạng {}", row[0]);
        }
    }
}

#[test]
fn moi_sheet_mot_the_cong_thuc_hien_ket_qua_sheet_an_thi_khong_hien() {
    for (name, format) in [("mau.xlsx", Format::Xlsx), ("mau.xls", Format::Xls)] {
        let c = converted(&sample(name), format, 50_000, &Region::vietnamese());
        assert_eq!(c.sheets.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["So", "Tháng 12"], "{name}");
        let expected = table(&[
            &["Tên", "Giá", "VAT"],
            &["But", "10", "1,0"],
            &["", "", ""],
            &["#DIV/0!", "TRUE", "ab"],
            &["hai\ndong", "", ""],
        ]);
        assert_eq!(c.rows(2, 0, 10), expected, "{name}");
        let text = c.texts.iter().find(|t| t.page_no == Some(2)).unwrap();
        assert!(text.body.starts_with("Tên\tGiá\tVAT\nBut\t10"), "{:?}", text.body);
    }
}

#[test]
fn file_excel_co_password_thi_bao_dung_loi() {
    let dir = tempfile::tempdir().unwrap();
    for (name, format) in [("mat-khau.xlsx", Format::Xlsx), ("mat-khau.xls", Format::Xls)] {
        let result = convert(&sample(name), format, &dir.path().join("x"), 10, &Region::vietnamese());
        assert!(matches!(result, Err(Error::FilePassword)), "{name}: {result:?}");
    }
}

#[test]
fn csv_tu_nhan_dau_ngan_va_bang_ma() {
    let expected = table(&[&["Tên", "Giá"], &["Bút, bi", "1.000"]]);
    let utf16: Vec<u8> =
        [0xFF, 0xFE].into_iter().chain("Tên\tGiá\nBút, bi\t1.000".encode_utf16().flat_map(u16::to_le_bytes)).collect();
    for bytes in [
        "Tên,Giá\n\"Bút, bi\",1.000\n".as_bytes(),
        "Tên;Giá\r\nBút, bi;1.000\r\n".as_bytes(),
        "Tên\tGiá\nBút, bi\t1.000".as_bytes(),
        "sep=|\nTên|Giá\nBút, bi|1.000".as_bytes(),
        "\u{feff}Tên,Giá\n\"Bút, bi\",1.000".as_bytes(),
        // Windows-1258.
        b"T\xEAn;Gi\xE1\nB\xFAt, bi;1.000",
        &utf16,
    ] {
        assert_eq!(from_csv(bytes).rows(1, 0, 9), expected, "{}", String::from_utf8_lossy(bytes));
    }
}

#[test]
fn o_co_xuong_dong_va_dong_thieu_cot_van_dung_cho() {
    let c = from_csv(b"a,b,c\n\"x\ny\",2\n,,3\n");
    assert_eq!(c.rows(1, 0, 9), table(&[&["a", "b", "c"], &["x\ny", "2", ""], &["", "", "3"]]));
}

#[test]
fn qua_so_dong_thi_chi_giu_phan_dau_va_bao() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a.csv");
    std::fs::write(&path, (0..450).map(|i| format!("{i},x\n")).collect::<String>()).unwrap();
    let c = converted(&path, Format::Csv, 430, &Region::vietnamese());
    assert_eq!((c.sheets[0].rows, c.sheets[0].truncated), (430, true));
    assert_eq!(c.texts.iter().map(|t| t.char_start).collect::<Vec<_>>(), [0, 200, 400]);
    // Đọc vắt qua ranh giới hai khúc, và quá cuối bảng.
    let first = |rows: Vec<Vec<String>>| rows.into_iter().map(|r| r[0].clone()).collect::<Vec<_>>();
    assert_eq!(first(c.rows(1, 198, 4)), ["198", "199", "200", "201"]);
    assert_eq!(first(c.rows(1, 428, 100)), ["428", "429"]);
    assert!(c.rows(1, 430, 5).is_empty());
    assert!(rows(&c.file(), 2, 0, 5).unwrap().is_empty() && rows(&c.file(), 0, 0, 5).unwrap().is_empty());

    let whole = converted(&path, Format::Csv, 450, &Region::vietnamese());
    assert_eq!((whole.sheets[0].rows, whole.sheets[0].truncated), (450, false));
}

#[test]
fn bo_dong_va_cot_trong_o_mep() {
    let c = from_csv(b",,\n,,\n,ten,gia\n,but,5\n");
    assert_eq!(c.rows(1, 0, 9), table(&[&["ten", "gia"], &["but", "5"]]));
    assert_eq!(c.sheets[0].widths, [3, 3]);
}

#[test]
fn file_hong_thi_bao_hong() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a");
    for (bytes, format) in [(b"PK\x03\x04hong".as_slice(), Format::Xlsx), (b"\xD0\xCF\x11\xE0hong", Format::Xls)] {
        std::fs::write(&path, bytes).unwrap();
        let result = convert(&path, format, &dir.path().join("x"), 10, &Region::vietnamese());
        assert!(matches!(result, Err(Error::FileCorrupt)), "{result:?}");
    }
}
