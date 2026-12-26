//! Tìm theo tên và nội dung (US-24). Không phân biệt hoa thường và dấu, chỗ đúng dấu xếp trước.
//!
//! FTS5 tìm ra các đoạn có đủ mọi từ. Sau đó `Query::scan` đọc lại chữ gốc của từng đoạn, để biết đoạn nào đúng dấu, đoạn
//! nào có các từ đứng liền nhau, và để tô từ khóa trong đoạn trích.

use std::collections::HashMap;
use std::ops::Range;

use serde::Serialize;
use unicode_normalization::UnicodeNormalization;

use super::{Error, Library, sheet, text};
use crate::fold::{fold, fold_into, is_word};
use crate::store::search::{self as sql, LiveBook, LiveDocument, LiveSection};

/// Gõ ít nhất bấy nhiêu ký tự mới tìm.
pub const MIN_QUERY: usize = 2;
/// Dài hơn thì bỏ phần sau.
const MAX_QUERY: usize = 200;
/// Số từ nhiều nhất trong một lần tìm.
const MAX_WORDS: usize = 32;
/// Mỗi lượt trả về nhiều nhất bấy nhiêu kết quả.
const MAX_PAGE: usize = 50;
/// Đọc lại nhiều nhất bấy nhiêu byte chữ gốc cho mỗi lần tìm. Từ gặp ở khắp nơi thì phần còn lại xếp theo FTS5.
const READ_BUDGET: usize = 5 << 20;
/// Đoạn trích: số ký tự trước từ khóa, và cả đoạn.
const BEFORE: usize = 50;
const SNIPPET: usize = 180;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FoundKind {
    Book,
    Section,
    Document,
}

/// Một dòng kết quả. Mỗi Tài liệu chỉ có một dòng, ở chỗ khớp nhất.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Found {
    #[serde(rename = "type")]
    pub what: FoundKind,
    pub book_id: i64,
    pub section_id: Option<i64>,
    pub document_id: Option<i64>,
    /// Loại file của Tài liệu.
    pub kind: Option<String>,
    pub title: String,
    /// "Sách › Mục" với Tài liệu, tên Sách với Mục, trống với Sách.
    pub place: String,
    /// Trang, slide, hoặc sheet.
    pub page_no: Option<u32>,
    pub sheet: Option<String>,
    /// Dòng trong sheet, đếm từ 0.
    pub row: Option<u32>,
    /// Với loại đọc theo chữ.
    pub char_offset: Option<i64>,
    /// Đoạn trích, chia thành khúc: chữ, và khúc đó có phải từ khóa không. Chỉ khớp tên thì trống.
    pub snippet: Vec<(String, bool)>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SearchPage {
    pub results: Vec<Found>,
    /// Gửi lại để lấy lượt sau. `null` là hết.
    pub next_cursor: Option<usize>,
}

/// Một kết quả trước khi lấy chi tiết. So từ trên xuống, nhỏ đứng trước.
struct Entry<'a> {
    wrong_accents: bool,
    /// Tên Sách, tên Mục, tên Tài liệu, rồi nội dung.
    order: u8,
    apart: bool,
    rank: f64,
    of: Of<'a>,
}

#[derive(Clone, Copy)]
enum Of<'a> {
    Book(&'a LiveBook),
    Section(&'a LiveSection),
    /// Kèm đoạn chữ khớp nhất.
    Document(&'a LiveDocument, Option<i64>),
}

impl Library {
    /// Kết quả của `q`, tối đa `limit` dòng từ chỗ `cursor`.
    pub fn search(&self, q: &str, limit: usize, cursor: usize) -> Result<SearchPage, Error> {
        let q = text::clean_name(q);
        if text::char_count(&q) < MIN_QUERY {
            return Err(Error::SearchTooShort { min: MIN_QUERY });
        }
        let query = Query::new(&q);
        let c = self.db.conn();
        let (books, sections, documents) = (sql::live_books(c)?, sql::live_sections(c)?, sql::live_documents(c)?);

        let mut found: Vec<Entry<'_>> = Vec::new();
        let by_name = |title: &str, norm: &str, order: u8, of| {
            let m = query.in_name(title, norm)?;
            Some(Entry { wrong_accents: !m.exact, order, apart: !m.adjacent, rank: 0.0, of })
        };
        found.extend(books.iter().filter_map(|b| by_name(&b.title, &b.title_norm, 0, Of::Book(b))));
        found.extend(sections.iter().filter_map(|s| by_name(&s.title, &s.title_norm, 1, Of::Section(s))));
        let mut inside = self.inside(&query, &documents)?;
        for d in &documents {
            let name = by_name(&d.title, &d.title_norm, 2, Of::Document(d, None));
            let body = inside.remove(&d.id);
            found.extend(match (name, body) {
                (Some(n), Some(b)) => Some(Entry { wrong_accents: n.wrong_accents && b.wrong_accents, of: b.of, ..n }),
                (name, body) => name.or(body),
            });
        }
        found.sort_by(|a, b| {
            let key = |e: &Entry<'_>| (e.wrong_accents, e.order, e.apart);
            key(a).cmp(&key(b)).then(a.rank.total_cmp(&b.rank))
        });

        let end = cursor.saturating_add(limit.clamp(1, MAX_PAGE)).min(found.len());
        let sections: HashMap<i64, &LiveSection> = sections.iter().map(|s| (s.id, s)).collect();
        let books: HashMap<i64, &LiveBook> = books.iter().map(|b| (b.id, b)).collect();
        let results = found
            .get(cursor..end)
            .unwrap_or_default()
            .iter()
            .map(|e| self.detail(&query, e.of, &books, &sections))
            .collect::<Result<_, _>>()?;
        Ok(SearchPage { results, next_cursor: (end < found.len()).then_some(end) })
    }

    /// Chỗ khớp nhất trong nội dung của từng Tài liệu, theo `id` của Tài liệu.
    fn inside<'a>(&self, query: &Query, documents: &'a [LiveDocument]) -> Result<HashMap<i64, Entry<'a>>, Error> {
        let Some(fts) = query.fts() else { return Ok(HashMap::new()) };
        let c = self.db.conn();
        let live: HashMap<i64, &LiveDocument> = documents.iter().map(|d| (d.revision_id, d)).collect();
        let mut best: HashMap<i64, Entry<'a>> = HashMap::new();
        let mut read = 0;
        // Khớp nhất đứng trước, nên đoạn sau chỉ thay được khi đúng dấu hơn hay liền nhau hơn.
        for hit in sql::matches(c, &fts)? {
            let Some(&d) = live.get(&hit.revision_id) else { continue };
            let old = best.get(&d.id);
            if old.is_some_and(|o| (!o.wrong_accents && !o.apart) || read >= READ_BUDGET) {
                continue;
            }
            let m = if read < READ_BUDGET {
                let body = sql::text(c, hit.text_id)?.body;
                read += body.len();
                query.scan(&body).quality
            } else {
                Match::default()
            };
            let next = (!m.exact, !m.adjacent);
            if old.is_none_or(|o| next < (o.wrong_accents, o.apart)) {
                let of = Of::Document(d, Some(hit.text_id));
                best.insert(d.id, Entry { wrong_accents: next.0, order: 3, apart: next.1, rank: hit.rank, of });
            }
        }
        Ok(best)
    }

    fn detail(
        &self,
        query: &Query,
        of: Of<'_>,
        books: &HashMap<i64, &LiveBook>,
        sections: &HashMap<i64, &LiveSection>,
    ) -> Result<Found, Error> {
        let plain = |what, book_id, title: &str| Found {
            what,
            book_id,
            section_id: None,
            document_id: None,
            kind: None,
            title: title.to_owned(),
            place: String::new(),
            page_no: None,
            sheet: None,
            row: None,
            char_offset: None,
            snippet: Vec::new(),
        };
        let (d, text_id) = match of {
            Of::Book(b) => return Ok(plain(FoundKind::Book, b.id, &b.title)),
            Of::Section(s) => {
                let place = books[&s.book_id].title.clone();
                return Ok(Found { section_id: Some(s.id), place, ..plain(FoundKind::Section, s.book_id, &s.title) });
            }
            Of::Document(d, text_id) => (d, text_id),
        };
        let s = sections[&d.section_id];
        let mut out = Found {
            section_id: Some(s.id),
            document_id: Some(d.id),
            kind: Some(d.kind.clone()),
            place: format!("{} › {}", books[&s.book_id].title, s.title),
            ..plain(FoundKind::Document, s.book_id, &d.title)
        };
        let Some(id) = text_id else { return Ok(out) };
        let part = sql::text(self.db.conn(), id)?;
        out.page_no = part.page_no;
        if d.kind == "sheet" {
            // Một đoạn là 200 dòng của sheet, `char_start` là số thứ tự dòng đầu.
            let (n, line) = query.best_line(&part.body);
            out.row = Some(part.char_start as u32 + n);
            out.snippet = query.snippet(line);
            // Không đọc được tên sheet thì vẫn mở được Tài liệu, ở đó mới báo lỗi.
            let names = self.sheet_file(d.revision_id, &d.blob_hash).and_then(|f| sheet::info(&f)).unwrap_or_default();
            out.sheet = part.page_no.and_then(|n| names.into_iter().nth(n as usize - 1)).map(|s| s.name);
        } else {
            out.snippet = query.snippet(&part.body);
            if part.page_no.is_none() {
                let at = query.scan(&part.body).focus.start;
                out.char_offset = Some(part.char_start + part.body[..at].chars().count() as i64);
            }
        }
        Ok(out)
    }
}

/// Một đoạn khớp tới đâu.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
struct Match {
    /// Mọi từ đều đúng dấu.
    exact: bool,
    /// Các từ đứng liền nhau, đúng thứ tự đã gõ.
    adjacent: bool,
}

/// Một từ đã gõ, hoặc một cụm trong ngoặc kép: các từ `words[range]` phải đứng liền nhau.
struct Term {
    words: Range<usize>,
    /// Đã bỏ dấu, và đúng như đã gõ (chữ thường). Dùng cho tên, nên giữ cả dấu câu: "c++".
    folded: String,
    typed: String,
}

struct Word {
    folded: String,
    typed: String,
}

struct Query {
    terms: Vec<Term>,
    words: Vec<Word>,
    /// Từ cuối có thể còn đang gõ dở: "hin" cũng ra "hình".
    open: bool,
}

/// Một từ trong chữ gốc: chỗ của nó, và các từ đã gõ mà nó khớp, mỗi từ một bit.
struct Token {
    at: Range<usize>,
    like: u64,
    same: u64,
}

struct Scan {
    quality: Match,
    /// Chỗ nên mở ra, tính theo byte.
    focus: Range<usize>,
    /// Mọi chỗ khớp, từ đầu tới cuối.
    hits: Vec<Range<usize>>,
    /// Có đủ mọi từ.
    all: bool,
}

fn lower(s: &str) -> String {
    s.nfc().flat_map(char::to_lowercase).collect()
}

/// Các từ trong `s`.
fn words(s: &str) -> impl Iterator<Item = Range<usize>> {
    let mut rest = 0;
    std::iter::from_fn(move || {
        let start = rest + s[rest..].find(is_word)?;
        let end = s[start..].find(|c| !is_word(c)).map_or(s.len(), |n| start + n);
        rest = end;
        Some(start..end)
    })
}

impl Query {
    fn new(q: &str) -> Self {
        let q: String = q.chars().take(MAX_QUERY).collect();
        let mut out = Query { terms: Vec::new(), words: Vec::new(), open: true };
        // Phần lẻ nằm trong ngoặc kép. Chưa gõ ngoặc đóng thì cụm cuối còn đang gõ.
        for (i, part) in q.split(['"', '“', '”', '„']).enumerate() {
            if part.trim().is_empty() {
                continue;
            }
            if i % 2 == 1 {
                out.add(part.trim());
            } else {
                part.split_whitespace().for_each(|w| out.add(w));
            }
            let closed = i % 2 == 1 && q.split(['"', '“', '”', '„']).count() > i + 1;
            out.open = !closed;
        }
        out
    }

    fn add(&mut self, part: &str) {
        let from = self.words.len();
        for w in words(part).take(MAX_WORDS - from) {
            self.words.push(Word { folded: fold(&part[w.clone()]), typed: lower(&part[w]) });
        }
        self.terms.push(Term { words: from..self.words.len(), folded: fold(part), typed: lower(part) });
    }

    /// Câu cho FTS5: mọi từ đều phải có trong cùng một đoạn. `None` khi chỉ gõ dấu câu.
    fn fts(&self) -> Option<String> {
        let terms: Vec<String> = self
            .terms
            .iter()
            .filter(|t| !t.words.is_empty())
            .map(|t| {
                let words: Vec<&str> = self.words[t.words.clone()].iter().map(|w| w.folded.as_str()).collect();
                let open = if self.open && t.words.end == self.words.len() { " *" } else { "" };
                format!("\"{}\"{open}", words.join(" "))
            })
            .collect();
        (!terms.is_empty()).then(|| terms.join(" AND "))
    }

    /// Khớp tên: có đủ mọi từ, nằm ở đâu trong tên cũng được.
    fn in_name(&self, title: &str, norm: &str) -> Option<Match> {
        if self.terms.is_empty() || !self.terms.iter().all(|t| norm.contains(&t.folded)) {
            return None;
        }
        let title = lower(title);
        let whole = self.terms.iter().map(|t| t.folded.as_str()).collect::<Vec<_>>().join(" ");
        Some(Match { exact: self.terms.iter().all(|t| title.contains(&t.typed)), adjacent: norm.contains(&whole) })
    }

    fn tokens(&self, body: &str) -> Vec<Token> {
        let last = if self.open { self.words.len().checked_sub(1) } else { None };
        let mut folded = String::new();
        words(body)
            .map(|at| {
                folded.clear();
                fold_into(&body[at.clone()], &mut folded);
                let fits = |i: usize, typed: &str, s: &str| if last == Some(i) { s.starts_with(typed) } else { s == typed };
                let bits = |ok: &dyn Fn(usize, &Word) -> bool| {
                    self.words.iter().enumerate().fold(0u64, |m, (i, w)| m | (u64::from(ok(i, w)) << i))
                };
                let like = bits(&|i, w| fits(i, &w.folded, &folded));
                let same = if like == 0 {
                    0
                } else {
                    let own = lower(&body[at.clone()]);
                    bits(&|i, w| fits(i, &w.typed, &own))
                };
                Token { at, like, same }
            })
            .collect()
    }

    fn scan(&self, body: &str) -> Scan {
        let tokens = self.tokens(body);
        // Chỗ đầu tiên mà các từ `range` đứng liền nhau.
        let run = |i: usize, range: &Range<usize>, bits: fn(&Token) -> u64| {
            tokens.len() - i >= range.len() && range.clone().enumerate().all(|(j, w)| bits(&tokens[i + j]) & (1 << w) != 0)
        };
        let find = |range: &Range<usize>, bits| (0..tokens.len()).find(|i| run(*i, range, bits));
        let like: fn(&Token) -> u64 = |t| t.like;
        let same: fn(&Token) -> u64 = |t| t.same;
        let terms = || self.terms.iter().map(|t| &t.words).filter(|w| !w.is_empty());

        let whole = 0..self.words.len();
        let has = |bits| !whole.is_empty() && terms().all(|t| find(t, bits).is_some());
        let exact = has(same);
        let bits = if exact { same } else { like };
        let together = if whole.is_empty() { None } else { find(&whole, bits) };
        let first = || terms().filter_map(|t| find(t, bits).or_else(|| find(t, like)).map(|i| (i, t.len()))).min();
        let focus = together.map(|i| (i, whole.len())).or_else(first);

        let mut hits: Vec<Range<usize>> = Vec::new();
        for i in 0..tokens.len() {
            if tokens[i].like == 0 {
                continue;
            }
            for t in terms().filter(|t| run(i, t, like)) {
                let hit = tokens[i].at.start..tokens[i + t.len() - 1].at.end;
                match hits.last_mut() {
                    // Hai từ khóa liền nhau thì tô thành một khúc.
                    Some(h) if hit.start <= h.end || body[h.end..hit.start].trim().is_empty() => h.end = h.end.max(hit.end),
                    _ => hits.push(hit),
                }
            }
        }
        Scan {
            quality: Match { exact, adjacent: together.is_some() },
            focus: focus.map_or(0..0, |(i, n)| tokens[i].at.start..tokens[i + n - 1].at.end),
            hits,
            all: exact || has(like),
        }
    }

    /// Dòng khớp nhất trong một khúc của sheet, và số thứ tự của nó.
    fn best_line<'a>(&self, body: &'a str) -> (u32, &'a str) {
        let mut best = (0, "", (false, Match::default(), 0));
        for (n, line) in body.split('\n').enumerate() {
            let s = self.scan(line);
            let score = (s.all, s.quality, s.hits.len());
            if score > best.2 {
                best = (n as u32, line, score);
            }
        }
        (best.0, best.1)
    }

    /// Đoạn trích quanh chỗ khớp nhất, khoảng trắng liền nhau gộp thành một dấu cách.
    fn snippet(&self, body: &str) -> Vec<(String, bool)> {
        let s = self.scan(body);
        let back = body[..s.focus.start].char_indices().rev().take(BEFORE).last().map_or(s.focus.start, |(i, _)| i);
        // Cắt ở đầu một từ.
        let start = if back == 0 {
            0
        } else {
            body[back..s.focus.start].find(char::is_whitespace).map_or(back, |n| back + n + 1)
        };
        let end = body[start..].char_indices().nth(SNIPPET).map_or(body.len(), |(i, _)| start + i).max(s.focus.end);
        let end = if end == body.len() {
            end
        } else {
            body[s.focus.end..end].rfind(char::is_whitespace).map_or(end, |n| s.focus.end + n)
        };

        let mut out: Vec<(String, bool)> = Vec::new();
        let mut push = |piece: &str, hit: bool| {
            let ends_blank = out.last().is_none_or(|(t, _)| t.ends_with(' '));
            let mut clean = String::with_capacity(piece.len());
            for c in piece.chars() {
                if !c.is_whitespace() {
                    clean.push(c);
                } else if !clean.ends_with(' ') && !(clean.is_empty() && ends_blank) {
                    clean.push(' ');
                }
            }
            if !clean.is_empty() {
                out.push((clean, hit));
            }
        };
        let mut at = start;
        for h in s.hits.iter().filter(|h| h.start >= start && h.end <= end) {
            push(&body[at..h.start], false);
            push(&body[h.clone()], true);
            at = h.end;
        }
        push(body[at..end].trim_end(), false);
        if start > 0 {
            out.insert(0, ("…".into(), false));
        }
        if !body[end..].trim().is_empty() {
            out.push(("…".into(), false));
        }
        out
    }
}

#[cfg(test)]
mod tests;
