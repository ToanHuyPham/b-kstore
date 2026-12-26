/** MP3 im lặng 128 kbps, 44,1 kHz, dài khoảng `seconds` giây: mỗi khung 417 byte, 1152 mẫu. */
export function silentMp3(seconds) {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  return Buffer.concat(Array(Math.ceil((seconds * 44100) / 1152)).fill(frame));
}

/** MP4 có kiểu nén hình mà WebView2 không biết, làm từ file mẫu. */
export function unknownCodec(mp4) {
  return Buffer.from(mp4.toString('latin1').replaceAll('avc1', 'zzz1').replaceAll('avcC', 'zzzC'), 'latin1');
}

/**
 * Chạy trong trang: gọi `checkMedia` của bản build, đúng như lúc thêm file. Trả "ok" hoặc lý do.
 * `asset` là tên file media-*.js trong dist/assets.
 */
export const tryPlay = async (asset, url, kind) => {
  const module = await import(`/assets/${asset}`);
  return Object.values(module)[0](url, kind).then(() => 'ok', (e) => e.reason ?? String(e));
};
