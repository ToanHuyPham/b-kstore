import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { fetchRange } from '../convert/rangeFetch';

/** Rust chỉ trả cả file cho `<img>` khi file không quá cỡ này. Ảnh lớn hơn thì đọc từng đoạn. */
const MAX_WHOLE = 32 * 1024 * 1024;

type Props = {
  src: string;
  size: number;
  title: string;
  onReady: () => void;
  onError: (message: string) => void;
};

/**
 * Xem ảnh (US-18): hiện vừa khung, bấm thì về đúng kích thước thật và kéo để di chuyển, bấm lần nữa thì vừa khung.
 * SVG hiện bằng `<img>` nên script bên trong không chạy và không tải gì từ mạng.
 */
export function ImageView({ src, size, title, onReady, onError }: Props) {
  const [url, setUrl] = useState(size <= MAX_WHOLE ? src : null);
  const [actual, setActual] = useState(false);
  const pane = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const failed = 'Không hiện được ảnh này. File có thể đã hỏng.';
  const fail = useRef(onError);
  fail.current = onError;

  useEffect(() => {
    if (size <= MAX_WHOLE) return;
    let blobUrl: string | null = null;
    let alive = true;
    fetchRange(src, 0, size).then(
      ({ bytes }) => {
        if (!alive) return;
        blobUrl = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
        setUrl(blobUrl);
      },
      () => alive && fail.current(failed),
    );
    return () => {
      alive = false;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [src, size]);

  /** Đổi cỡ, giữ điểm vừa bấm nằm yên dưới con trỏ. */
  function toggle(x: number, y: number) {
    const el = pane.current!;
    const img = el.querySelector('img')!;
    const r = img.getBoundingClientRect();
    const part = { x: (x - r.left) / r.width, y: (y - r.top) / r.height };
    // Đổi cỡ xong ngay rồi mới cuộn, để không nháy qua góc trên bên trái.
    flushSync(() => setActual(!actual));
    if (actual) return;
    const box = el.getBoundingClientRect();
    el.scrollLeft = part.x * img.offsetWidth - (x - box.left);
    el.scrollTop = part.y * img.offsetHeight - (y - box.top);
  }

  return (
    <div
      ref={pane}
      className={`image-pane${actual ? ' actual' : ''}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const el = e.currentTarget;
        drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false };
        if (actual) el.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) d.moved = true;
        if (!actual || !d.moved) return;
        e.currentTarget.scrollLeft = d.left - (e.clientX - d.x);
        e.currentTarget.scrollTop = d.top - (e.clientY - d.y);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved) toggle(e.clientX, e.clientY);
      }}
      onPointerCancel={() => (drag.current = null)}
    >
      {url && <img src={url} alt={title} draggable={false} onLoad={onReady} onError={() => fail.current(failed)} />}
    </div>
  );
}
