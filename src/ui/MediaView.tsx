import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { playableUrl } from './bookdoc';
import { PLAY_RATES } from './commands';
import type { Place } from './Reader';

type Props = {
  place: Ref<Place>;
  kind: 'audio' | 'video';
  src: string;
  title: string;
  /** Mili giây đang dở. */
  start: number;
  rate: number;
  onRate: (rate: number) => void;
  onMoved: (timeMs: number) => void;
  /** Đang ở cuối hay không. */
  onEnd: (ended: boolean) => void;
  onError: (message: string) => void;
};

/** Âm lượng của lần nghe trước, giữ tới khi tắt app. */
let volume = 1;

/**
 * Nghe MP3, xem MP4 (US-45) bằng trình phát của khung web: phát, dừng, tua, âm lượng, toàn màn hình.
 * Mở lại thì đứng ở giây đang dở, không tự phát. Rời Tài liệu thì dừng.
 */
export function MediaView(props: Props) {
  const { kind, src, title, start, rate, onRate } = props;
  const media = useRef<HTMLVideoElement>(null);
  const latest = useRef(props);
  latest.current = props;
  /** Mili giây đang dở mà trình phát chưa đứng tới, 0 là đã xong. WebKitGTK có lúc bỏ qua lần tua đầu, hoặc biết độ dài muộn. */
  const pending = useRef(start);
  const resume = (el: HTMLVideoElement) => {
    const at = pending.current / 1000;
    // Thay file bằng bản ngắn hơn thì chỗ cũ không còn: phát từ đầu (US-27).
    if (at > 0 && !(at > el.duration) && Math.abs(el.currentTime - at) > 0.5) el.currentTime = at;
  };

  useEffect(() => {
    const el = media.current!;
    el.volume = volume;
    let alive = true;
    playableUrl(src).then(
      (url) => void (alive && (el.src = url)),
      () => alive && latest.current.onError('Không phát được file này. Hãy đóng app rồi mở lại.'),
    );
    const toggle = (e: KeyboardEvent) => {
      const t = e.target;
      if (!(t instanceof Element) || e.key !== ' ' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      // Trong hộp thoại, ô nhập và nút ngoài trình phát thì phím cách vẫn như thường.
      if (!t.closest('.media') && t.closest('button, input, textarea, select, [role=dialog], [contenteditable]')) return;
      e.preventDefault();
      if (e.repeat) return;
      if (el.paused) void el.play().catch(() => {});
      else el.pause();
    };
    // Bắt trước trình phát, để phím cách không vừa bị nó vừa bị app xử lý.
    window.addEventListener('keydown', toggle, true);
    return () => {
      alive = false;
      window.removeEventListener('keydown', toggle, true);
      volume = el.volume;
      // Gỡ khỏi trang thì tiếng vẫn phát tiếp, nên phải dừng và nhả file.
      el.pause();
      el.removeAttribute('src');
      el.load();
    };
  }, [src]);

  useEffect(() => {
    media.current!.defaultPlaybackRate = rate;
    media.current!.playbackRate = rate;
  }, [rate]);

  useImperativeHandle(props.place, () => ({
    here: () => (media.current!.readyState > 0 ? { time_ms: Math.floor(media.current!.currentTime * 1000) } : null),
    go: ({ time_ms }) => {
      const el = media.current!;
      const at = (time_ms ?? 0) / 1000;
      if (at > el.duration) return false;
      el.currentTime = at;
      return true;
    },
  }));

  const Tag = kind as 'video';
  return (
    <div className={`media ${kind}`}>
      <Tag
        ref={media}
        controls
        controlsList="nodownload noplaybackrate noremoteplayback"
        disablePictureInPicture
        preload="metadata"
        aria-label={title}
        onLoadedMetadata={(e) => resume(e.currentTarget)}
        onDurationChange={(e) => resume(e.currentTarget)}
        onCanPlay={(e) => resume(e.currentTarget)}
        onPlay={(e) => {
          resume(e.currentTarget);
          pending.current = 0;
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (Math.abs(el.currentTime * 1000 - pending.current) < 500) pending.current = 0;
          // Chưa đứng tới chỗ đang dở thì đừng ghi đè nó.
          if (pending.current > 0 && el.currentTime === 0) return;
          pending.current = 0;
          latest.current.onMoved(Math.floor(el.currentTime * 1000));
          latest.current.onEnd(el.ended);
        }}
        onEnded={() => latest.current.onEnd(true)}
        onError={() => latest.current.onError('Không phát được file này. File có thể đã hỏng.')}
      />
      <div className="rates" role="radiogroup" aria-label="Tốc độ phát">
        <span>Tốc độ</span>
        {PLAY_RATES.map((r) => (
          <button key={r} type="button" role="radio" aria-checked={r === rate} onClick={() => onRate(r)}>
            {String(r).replace('.', ',')}
          </button>
        ))}
      </div>
    </div>
  );
}
