//! Mã định dạng số trong .xls, đọc thẳng từ các bản ghi BIFF vì thư viện đọc .xls không cho biết.
//! Tài liệu: MS-XLS 2.4 của Microsoft. Đọc không được thì ô vẫn hiện, chỉ mất định dạng.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;

use super::local_code;
use crate::platform::Region;

pub struct Formats {
    /// Mã định dạng của từng kiểu ô (XF).
    codes: Vec<String>,
    /// Kiểu ô của từng ô, theo thứ tự sheet trong file.
    sheets: Vec<HashMap<(u32, u32), u16>>,
}

impl Formats {
    pub fn code(&self, sheet: usize, row: u32, column: u32) -> &str {
        let xf = self.sheets.get(sheet).and_then(|s| s.get(&(row, column)));
        xf.and_then(|xf| self.codes.get(usize::from(*xf))).map_or("", String::as_str)
    }
}

pub fn formats(source: &Path, region: &Region) -> Option<Formats> {
    let mut file = cfb::CompoundFile::open(BufReader::new(File::open(source).ok()?)).ok()?;
    let name = if file.exists("Workbook") { "Workbook" } else { "Book" };
    let mut data = Vec::new();
    file.open_stream(name).ok()?.read_to_end(&mut data).ok()?;

    let mut custom: HashMap<u16, String> = HashMap::new();
    let mut xfs = Vec::new();
    let mut starts = Vec::new();
    let mut old = false;
    for (kind, r) in Records(&data) {
        match kind {
            BOF => old = u16_at(r, 0) != Some(0x0600),
            0x0085 => starts.extend(u32_at(r, 0)),
            0x00E0 => xfs.push(u16_at(r, 2)?),
            0x041E => {
                if let (Some(id), Some(code)) = (u16_at(r, 0), r.get(2..).and_then(|b| string(b, old))) {
                    custom.insert(id, code);
                }
            }
            EOF => break,
            _ => {}
        }
    }
    let codes = xfs
        .into_iter()
        .map(|id| local_code(Some(id.into()), custom.get(&id).map_or_else(|| builtin(id), String::as_str), region))
        .collect();
    let sheets = starts.into_iter().map(|at| cells(data.get(at as usize..).unwrap_or_default())).collect();
    Some(Formats { codes, sheets })
}

const BOF: u16 = 0x0809;
const EOF: u16 = 0x000A;

/// Kiểu ô của từng ô trong một sheet. Biểu đồ nhúng nằm giữa một cặp BOF, EOF riêng thì bỏ qua.
fn cells(sheet: &[u8]) -> HashMap<(u32, u32), u16> {
    let mut out = HashMap::new();
    let mut depth = 0;
    for (kind, r) in Records(sheet) {
        match kind {
            BOF => depth += 1,
            EOF => {
                depth -= 1;
                if depth <= 0 {
                    break;
                }
            }
            // FORMULA, LABEL, NUMBER, RK, LABELSST, RSTRING, BOOLERR: dòng, cột, kiểu ô.
            0x0006 | 0x0204 | 0x0203 | 0x027E | 0x00FD | 0x00D6 | 0x0205 if depth == 1 => {
                if let (Some(row), Some(column), Some(xf)) = (u16_at(r, 0), u16_at(r, 2), u16_at(r, 4)) {
                    out.insert((row.into(), column.into()), xf);
                }
            }
            // MULRK: dòng, cột đầu, rồi (kiểu ô, số) cho từng cột, cuối cùng là cột cuối.
            0x00BD if depth == 1 => {
                if let (Some(row), Some(first)) = (u16_at(r, 0), u16_at(r, 2)) {
                    for (i, pair) in r[4..].as_chunks::<6>().0.iter().enumerate() {
                        out.insert((row.into(), u32::from(first) + i as u32), u16_at(pair, 0).unwrap_or(0));
                    }
                }
            }
            _ => {}
        }
    }
    out
}

/// Các bản ghi nối nhau: loại 2 byte, độ dài 2 byte, rồi dữ liệu.
struct Records<'a>(&'a [u8]);

impl<'a> Iterator for Records<'a> {
    type Item = (u16, &'a [u8]);

    fn next(&mut self) -> Option<Self::Item> {
        let (kind, len) = (u16_at(self.0, 0)?, usize::from(u16_at(self.0, 2)?));
        let data = self.0.get(4..4 + len)?;
        self.0 = &self.0[4 + len..];
        Some((kind, data))
    }
}

fn u16_at(b: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(b.get(at..at + 2)?.try_into().ok()?))
}

fn u32_at(b: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(b.get(at..at + 4)?.try_into().ok()?))
}

/// Chuỗi có độ dài đứng trước. Excel 97 trở lên: độ dài 2 byte, cờ 1 byte, chữ 1 hay 2 byte. Đời cũ: độ dài 1 byte.
fn string(b: &[u8], old: bool) -> Option<String> {
    let latin = |b: &[u8]| b.iter().map(|c| char::from(*c)).collect();
    if old {
        return b.get(1..1 + usize::from(*b.first()?)).map(latin);
    }
    let len = usize::from(u16_at(b, 0)?);
    if b.get(2)? & 1 == 0 {
        return b.get(3..3 + len).map(latin);
    }
    let units: Vec<u16> = b.get(3..3 + len * 2)?.as_chunks::<2>().0.iter().map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
    Some(String::from_utf16_lossy(&units))
}

/// Mã của các định dạng có sẵn, ECMA-376 phần 18.8.30. File chỉ ghi số thứ tự.
fn builtin(id: u16) -> &'static str {
    match id {
        1 => "0",
        2 => "0.00",
        3 => "#,##0",
        4 => "#,##0.00",
        5 | 6 => "\"$\"#,##0_);(\"$\"#,##0)",
        7 | 8 => "\"$\"#,##0.00_);(\"$\"#,##0.00)",
        9 => "0%",
        10 => "0.00%",
        11 => "0.00E+00",
        12 => "# ?/?",
        13 => "# ??/??",
        14 => "m/d/yyyy",
        15 => "d-mmm-yy",
        16 => "d-mmm",
        17 => "mmm-yy",
        18 => "h:mm AM/PM",
        19 => "h:mm:ss AM/PM",
        20 => "h:mm",
        21 => "h:mm:ss",
        22 => "m/d/yyyy h:mm",
        37 | 38 => "#,##0_);(#,##0)",
        39 | 40 => "#,##0.00_);(#,##0.00)",
        41 => "_(* #,##0_);_(* (#,##0);_(* \"-\"_);_(@_)",
        42 => "_(\"$\"* #,##0_);_(\"$\"* (#,##0);_(\"$\"* \"-\"_);_(@_)",
        43 => "_(* #,##0.00_);_(* (#,##0.00);_(* \"-\"??_);_(@_)",
        44 => "_(\"$\"* #,##0.00_);_(\"$\"* (#,##0.00);_(\"$\"* \"-\"??_);_(@_)",
        45 => "mm:ss",
        46 => "[h]:mm:ss",
        47 => "mm:ss.0",
        48 => "##0.0E+0",
        49 => "@",
        _ => "",
    }
}
