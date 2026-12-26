//! Kiểm MP3, MP4 lúc thêm (US-10, US-45). Phát được hay không thì WebView2 quyết, giao diện thử mở trước khi ghi.
//! Ở đây chỉ kiểm phần WebView2 không tự báo: MP4 chỉ có tiếng, và tiếng dùng kiểu nén làm video câm.

use std::path::Path;

use super::Error;
use super::import::Kind;
use crate::files;

/// Kiểu nén tiếng trong MP4 mà WebView2 phát được. `ac-3`, `ec-3` tùy máy.
const AUDIO_CODECS: [&[u8; 4]; 6] = [b"mp4a", b"Opus", b"fLaC", b".mp3", b"ac-3", b"ec-3"];
/// Hộp `moov` là mục lục của file, dài vài MB với video vài giờ.
const MAX_MOOV: u64 = 128 * 1024 * 1024;

/// Đầu file có phải MP3 không: thẻ ID3, hoặc khung MPEG Layer I, II, III. AAC trần có Layer bằng 0 nên không nhận.
pub fn is_mp3(head: &[u8]) -> bool {
    let start = head.iter().position(|b| *b != 0).unwrap_or(0);
    let head = &head[start..];
    head.starts_with(b"ID3") || matches!(head, [0xFF, b, ..] if b & 0xE0 == 0xE0 && b & 0x06 != 0)
}

/// MP4 và các dạng cùng họ: hộp đầu tiên là `ftyp`.
pub fn is_mp4(head: &[u8]) -> bool {
    head.get(4..8) == Some(b"ftyp")
}

/// Kiểu MIME theo nội dung, vì .mp4 chỉ có tiếng cũng là Âm thanh.
pub fn mime(head: &[u8]) -> &'static str {
    if is_mp4(head) { "video/mp4" } else { "audio/mpeg" }
}

/// `Audio` hay `Video` theo các luồng trong file MP4.
pub fn mp4_kind(path: &Path) -> Result<Kind, Error> {
    let tracks = tracks(&moov(path)?);
    let sounds: Vec<_> = tracks.iter().filter(|t| t.handler == *b"soun").collect();
    let video = tracks.iter().any(|t| t.handler == *b"vide");
    let playable = sounds.iter().any(|t| AUDIO_CODECS.contains(&&t.codec));
    if (sounds.is_empty() && !video) || (!sounds.is_empty() && !playable) {
        return Err(Error::MediaUnsupported);
    }
    Ok(if video { Kind::Video } else { Kind::Audio })
}

struct Track {
    handler: [u8; 4],
    codec: [u8; 4],
}

/// Nội dung hộp `moov`. File quay dở, tải dở thì không có.
fn moov(path: &Path) -> Result<Vec<u8>, Error> {
    let total = files::len(path)?;
    let mut at = 0;
    while at + 8 <= total {
        let head = files::read_range(path, at, 16.min(total - at))?;
        let (name, header, size) = box_head(&head, total - at).ok_or(Error::FileCorrupt)?;
        if name == *b"moov" {
            if size > MAX_MOOV {
                break;
            }
            return Ok(files::read_range(path, at + header, size - header)?);
        }
        at += size;
    }
    Err(Error::FileCorrupt)
}

/// Tên, cỡ phần đầu và cỡ cả hộp. `rest` là phần còn lại của file hay của hộp cha. `None` khi hộp dài quá `rest`.
fn box_head(b: &[u8], rest: u64) -> Option<([u8; 4], u64, u64)> {
    let name = b.get(4..8)?.try_into().ok()?;
    let (header, size) = match u32::from_be_bytes(b.get(..4)?.try_into().ok()?) {
        0 => (8, rest),
        1 => (16, u64::from_be_bytes(b.get(8..16)?.try_into().ok()?)),
        n => (8, u64::from(n)),
    };
    (size >= header && size <= rest).then_some((name, header, size))
}

/// Các hộp con nằm liền nhau trong `b`. Gặp hộp hỏng thì dừng.
fn boxes(mut b: &[u8]) -> impl Iterator<Item = ([u8; 4], &[u8])> {
    std::iter::from_fn(move || {
        let (name, header, size) = box_head(b, b.len() as u64)?;
        let body = &b[header as usize..size as usize];
        b = &b[size as usize..];
        Some((name, body))
    })
}

fn child<'a>(b: &'a [u8], name: &[u8; 4]) -> Option<&'a [u8]> {
    boxes(b).find(|(n, _)| n == name).map(|(_, body)| body)
}

fn tracks(moov: &[u8]) -> Vec<Track> {
    let track = |trak| {
        let mdia = child(trak, b"mdia")?;
        // hdlr: 4 byte phiên bản, 4 byte dành sẵn, rồi tới loại luồng.
        let handler = child(mdia, b"hdlr")?.get(8..12)?.try_into().ok()?;
        // stsd: 4 byte phiên bản, 4 byte số mục, rồi tới mục đầu tiên: 4 byte cỡ, 4 byte kiểu nén.
        let codec = child(child(child(mdia, b"minf")?, b"stbl")?, b"stsd")?.get(12..16)?.try_into().ok()?;
        Some(Track { handler, codec })
    };
    boxes(moov).filter(|(n, _)| n == b"trak").filter_map(|(_, trak)| track(trak)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// H.264 và AAC, do `scripts/tao-mau-video.mjs` tạo.
    const SAMPLE: &[u8] = include_bytes!("../../mau/mau.mp4");

    fn kind_of(bytes: &[u8]) -> Result<Kind, Error> {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.mp4");
        std::fs::write(&path, bytes).unwrap();
        mp4_kind(&path)
    }

    /// Đổi mọi chỗ có `from` thành `to`.
    fn swap(from: &[u8; 4], to: &[u8; 4]) -> Vec<u8> {
        let mut b = SAMPLE.to_vec();
        let at: Vec<_> = (0..b.len() - 4).filter(|i| &b[*i..i + 4] == from).collect();
        assert!(!at.is_empty());
        at.into_iter().for_each(|i| b[i..i + 4].copy_from_slice(to));
        b
    }

    #[test]
    fn mp4_co_hinh_la_video_chi_co_tieng_la_am_thanh() {
        assert!(is_mp4(SAMPLE));
        assert_eq!(kind_of(SAMPLE).unwrap(), Kind::Video);
        assert_eq!(kind_of(&swap(b"vide", b"text")).unwrap(), Kind::Audio);
    }

    #[test]
    fn tieng_dung_kieu_nen_la_thi_tu_choi_thay_vi_phat_cam() {
        for codec in [b"samr", b"alac", b"sowt"] {
            assert!(matches!(kind_of(&swap(b"mp4a", codec)), Err(Error::MediaUnsupported)));
        }
        assert!(kind_of(&swap(b"mp4a", b"Opus")).is_ok());
    }

    #[test]
    fn mp4_dut_giua_chung_hay_khong_co_muc_luc_thi_la_hong_khong_panic() {
        assert!(matches!(kind_of(&swap(b"moov", b"free")), Err(Error::FileCorrupt)));
        for len in (0..1500).step_by(37) {
            let _ = kind_of(&SAMPLE[..len]);
        }
        assert!(matches!(kind_of(&SAMPLE[..200]), Err(Error::FileCorrupt)));
        // Hộp tự khai cỡ nhỏ hơn phần đầu của nó: không được lặp mãi.
        assert!(matches!(kind_of(b"\0\0\0\x03ftypaaaaaaaa"), Err(Error::FileCorrupt)));
    }

    #[test]
    fn nhan_ra_mp3_theo_noi_dung() {
        assert!(is_mp3(b"ID3\x04") && is_mp3(&[0xFF, 0xFB, 0x90, 0x64]) && is_mp3(&[0, 0, 0xFF, 0xF3, 0x40]));
        // AAC trần, JPEG, chữ, toàn số 0.
        for other in [&[0xFF, 0xF1, 0x50][..], &[0xFF, 0xD8, 0xFF], b"RIFF", &[0; 8], b""] {
            assert!(!is_mp3(other), "{other:?}");
        }
    }
}
