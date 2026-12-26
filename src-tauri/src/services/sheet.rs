//! Bảng tính .xlsx, .xls, .csv (US-42). Lúc thêm file, mỗi ô được đổi sẵn ra chữ đúng như Excel hiện, rồi ghi vào
//! `sheets.zip`, chia từng khúc `CHUNK` dòng. Lúc đọc chỉ mở khúc cần xem, nên bảng lớn không nằm hết trong bộ nhớ.
//!
//! Trong `sheets.zip`: `sheets.json` là danh sách `Stored`; `{sheet}/{khúc}` là các dòng, mỗi dòng một mảng JSON.

use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;

use calamine::{Data, DataRef, Reader, SheetType, SheetVisible, Xls, XlsError, Xlsx, XlsxError};
use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use super::archive::zip_error;
use super::{Error, numfmt, text};
use crate::platform::Region;
use crate::store::import::TextPart;

mod biff;

/// Tên file trong thư mục Bản đọc.
pub const FILE: &str = "sheets.zip";
const INFO: &str = "sheets.json";
/// Số dòng mỗi khúc.
const CHUNK: u32 = 200;
/// Mỗi lần xin tối đa bấy nhiêu dòng.
const MAX_ROWS_PER_READ: u32 = 1000;
/// Cột rộng nhất tính theo số ký tự; dài hơn thì cắt trên màn hình, bấm vào ô để xem đủ.
const MAX_WIDTH: usize = 48;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Xlsx,
    Xls,
    Csv,
}

impl Format {
    /// Loại của một bảng tính đã nhận vào Thư viện, theo vài byte đầu.
    pub fn of(head: &[u8]) -> Format {
        match head {
            [b'P', b'K', ..] => Format::Xlsx,
            [0xD0, 0xCF, ..] => Format::Xls,
            _ => Format::Csv,
        }
    }
}

/// Một sheet, cho giao diện vẽ khung bảng. Các dòng và cột trống ở mép trên và mép trái đã bỏ.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SheetInfo {
    pub name: String,
    pub rows: u32,
    /// Bề rộng từng cột theo số ký tự dài nhất.
    pub widths: Vec<u16>,
    /// File còn dòng nữa nhưng không hiện.
    pub truncated: bool,
}

#[derive(Serialize, Deserialize)]
struct Stored {
    #[serde(flatten)]
    info: SheetInfo,
    /// Cột đầu tiên có chữ, đếm từ 0. Ô ghi cột tính từ A, lúc đọc mới trừ đi.
    first_column: u32,
}

/// Một ô có chữ: cột, chữ, và có phải số không (số thì nằm sát phải).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Cell(pub u32, pub String, pub bool);

/// Đổi bảng tính `source` thành `target`. Trả về số sheet và chữ để tìm.
pub fn convert(source: &Path, format: Format, target: &Path, max_rows: u32, region: &Region) -> Result<(u32, Vec<TextPart>), Error> {
    let mut out = Output::create(target, max_rows)?;
    // File lạ làm thư viện đọc Excel dừng đột ngột thì coi như file hỏng, không kéo app theo.
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| match format {
        Format::Xlsx => xlsx(source, &mut out, region),
        Format::Xls => xls(source, &mut out, region),
        Format::Csv => csv(source, &mut out),
    }))
    .unwrap_or(Err(Error::FileCorrupt))?;
    if out.sheets.is_empty() {
        return Err(Error::FileEmpty);
    }
    out.finish()
}

/// Các sheet trong Bản đọc `file`.
pub fn info(file: &Path) -> Result<Vec<SheetInfo>, Error> {
    Ok(stored(&mut open(file)?)?.into_iter().map(|s| s.info).collect())
}

/// `count` dòng của sheet thứ `sheet` (đếm từ 1), bắt đầu từ dòng `from` (đếm từ 0). Ngoài bảng thì trống.
pub fn rows(file: &Path, sheet: u32, from: u32, count: u32) -> Result<Vec<Vec<Cell>>, Error> {
    let mut zip = open(file)?;
    let all = stored(&mut zip)?;
    let Some(s) = sheet.checked_sub(1).and_then(|i| all.get(i as usize)) else { return Ok(Vec::new()) };
    let end = from.saturating_add(count.min(MAX_ROWS_PER_READ)).min(s.info.rows);
    let mut out = Vec::new();
    let mut at = from;
    while at < end {
        let chunk = at / CHUNK;
        let body = entry(&mut zip, &format!("{sheet}/{chunk}"))?;
        let stop = end.min((chunk + 1) * CHUNK);
        for line in body.lines().skip((at % CHUNK) as usize).take((stop - at) as usize) {
            let mut row: Vec<Cell> = serde_json::from_str(line).map_err(|_| Error::FileCorrupt)?;
            for cell in &mut row {
                cell.0 = cell.0.saturating_sub(s.first_column);
            }
            out.push(row);
        }
        at = stop;
    }
    Ok(out)
}

type Zip = ZipArchive<BufReader<File>>;

fn open(file: &Path) -> Result<Zip, Error> {
    let f = File::open(file).map_err(|e| Error::Io { path: file.to_owned(), reason: e.to_string() })?;
    ZipArchive::new(BufReader::new(f)).map_err(zip_error)
}

fn stored(zip: &mut Zip) -> Result<Vec<Stored>, Error> {
    serde_json::from_str(&entry(zip, INFO)?).map_err(|_| Error::FileCorrupt)
}

fn entry(zip: &mut Zip, name: &str) -> Result<String, Error> {
    let mut out = String::new();
    zip.by_name(name).map_err(zip_error)?.read_to_string(&mut out).map_err(|_| Error::FileCorrupt)?;
    Ok(out)
}

/// Ghi các sheet, theo thứ tự từng dòng.
struct Output<'a> {
    path: &'a Path,
    zip: ZipWriter<BufWriter<File>>,
    max_rows: u32,
    sheets: Vec<Stored>,
    texts: Vec<TextPart>,
    current: Current,
}

/// Sheet đang ghi.
#[derive(Default)]
struct Current {
    name: String,
    /// Dòng đầu tiên có chữ, đếm như Excel.
    first_row: Option<u32>,
    /// Số dòng đã xong, tính từ `first_row`.
    done: u32,
    cells: Vec<Cell>,
    lines: String,
    /// Chữ của khúc này, để tìm.
    text: String,
    first_column: Option<u32>,
    /// Theo cột tính từ A.
    widths: Vec<u16>,
    truncated: bool,
}

impl<'a> Output<'a> {
    fn create(path: &'a Path, max_rows: u32) -> Result<Self, Error> {
        let file = File::create(path).map_err(|e| Error::Io { path: path.to_owned(), reason: e.to_string() })?;
        let zip = ZipWriter::new(BufWriter::new(file));
        Ok(Output { path, zip, max_rows, sheets: Vec::new(), texts: Vec::new(), current: Current::default() })
    }

    fn sheet(&mut self, name: &str) {
        self.current = Current { name: name.to_owned(), ..Default::default() };
    }

    /// Thêm một ô. Các ô phải theo thứ tự dòng. `false` là đã đủ số dòng, không cần đọc tiếp.
    fn cell(&mut self, row: u32, column: u32, text: String, number: bool) -> Result<bool, Error> {
        if text.is_empty() {
            return Ok(true);
        }
        let first = *self.current.first_row.get_or_insert(row);
        let at = row.checked_sub(first).ok_or(Error::FileCorrupt)?;
        if at >= self.max_rows {
            self.current.truncated = true;
            return Ok(false);
        }
        while self.current.done < at {
            self.end_row()?;
        }
        let c = &mut self.current;
        c.first_column = Some(c.first_column.map_or(column, |f| f.min(column)));
        if c.widths.len() <= column as usize {
            c.widths.resize(column as usize + 1, 0);
        }
        let longest = text.lines().map(text::char_count).max().unwrap_or(0).min(MAX_WIDTH) as u16;
        let width = &mut c.widths[column as usize];
        *width = longest.max(*width);
        c.cells.push(Cell(column, text, number));
        Ok(true)
    }

    fn end_row(&mut self) -> Result<(), Error> {
        let c = &mut self.current;
        c.lines.push_str(&serde_json::to_string(&c.cells).expect("ô luôn đổi được ra JSON"));
        c.lines.push('\n');
        for (i, cell) in c.cells.drain(..).enumerate() {
            c.text.push_str(if i > 0 { "\t" } else { "" });
            // Mỗi dòng của sheet là một dòng chữ, nên ô có xuống dòng thì đổi thành dấu cách.
            c.text.push_str(&cell.1.replace(['\r', '\n', '\t'], " "));
        }
        c.text.push('\n');
        c.done += 1;
        if c.done.is_multiple_of(CHUNK) { self.end_chunk() } else { Ok(()) }
    }

    fn end_chunk(&mut self) -> Result<(), Error> {
        let sheet = self.sheets.len() as u32 + 1;
        let chunk = (self.current.done - 1) / CHUNK;
        let lines = std::mem::take(&mut self.current.lines);
        self.write(&format!("{sheet}/{chunk}"), &lines)?;
        let body = std::mem::take(&mut self.current.text);
        if !body.trim().is_empty() {
            // Với bảng tính, `char_start` là dòng đầu của khúc, để tìm kiếm nhảy tới đúng chỗ trong sheet.
            self.texts.push(TextPart {
                page_no: Some(sheet),
                char_start: u64::from(chunk * CHUNK),
                body: body.trim_end().to_owned(),
            });
        }
        Ok(())
    }

    fn end_sheet(&mut self) -> Result<(), Error> {
        if !self.current.cells.is_empty() {
            self.end_row()?;
        }
        if !self.current.lines.is_empty() {
            self.end_chunk()?;
        }
        let c = std::mem::take(&mut self.current);
        let first_column = c.first_column.unwrap_or(0);
        let widths = c.widths.get(first_column as usize..).unwrap_or_default().to_vec();
        let info = SheetInfo { name: c.name, rows: c.done, widths, truncated: c.truncated };
        self.sheets.push(Stored { info, first_column });
        Ok(())
    }

    fn write(&mut self, name: &str, body: &str) -> Result<(), Error> {
        let io = |reason: String| Error::Io { path: self.path.to_owned(), reason };
        self.zip.start_file(name, SimpleFileOptions::default()).map_err(|e| io(e.to_string()))?;
        self.zip.write_all(body.as_bytes()).map_err(|e| io(e.to_string()))
    }

    fn finish(mut self) -> Result<(u32, Vec<TextPart>), Error> {
        let info = serde_json::to_string(&self.sheets).expect("danh sách sheet luôn đổi được ra JSON");
        self.write(INFO, &info)?;
        let io = |reason: String| Error::Io { path: self.path.to_owned(), reason };
        let file = self.zip.finish().map_err(|e| io(e.to_string()))?;
        let file = file.into_inner().map_err(|e| io(e.to_string()))?;
        file.sync_all().map_err(|e| io(e.to_string()))?;
        Ok((self.sheets.len() as u32, self.texts))
    }
}

fn xlsx(source: &Path, out: &mut Output<'_>, region: &Region) -> Result<(), Error> {
    let failed = |e: XlsxError| if matches!(e, XlsxError::Password) { Error::FilePassword } else { Error::FileCorrupt };
    let file = File::open(source).map_err(|_| Error::FileCorrupt)?;
    let mut book: Xlsx<_> = Xlsx::new(BufReader::new(file)).map_err(failed)?;
    let is_1904 = book.has_1904_epoch();
    let names: Vec<String> = book.sheets_metadata().iter().filter(|s| is_visible(s)).map(|s| s.name.clone()).collect();
    for name in names {
        out.sheet(&name);
        let mut cells = book.worksheet_cells_reader(&name).map_err(failed)?;
        // Tính sẵn mã định dạng của từng kiểu ô, thay vì tính lại cho từng ô.
        let codes: Vec<String> = cells
            .styles()
            .iter()
            .map(|s| s.number_format.as_ref().map_or_else(String::new, |f| local_code(f.format_id, &f.format_code, region)))
            .collect();
        while let Some((cell, style)) = cells.next_cell_with_style_id().map_err(failed)? {
            let (row, column) = cell.get_position();
            let code = codes.get(style).map_or("", String::as_str);
            let (text, number) = shown(cell.get_value(), code, is_1904, region);
            if !out.cell(row, column, text, number)? {
                break;
            }
        }
        out.end_sheet()?;
    }
    Ok(())
}

fn xls(source: &Path, out: &mut Output<'_>, region: &Region) -> Result<(), Error> {
    let failed = |e: XlsError| if matches!(e, XlsError::Password) { Error::FilePassword } else { Error::FileCorrupt };
    let file = File::open(source).map_err(|_| Error::FileCorrupt)?;
    let mut book: Xls<_> = Xls::new(BufReader::new(file)).map_err(failed)?;
    let is_1904 = book.has_1904_epoch();
    let formats = biff::formats(source, region);
    let sheets = book.sheets_metadata().to_vec();
    for (i, sheet) in sheets.iter().enumerate().filter(|(_, s)| is_visible(s)) {
        out.sheet(&sheet.name);
        let range = book.worksheet_range(&sheet.name).map_err(failed)?;
        let (top, left) = range.start().unwrap_or_default();
        for (row, column, value) in range.used_cells() {
            let (row, column) = (top + row as u32, left + column as u32);
            let code = formats.as_ref().map_or("", |f| f.code(i, row, column));
            let (text, number) = shown(&borrowed(value), code, is_1904, region);
            if !out.cell(row, column, text, number)? {
                break;
            }
        }
        out.end_sheet()?;
    }
    Ok(())
}

fn csv(source: &Path, out: &mut Output<'_>) -> Result<(), Error> {
    let bytes = std::fs::read(source).map_err(|_| Error::FileCorrupt)?;
    let text = text::decode(&bytes).ok_or(Error::FileCorrupt)?;
    let (delimiter, text) = delimiter(&text);
    out.sheet("CSV");
    let mut reader =
        csv::ReaderBuilder::new().has_headers(false).flexible(true).delimiter(delimiter).from_reader(text.as_bytes());
    let mut record = csv::StringRecord::new();
    let mut row = 0;
    'rows: while reader.read_record(&mut record).map_err(|_| Error::FileCorrupt)? {
        for (column, value) in record.iter().enumerate() {
            if !out.cell(row, column as u32, value.to_owned(), false)? {
                break 'rows;
            }
        }
        row += 1;
    }
    out.end_sheet()
}

/// Dấu ngăn cột của .csv, và phần chữ sau dòng `sep=` mà Excel hay ghi ở đầu file.
/// Chọn dấu có số lần giống dòng đầu ở nhiều dòng nhất, trong 50 dòng đầu; dấu nằm trong ngoặc kép không tính.
fn delimiter(text: &str) -> (u8, &str) {
    if let Some((first, rest)) = text.split_once('\n')
        && let [b's' | b'S', b'e' | b'E', b'p' | b'P', b'=', d] = first.trim_end_matches('\r').as_bytes()
    {
        return (*d, rest);
    }
    const CANDIDATES: [u8; 3] = *b",;\t";
    let mut counts: Vec<[usize; 3]> = Vec::new();
    let (mut line, mut quoted) = ([0; 3], false);
    for b in text.bytes().chain(*b"\n") {
        match b {
            b'"' => quoted = !quoted,
            b'\n' if !quoted => {
                counts.push(std::mem::take(&mut line));
                if counts.len() == 50 {
                    break;
                }
            }
            _ if !quoted => {
                if let Some(i) = CANDIDATES.iter().position(|d| *d == b) {
                    line[i] += 1;
                }
            }
            _ => {}
        }
    }
    let score = |i: usize| {
        let first = counts.first().map_or(0, |l| l[i]);
        let same = if first > 0 { counts.iter().filter(|l| l[i] == first).count() } else { 0 };
        (same, counts.iter().map(|l| l[i]).sum::<usize>())
    };
    // Bằng nhau thì theo thứ tự phẩy, chấm phẩy, tab.
    let best = (0..3).rev().max_by_key(|i| score(*i)).expect("có ba dấu");
    (CANDIDATES[best], text)
}

/// Sheet đang ẩn trong Excel, và sheet chỉ có biểu đồ hay macro, thì không hiện.
fn is_visible(s: &calamine::Sheet) -> bool {
    s.visible == SheetVisible::Visible && s.typ == SheetType::WorkSheet
}

/// Mã 14 và 22 là "ngày ngắn theo Windows": Excel không dùng mã ghi trong file cho hai số này.
fn local_code(id: Option<u32>, code: &str, region: &Region) -> String {
    match id {
        Some(14) => region.short_date.clone(),
        Some(22) => format!("{} h:mm", region.short_date),
        // Tài liệu ECMA-376 ghi `mmss.0`, còn Excel thật hiện có dấu hai chấm.
        Some(47) => "mm:ss.0".to_owned(),
        _ => code.to_owned(),
    }
}

fn borrowed(value: &Data) -> DataRef<'_> {
    match value {
        Data::Int(v) => DataRef::Int(*v),
        Data::Float(v) => DataRef::Float(*v),
        Data::String(v) => DataRef::SharedString(v),
        Data::Bool(v) => DataRef::Bool(*v),
        Data::DateTime(v) => DataRef::DateTime(*v),
        Data::DateTimeIso(v) => DataRef::DateTimeIso(v.clone()),
        Data::DurationIso(v) => DataRef::DurationIso(v.clone()),
        Data::Error(v) => DataRef::Error(v.clone()),
        Data::Empty => DataRef::Empty,
    }
}

/// Chữ hiện trong ô, và có phải số không.
fn shown(value: &DataRef<'_>, code: &str, is_1904: bool, region: &Region) -> (String, bool) {
    let number = |v: f64| (numfmt::format(v, code, is_1904, region), true);
    match value {
        DataRef::Int(v) => number(*v as f64),
        DataRef::Float(v) => number(*v),
        DataRef::DateTime(v) => number(v.as_f64()),
        DataRef::String(v) => (numfmt::format_text(v, code), false),
        DataRef::SharedString(v) => (numfmt::format_text(v, code), false),
        DataRef::Bool(v) => (if *v { "TRUE" } else { "FALSE" }.to_owned(), false),
        DataRef::DateTimeIso(v) => (v.replacen('T', " ", 1), true),
        DataRef::DurationIso(v) => (v.clone(), true),
        DataRef::Error(e) => (e.to_string(), false),
        DataRef::Empty => (String::new(), false),
    }
}

#[cfg(test)]
mod tests;
