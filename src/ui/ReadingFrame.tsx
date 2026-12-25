import { useEffect, useMemo, useRef } from 'react';
import type { Theme } from './commands';
import { frameHtml } from './read/frameHtml';

type Props = {
  /** Bản đọc Rust đã lọc. */
  html: string;
  title: string;
  theme: Theme;
  fontSize: number;
  /** Khung vừa nạp xong, hoặc chiều cao nội dung vừa đổi: đổi cỡ chữ, đổi bề rộng cửa sổ, font nạp xong. */
  onLayout: (frame: HTMLIFrameElement) => void;
  /** Bấm một link. `href` đúng như viết trong Tài liệu. */
  onLink: (href: string) => void;
  /** Rê chuột vào link thì có địa chỉ, rời ra thì `null`. */
  onHover: (href: string | null) => void;
  onKeyDown: (e: KeyboardEvent) => void;
};

/**
 * Khung hiện Bản đọc của Tài liệu. Nội dung file coi như không tin được.
 *
 * `sandbox` chỉ có allow-same-origin: script trong khung không chạy, form không gửi, không mở cửa sổ, không đổi
 * trang của app. allow-same-origin để app ở ngoài nghe cuộn, bấm link và đo từng đoạn; vì script không chạy nên
 * nội dung trong khung không dùng được quyền đó. Đừng bao giờ thêm allow-scripts: có cả hai thì script trong
 * Tài liệu gọi được command của app. Hai lớp chặn còn lại: Rust bỏ script, và CSP trong `frameHtml`.
 *
 * Khung cao đúng bằng nội dung, phần cuộn nằm ở ngoài.
 */
export function ReadingFrame({ html, title, theme, fontSize, ...events }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(events);
  latest.current = events;
  const looks = useRef({ theme, fontSize });
  looks.current = { theme, fontSize };
  const srcDoc = useMemo(() => frameHtml(html), [html]);

  useEffect(() => {
    const el = frame.current!;
    let observer: ResizeObserver | null = null;
    const attach = () => {
      const doc = el.contentDocument;
      if (!doc?.body) return;
      observer?.disconnect();
      dress(doc, looks.current);
      const linkOf = (e: Event) => (e.target as Element | null)?.closest?.('a[href]') ?? null;
      const click = (e: Event) => {
        const a = linkOf(e);
        if (!a) return;
        e.preventDefault();
        latest.current.onLink(a.getAttribute('href') ?? '');
      };
      doc.addEventListener('click', click);
      // Chuột giữa, và menu chuột phải "mở trong cửa sổ mới", đều đi vòng qua onLink nên chặn.
      doc.addEventListener('auxclick', (e) => linkOf(e) && e.preventDefault());
      doc.addEventListener('contextmenu', (e) => linkOf(e) && e.preventDefault());
      doc.addEventListener('mouseover', (e) => latest.current.onHover(linkOf(e)?.getAttribute('href') ?? null));
      doc.documentElement.addEventListener('mouseleave', () => latest.current.onHover(null));
      doc.addEventListener('keydown', (e) => latest.current.onKeyDown(e));
      observer = new ResizeObserver(() => {
        el.style.height = `${Math.ceil(doc.body.getBoundingClientRect().height)}px`;
        latest.current.onLayout(el);
      });
      observer.observe(doc.body);
    };
    el.addEventListener('load', attach);
    return () => {
      el.removeEventListener('load', attach);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (doc) dress(doc, { theme, fontSize });
  }, [theme, fontSize]);

  return (
    <iframe
      ref={frame}
      className="reading-frame"
      srcDoc={srcDoc}
      title={title}
      sandbox="allow-same-origin"
      referrerPolicy="no-referrer"
    />
  );
}

function dress(doc: Document, { theme, fontSize }: { theme: Theme; fontSize: number }) {
  const root = doc.documentElement;
  if (!root) return;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  root.dataset.size = String(fontSize);
}
