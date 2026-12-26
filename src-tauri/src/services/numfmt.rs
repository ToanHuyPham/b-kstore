//! Hiện một số theo mã định dạng của Excel (US-42), ví dụ `#,##0.00 "₫"`, `0%`, `dd/mm/yyyy`.
//! Dấu thập phân và dấu ngăn hàng nghìn theo Windows, như Excel trên cùng máy.
//!
//! Không làm: màu (`[Red]`), phân số (`# ?/?` hiện thành số thập phân), lịch khác dương lịch.

use crate::platform::Region;

/// `value` hiện theo `code`. `is_1904` là file tính ngày từ năm 1904 (Excel cho Mac đời cũ).
pub fn format(value: f64, code: &str, is_1904: bool, region: &Region) -> String {
    if !value.is_finite() {
        return String::new();
    }
    let sections: Vec<Section> = split_sections(code).into_iter().map(Section::parse).collect();
    let (section, value) = pick(&sections, value);
    if section.tokens.is_empty() {
        // Mục trống nghĩa là cố ý không hiện, ví dụ `0;;` giấu số âm và số 0.
        return if sections.len() > 1 { String::new() } else { general(value, region) };
    }
    if section.is_date() {
        return date(value, section, is_1904, region);
    }
    number(value, section, region)
}

/// Chữ trong ô, theo mục thứ tư của mã, ví dụ `;;;"Mã "@`. Phần lớn ô không có thì giữ nguyên chữ.
pub fn format_text(text: &str, code: &str) -> String {
    let sections = split_sections(code);
    let section = match sections.as_slice() {
        [_, _, _, fourth, ..] => fourth,
        [only] if only.contains('@') => only,
        _ => return text.to_owned(),
    };
    let mut out = String::new();
    for t in Section::parse(section).tokens {
        match t {
            Token::Text(s) => out.push_str(&s),
            Token::At => out.push_str(text),
            _ => {}
        }
    }
    out
}

#[derive(Debug, Clone, PartialEq)]
enum Token {
    Text(String),
    /// `0`, `#` hoặc `?`.
    Digit(char),
    Point,
    Comma,
    Percent,
    /// `E+` hoặc `E-`; `true` là luôn hiện dấu cộng.
    Exp(bool),
    /// Phân số.
    Slash,
    At,
    General,
    /// Phần của ngày giờ: `yyyy`, `mm`, `h`...
    Date(char, usize),
    /// `[h]`, `[mm]`, `[ss]`: tổng số giờ, phút, giây.
    Elapsed(char, usize),
    AmPm(bool),
}

#[derive(Debug, Default)]
struct Section {
    tokens: Vec<Token>,
    condition: Option<(String, f64)>,
}

/// Tách theo `;`, bỏ qua dấu nằm trong ngoặc kép, ngoặc vuông hay sau `\`.
fn split_sections(code: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let (mut start, mut quoted, mut bracket, mut escaped) = (0, false, false, false);
    for (i, c) in code.char_indices() {
        if std::mem::take(&mut escaped) {
            continue;
        }
        match c {
            '\\' if !quoted => escaped = true,
            '"' if !bracket => quoted = !quoted,
            '[' if !quoted => bracket = true,
            ']' if !quoted => bracket = false,
            ';' if !quoted && !bracket => {
                parts.push(&code[start..i]);
                start = i + 1;
            }
            _ => {}
        }
    }
    parts.push(&code[start..]);
    parts
}

impl Section {
    fn parse(code: &str) -> Section {
        let mut s = Section::default();
        let chars: Vec<char> = code.chars().collect();
        let mut i = 0;
        while i < chars.len() {
            let c = chars[i];
            let run = chars[i..].iter().take_while(|x| x.eq_ignore_ascii_case(&c)).count();
            let rest_is = |word: &str| {
                let w: Vec<char> = word.chars().collect();
                chars.len() >= i + w.len() && chars[i..i + w.len()].iter().zip(&w).all(|(a, b)| a.eq_ignore_ascii_case(b))
            };
            let mut step = 1;
            match c {
                '"' => {
                    let text: String = chars[i + 1..].iter().take_while(|x| **x != '"').collect();
                    step = text.chars().count() + 2;
                    s.text(&text);
                }
                '\\' | '!' => {
                    if let Some(x) = chars.get(i + 1) {
                        s.text(&x.to_string());
                    }
                    step = 2;
                }
                // `_x` chừa chỗ rộng bằng ký tự x, `*x` lấp đầy ô bằng ký tự x.
                '_' => {
                    s.text(" ");
                    step = 2;
                }
                '*' => step = 2,
                '[' => {
                    let inner: String = chars[i + 1..].iter().take_while(|x| **x != ']').collect();
                    step = inner.chars().count() + 2;
                    s.bracket(&inner);
                }
                '0' | '#' | '?' => s.tokens.push(Token::Digit(c)),
                '.' => s.tokens.push(Token::Point),
                ',' => s.tokens.push(Token::Comma),
                '%' => s.tokens.push(Token::Percent),
                '@' => s.tokens.push(Token::At),
                '/' => s.tokens.push(Token::Slash),
                'E' | 'e' if matches!(chars.get(i + 1), Some('+' | '-')) => {
                    s.tokens.push(Token::Exp(chars[i + 1] == '+'));
                    step = 2;
                }
                _ if rest_is("general") => {
                    s.tokens.push(Token::General);
                    step = 7;
                }
                _ if rest_is("am/pm") => {
                    s.tokens.push(Token::AmPm(true));
                    step = 5;
                }
                _ if rest_is("a/p") => {
                    s.tokens.push(Token::AmPm(false));
                    step = 3;
                }
                'y' | 'Y' | 'm' | 'M' | 'd' | 'D' | 'h' | 'H' | 's' | 'S' => {
                    s.tokens.push(Token::Date(c.to_ascii_lowercase(), run));
                    step = run;
                }
                _ => s.text(&c.to_string()),
            }
            i += step;
        }
        if s.is_date() {
            // Trong ngày tháng, `/` `.` `,` chỉ là chữ; `.00` sau giây là phần lẻ của giây.
            for t in &mut s.tokens {
                let text = match t {
                    Token::Slash => "/",
                    Token::Comma => ",",
                    _ => continue,
                };
                *t = Token::Text(text.into());
            }
        }
        s
    }

    fn text(&mut self, text: &str) {
        if let Some(Token::Text(last)) = self.tokens.last_mut() {
            last.push_str(text);
        } else {
            self.tokens.push(Token::Text(text.into()));
        }
    }

    /// `[$₫-42A]` là ký hiệu tiền, `[>=100]` là điều kiện, `[h]` là tổng số giờ; còn lại là màu hay ngôn ngữ, bỏ qua.
    fn bracket(&mut self, inner: &str) {
        if let Some(currency) = inner.strip_prefix('$') {
            let symbol = currency.split('-').next().unwrap_or_default();
            if !symbol.is_empty() {
                self.text(symbol);
            }
            return;
        }
        let op_len = inner.chars().take_while(|c| "<>=".contains(*c)).count();
        if op_len > 0 {
            if let Ok(n) = inner[op_len..].trim().parse() {
                self.condition = Some((inner[..op_len].to_owned(), n));
            }
            return;
        }
        let lower = inner.to_ascii_lowercase();
        if let Some(c @ ('h' | 'm' | 's')) = lower.chars().next()
            && lower.chars().all(|x| x == c)
        {
            self.tokens.push(Token::Elapsed(c, lower.len()));
        }
    }

    fn is_date(&self) -> bool {
        self.tokens.iter().any(|t| matches!(t, Token::Date(..) | Token::Elapsed(..)))
    }
}

/// Mục dùng cho `value`, và giá trị cần hiện: mục riêng cho số âm tự lo dấu trừ, nên nhận số dương.
fn pick(sections: &[Section], value: f64) -> (&Section, f64) {
    let holds = |s: &Section| {
        s.condition.as_ref().is_none_or(|(op, n)| match op.as_str() {
            "<" => value < *n,
            "<=" => value <= *n,
            ">" => value > *n,
            ">=" => value >= *n,
            "=" => value == *n,
            "<>" => value != *n,
            _ => true,
        })
    };
    if sections.iter().any(|s| s.condition.is_some()) {
        let numeric = &sections[..sections.len().min(3)];
        return (numeric.iter().find(|s| holds(s)).unwrap_or(&numeric[numeric.len() - 1]), value);
    }
    match sections {
        [_, negative, ..] if value < 0.0 => (negative, -value),
        [_, _, zero, ..] if value == 0.0 => (zero, value),
        _ => (&sections[0], value),
    }
}

/// Các chữ số có nghĩa (tối đa 15, như Excel) và vị trí dấu phẩy: `0,d1d2d3… × 10^exp`. Số 0 thì danh sách trống.
fn digits(value: f64) -> (Vec<u8>, i32) {
    if value == 0.0 {
        return (Vec::new(), 0);
    }
    let s = std::format!("{:.14e}", value.abs());
    let (mantissa, exp) = s.split_once('e').expect("Rust luôn viết số mũ");
    let mut d: Vec<u8> = mantissa.bytes().filter(u8::is_ascii_digit).map(|b| b - b'0').collect();
    while d.last() == Some(&0) {
        d.pop();
    }
    (d, exp.parse::<i32>().expect("số mũ là số nguyên") + 1)
}

/// Làm tròn tới `places` chữ số sau dấu phẩy, 5 thì làm tròn lên như Excel. Trả về phần nguyên (không có số 0 thừa) và phần lẻ.
fn rounded(value: f64, places: usize) -> (Vec<u8>, Vec<u8>) {
    let (d, exp) = digits(value);
    let at = |i: i32| if i < 0 { 0 } else { d.get(i as usize).copied().unwrap_or(0) };
    let whole = exp.max(0);
    let mut all: Vec<u8> = (0..whole).map(at).chain((0..places as i32).map(|i| at(exp + i))).collect();
    if at(exp + places as i32) >= 5 {
        let mut i = all.len();
        loop {
            if i == 0 {
                all.insert(0, 1);
                break;
            }
            i -= 1;
            if all[i] == 9 {
                all[i] = 0;
            } else {
                all[i] += 1;
                break;
            }
        }
    }
    let fraction = all.split_off(all.len() - places);
    let zeros = all.iter().take_while(|x| **x == 0).count();
    (all.split_off(zeros), fraction)
}

fn as_text(digits: &[u8]) -> String {
    digits.iter().map(|d| char::from(b'0' + d)).collect()
}

/// Định dạng General: đủ chữ số có nghĩa, không có số 0 thừa. Số nguyên dài hiện đủ, vì hay là số tài khoản, mã số.
fn general(value: f64, region: &Region) -> String {
    let sign = if value < 0.0 { "-" } else { "" };
    let abs = value.abs();
    if value.fract() == 0.0 && abs < 1e15 {
        return std::format!("{value:.0}").replace("-0", if value == 0.0 { "0" } else { "-0" });
    }
    if !(1e-9..1e11).contains(&abs) {
        let (d, exp) = digits(abs);
        let mut mantissa = as_text(&d[..d.len().min(6)]);
        if mantissa.len() > 1 {
            mantissa.insert(1, region.decimal);
        }
        return std::format!("{sign}{mantissa}E{}{:02}", if exp > 0 { '+' } else { '-' }, (exp - 1).abs());
    }
    let whole_len = digits(abs).1.max(1) as usize;
    let (whole, mut fraction) = rounded(abs, 10usize.saturating_sub(whole_len));
    while fraction.last() == Some(&0) {
        fraction.pop();
    }
    let whole = if whole.is_empty() { "0".to_owned() } else { as_text(&whole) };
    if fraction.is_empty() { sign.to_owned() + &whole } else { std::format!("{sign}{whole}{}{}", region.decimal, as_text(&fraction)) }
}

fn number(value: f64, section: &Section, region: &Region) -> String {
    let tokens = &section.tokens;
    // Mục riêng cho số âm nhận số dương, nên tới đây còn âm thì tự thêm dấu trừ.
    let mut out = String::new();
    if !tokens.iter().any(|t| matches!(t, Token::Digit(_))) {
        let shown = general(value.abs(), region);
        for t in tokens {
            match t {
                Token::Text(s) => out.push_str(s),
                Token::General | Token::At => out.push_str(&shown),
                Token::Percent => out.push('%'),
                Token::Slash => out.push('/'),
                Token::Comma => out.push(','),
                Token::Point => out.push(region.decimal),
                _ => {}
            }
        }
        return if value < 0.0 { "-".to_owned() + &out } else { out };
    }
    if tokens.contains(&Token::Slash) {
        return general(value, region);
    }

    let exp_at = tokens.iter().position(|t| matches!(t, Token::Exp(_)));
    let mantissa_end = exp_at.unwrap_or(tokens.len());
    let point = tokens[..mantissa_end].iter().position(|t| *t == Token::Point);
    let is_digit = |t: &Token| matches!(t, Token::Digit(_));
    let whole_end = point.unwrap_or(mantissa_end);
    let last_digit = tokens[..mantissa_end].iter().rposition(is_digit).unwrap_or(0);
    let last_whole = tokens[..whole_end].iter().rposition(is_digit);
    let first_whole = tokens[..whole_end].iter().position(is_digit);
    let grouped = matches!((first_whole, last_whole), (Some(a), Some(b)) if tokens[a..b].contains(&Token::Comma));
    // Dấu phẩy ngay sau chữ số cuối: mỗi dấu chia cho 1000.
    let mut scale = 0i32;
    for anchor in [Some(last_digit), last_whole].into_iter().flatten().collect::<std::collections::BTreeSet<_>>() {
        scale -= 3 * tokens[anchor + 1..mantissa_end].iter().take_while(|t| **t == Token::Comma).count() as i32;
    }
    scale += 2 * tokens.iter().filter(|t| **t == Token::Percent).count() as i32;
    let mut v = value.abs() * 10f64.powi(scale);
    let places = point.map_or(0, |p| tokens[p..mantissa_end].iter().filter(|t| is_digit(t)).count());

    let mut exponent = 0;
    if exp_at.is_some() && v != 0.0 {
        let width = tokens[..whole_end].iter().filter(|t| is_digit(t)).count().max(1) as i32;
        exponent = digits(v).1 - 1;
        exponent -= if width > 1 { exponent.rem_euclid(width) } else { 0 };
        v /= 10f64.powi(exponent);
        if width == 1 && rounded(v, places).0.len() > 1 {
            exponent += 1;
            v /= 10.0;
        }
    }

    let (whole, fraction) = rounded(v, places);
    if value < 0.0 && (!whole.is_empty() || fraction.iter().any(|d| *d != 0)) {
        out.push('-');
    }
    let slots = tokens[..whole_end].iter().filter(|t| is_digit(t)).count();
    // Chỗ còn trống ở đầu: `0` thành số 0, `?` thành dấu cách, `#` thì bỏ.
    let mut slot = 0;
    // Ký tự thứ mấy tính từ phải, để đặt dấu ngăn hàng nghìn.
    let push_whole = |out: &mut String, c: char, from_right: usize| {
        out.push(c);
        if grouped && c.is_ascii_digit() && from_right > 0 && from_right.is_multiple_of(3) {
            out.push(region.thousand);
        }
    };
    let mut frac = fraction.iter().enumerate();
    let keep = fraction.iter().rposition(|d| *d != 0).map_or(0, |i| i + 1);
    for (i, t) in tokens.iter().enumerate() {
        match t {
            Token::Text(s) => out.push_str(s),
            Token::Percent => out.push('%'),
            Token::Digit(kind) if i < whole_end => {
                let from_right = slots - 1 - slot;
                if slot == 0 && whole.len() > slots {
                    // Chỗ đầu tiên nhận hết các chữ số thừa ra.
                    for (k, d) in whole[..whole.len() - slots].iter().enumerate() {
                        push_whole(&mut out, char::from(b'0' + d), whole.len() - 1 - k);
                    }
                }
                match (whole.len().checked_sub(from_right + 1), kind) {
                    (Some(k), _) => push_whole(&mut out, char::from(b'0' + whole[k]), from_right),
                    (None, '0') => push_whole(&mut out, '0', from_right),
                    (None, '?') => out.push(' '),
                    (None, _) => {}
                }
                slot += 1;
            }
            Token::Digit(kind) if i < mantissa_end => {
                let (k, d) = frac.next().expect("mỗi chỗ sau dấu phẩy có một chữ số");
                match kind {
                    _ if k < keep || *kind == '0' => out.push(char::from(b'0' + d)),
                    '?' => out.push(' '),
                    _ => {}
                }
            }
            Token::Point if Some(i) == point => out.push(region.decimal),
            Token::Exp(plus) => {
                let width = tokens[i..].iter().filter(|t| is_digit(t)).count();
                let sign = if exponent < 0 { "-" } else if *plus { "+" } else { "" };
                out.push_str(&std::format!("E{sign}{:0width$}", exponent.abs()));
            }
            _ => {}
        }
    }
    out
}

fn date(value: f64, section: &Section, is_1904: bool, region: &Region) -> String {
    // Excel không hiện được ngày âm.
    if value < 0.0 && !is_1904 {
        return general(value, region);
    }
    let tokens = &section.tokens;
    // Số chữ số lẻ của giây: `ss.00`.
    let sub = tokens
        .iter()
        .position(|t| *t == Token::Point)
        .map_or(0, |p| tokens[p..].iter().skip(1).take_while(|t| matches!(t, Token::Digit(_))).count().min(3));
    let unit = 10i64.pow(sub as u32);
    let has_seconds = tokens.iter().any(|t| matches!(t, Token::Date('s', _) | Token::Elapsed('s', _)));
    // Có hiện giây thì làm tròn tới giây, không thì cắt: 23:59:59,9 hiện h:mm là 23:59.
    let total = value * 86_400.0 * unit as f64;
    let ticks = if has_seconds { total.round() } else { (total + 0.5).floor() } as i64;
    let seconds = ticks.div_euclid(unit);
    let (days, second_of_day) = (seconds.div_euclid(86_400), seconds.rem_euclid(86_400));
    let (y, m, d, weekday) = civil(days, is_1904);
    let (hour, minute, second) = (second_of_day / 3600, second_of_day / 60 % 60, second_of_day % 60);
    let twelve = tokens.iter().any(|t| matches!(t, Token::AmPm(_)));

    const MONTHS: [&str; 12] = [
        "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
    ];
    const DAYS: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    let mut out = String::new();
    let mut after_point = false;
    for (i, t) in tokens.iter().enumerate() {
        match t {
            Token::Text(s) => out.push_str(s),
            Token::Date('y', n) => out.push_str(&if *n <= 2 { std::format!("{:02}", y % 100) } else { std::format!("{y:04}") }),
            Token::Date('d', n) => out.push_str(&match n {
                1 => d.to_string(),
                2 => std::format!("{d:02}"),
                3 => DAYS[weekday][..3].to_owned(),
                _ => DAYS[weekday].to_owned(),
            }),
            Token::Date('m', n) if is_minute(tokens, i) => out.push_str(&pad(minute, *n)),
            Token::Date('m', n) => out.push_str(&match n {
                1 => m.to_string(),
                2 => std::format!("{m:02}"),
                3 => MONTHS[m as usize - 1][..3].to_owned(),
                4 => MONTHS[m as usize - 1].to_owned(),
                _ => MONTHS[m as usize - 1][..1].to_owned(),
            }),
            Token::Date('h', n) => {
                let h = if twelve { (hour + 11) % 12 + 1 } else { hour };
                out.push_str(&pad(h, *n));
            }
            Token::Date('s', n) => out.push_str(&pad(second, *n)),
            Token::Elapsed(c, n) => {
                let amount = seconds / match c {
                    'h' => 3600,
                    'm' => 60,
                    _ => 1,
                };
                out.push_str(&std::format!("{amount:0n$}"));
            }
            Token::AmPm(long) => out.push_str(match (hour < 12, long) {
                (true, true) => "AM",
                (false, true) => "PM",
                (true, false) => "A",
                (false, false) => "P",
            }),
            Token::Point if sub > 0 && !after_point => {
                after_point = true;
                out.push(region.decimal);
                out.push_str(&std::format!("{:0sub$}", ticks.rem_euclid(unit)));
            }
            Token::Point => out.push('.'),
            Token::Digit(_) if after_point => {}
            Token::Digit(c) => out.push(*c),
            _ => {}
        }
    }
    out
}

fn pad(n: i64, width: usize) -> String {
    if width >= 2 { std::format!("{n:02}") } else { n.to_string() }
}

/// `m` là phút khi đứng ngay sau giờ hoặc ngay trước giây, không tính chữ ở giữa.
fn is_minute(tokens: &[Token], i: usize) -> bool {
    let part = |t: &&Token| matches!(t, Token::Date(..) | Token::Elapsed(..));
    let before = tokens[..i].iter().rev().find(part);
    let after = tokens[i + 1..].iter().find(part);
    matches!(before, Some(Token::Date('h', _) | Token::Elapsed('h', _))) || matches!(after, Some(Token::Date('s', _) | Token::Elapsed('s', _)))
}

/// Ngày của số thứ tự `serial`: năm, tháng, ngày, thứ (0 là Chủ nhật).
fn civil(serial: i64, is_1904: bool) -> (i64, i64, i64, usize) {
    if !is_1904 && serial == 60 {
        // Excel coi năm 1900 là năm nhuận, nên có ngày không có thật này.
        return (1900, 2, 29, 3);
    }
    // Số ngày tính từ 01/01/1970.
    let days = if is_1904 {
        serial - 24_107
    } else {
        serial - 25_569 + i64::from(serial < 60)
    };
    // Thuật toán đổi ngày của Howard Hinnant, kỷ nguyên 400 năm bắt đầu từ 01/03.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    // Excel tính thứ theo số thứ tự, nên trước 01/03/1900 lệch một ngày; giữ đúng như Excel.
    let weekday = if is_1904 { (days + 4).rem_euclid(7) } else { (serial - 1).rem_euclid(7) };
    (y, m, d, weekday as usize)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vi(value: f64, code: &str) -> String {
        format(value, code, false, &Region::vietnamese())
    }

    #[test]
    fn so_tien_va_phan_tram_theo_kieu_viet() {
        for (value, code, expected) in [
            (1234567.0, "#,##0", "1.234.567"),
            (1234567.891, "#,##0.00", "1.234.567,89"),
            (1500000.0, "#,##0\\ \"₫\"", "1.500.000 ₫"),
            (1500000.0, "#,##0\\ [$₫-42A]", "1.500.000 ₫"),
            (-1500000.0, "#,##0 \"₫\";[Red](#,##0 \"₫\")", "(1.500.000 ₫)"),
            (0.0, "_-* #,##0_-;-* #,##0_-;_-* \"-\"_-;_-@_-", " - "),
            (-5.0, "#,##0", "-5"),
            (0.256, "0%", "26%"),
            (0.2565, "0.00%", "25,65%"),
            (12.0, "0.0#", "12,0"),
            (12.346, "0.0#", "12,35"),
            (0.5, "#.##", ",5"),
            (2.5, "0", "3"),
            (1.005, "0.00", "1,01"),
            (-0.4, "0", "0"),
            (999.996, "0.00", "1000,00"),
            (1234567.0, "#,##0,", "1.235"),
            (1234567.0, "0.0,,\" tr\"", "1,2 tr"),
            (12345.678, "0.00E+00", "1,23E+04"),
            (0.00012, "0.0E+00", "1,2E-04"),
            (912345678.0, "0000 000 000", "0912 345 678"),
            (42.0, "\"Mã \"00000", "Mã 00042"),
            (5.0, "0;;", "5"),
            (-5.0, "0;;", ""),
            (150.0, "[>=100]\"nhiều\";\"ít\"", "nhiều"),
            (50.0, "[>=100]\"nhiều\";\"ít\"", "ít"),
        ] {
            assert_eq!(vi(value, code), expected, "{value} theo {code}");
        }
    }

    #[test]
    fn general_nhu_excel() {
        for (value, expected) in [
            (0.0, "0"),
            (-3.0, "-3"),
            (-10.0, "-10"),
            (1.5, "1,5"),
            (0.1 + 0.2, "0,3"),
            (1.0 / 3.0, "0,333333333"),
            (-1234.5, "-1234,5"),
            (79123456789.0, "79123456789"),
            (123456789012.0, "123456789012"),
            (1.5e20, "1,5E+20"),
            (1.5e-12, "1,5E-12"),
        ] {
            assert_eq!(vi(value, "General"), expected);
            assert_eq!(vi(value, ""), expected);
        }
    }

    #[test]
    fn ngay_va_gio() {
        // 46382 là 26/12/2026, thứ Bảy.
        for (value, code, expected) in [
            (46382.0, "dd/mm/yyyy", "26/12/2026"),
            (46382.0, "d/m/yy", "26/12/26"),
            (46382.0, "[$-1010000]d/m/yyyy;@", "26/12/2026"),
            (46382.0, "yyyy-mm-dd", "2026-12-26"),
            (46382.0, "ddd, d mmm yyyy", "Sat, 26 Dec 2026"),
            (46382.0, "dddd dd \"tháng\" mm", "Saturday 26 tháng 12"),
            (46382.5625, "dd/mm/yyyy hh:mm", "26/12/2026 13:30"),
            (46382.5625, "h:mm AM/PM", "1:30 PM"),
            (0.0, "h:mm AM/PM", "12:00 AM"),
            (0.5 / 24.0, "mm:ss", "30:00"),
            (1.25, "[h]:mm", "30:00"),
            (1.0 / 86400.0 * 1.25, "s.00", "1,25"),
            (0.999999, "h:mm:ss", "0:00:00"),
            (1.0, "dd/mm/yyyy", "01/01/1900"),
            (60.0, "dd/mm/yyyy", "29/02/1900"),
            (61.0, "dd/mm/yyyy", "01/03/1900"),
            (36585.0, "dd/mm/yyyy", "29/02/2000"),
        ] {
            assert_eq!(vi(value, code), expected, "{value} theo {code}");
        }
        assert_eq!(format(44920.0, "dd/mm/yyyy", true, &Region::vietnamese()), "26/12/2026");
    }

    #[test]
    fn chu_trong_o() {
        assert_eq!(format_text("Hà Nội", "General"), "Hà Nội");
        assert_eq!(format_text("A1", ";;;\"Mã \"@"), "Mã A1");
        assert_eq!(format_text("bí mật", ";;;"), "");
        assert_eq!(format_text("A1", "@"), "A1");
    }

    /// Mã lạ từ file lạ không được làm app dừng.
    #[test]
    fn ma_la_khong_lam_hong() {
        for code in ["\"", "\\", "[", "_", "*", ";;;;;", "0.0.0", "E+", "0E+", "?/?", ",,,", "%", "[h", "[>=]0", "ss.", "0,0,", ".", "@@", "yyyyyyy"] {
            for v in [0.0, -1.5, 1e300, 1e-300, 123456.789, f64::NAN, f64::INFINITY, -1e15] {
                let _ = vi(v, code);
            }
        }
    }
}
