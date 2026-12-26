/** Thử mở MP3, MP4 bằng chính trình phát của WebView2, trước khi ghi vào Thư viện (US-10). */

/** Chờ lâu hơn vậy thì coi như không phát được, để lượt thêm không đứng mãi. */
const WAIT_MS = 30_000;

/** Ném `{ reason: 'unsupported' }` khi WebView2 không giải nén được đoạn đầu của file. */
export async function checkMedia(url: string, kind: 'audio' | 'video'): Promise<void> {
  const el = document.createElement(kind);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => reject({ reason: 'unsupported' });
      // Có hình và tiếng của khung đầu tiên, không chỉ có phần mục lục.
      el.onloadeddata = () => {
        // Kiểu nén hình lạ thì WebView2 chỉ phát tiếng, không báo lỗi.
        if (kind === 'video' && !(el as HTMLVideoElement).videoWidth) fail();
        else resolve();
      };
      el.onerror = fail;
      timer = setTimeout(fail, WAIT_MS);
      el.muted = true;
      el.preload = 'auto';
      el.src = url;
    });
  } finally {
    clearTimeout(timer);
    el.onloadeddata = el.onerror = null;
    // Nhả file trong tmp/, để Rust chuyển nó đi được.
    el.removeAttribute('src');
    el.load();
  }
}
