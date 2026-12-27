import { useEffect, useMemo, useRef } from 'react';
import type { Theme } from './commands';
import { applySheets, frameHtml, VH } from './read/frameHtml';

type Props = {
  /** Bản đọc Rust đã lọc. */
  html: string;
  /** Địa chỉ ảnh đi kèm Tài liệu, xem `viewBase`. */
  base: string;
  /** File .html: giữ màu, chữ và bố cục của file. Đổi cỡ chữ thì cả trang phóng theo cùng tỉ lệ (US-22). */
  own: boolean;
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

/** Cỡ chữ mặc định: .html hiện đúng cỡ của file. */
const DEFAULT_SIZE = 18;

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
export function ReadingFrame({ html, base, own, title, theme, fontSize, ...events }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(events);
  latest.current = events;
  const looks = useRef({ theme, fontSize });
  const attached = useRef<Document | null>(null);
  looks.current = { theme, fontSize };
  const page = useMemo(() => frameHtml(html, base, own), [html, base, own]);

  useEffect(() => {
    const el = frame.current!;
    let observer: ResizeObserver | null = null;
    const attach = () => {
      const doc = el.contentDocument;
      // Đã gắn rồi mà `load` tới sau thì thôi, không nghe hai lần.
      if (!doc?.body || (observer && doc === attached.current)) return;
      attached.current = doc;
      observer?.disconnect();
      if (own) applySheets(doc, page.sheets);
      else dress(doc, looks.current);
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
        if (own) fitPage(el, doc, looks.current.fontSize / DEFAULT_SIZE);
        else el.style.height = `${Math.ceil(doc.body.getBoundingClientRect().height)}px`;
        latest.current.onLayout(el);
      });
      observer.observe(doc.body);
      // Bố cục của .html còn tùy bề rộng và chiều cao vùng đọc, dù <body> không đổi cỡ.
      const area = own && el.closest('.scroll');
      if (area) observer.observe(area);
    };
    el.addEventListener('load', attach);
    // WebKitGTK nạp bài ngắn xong trước khi tới đây, nên `load` đã qua. Trang cũ, đang chờ thay, thì bỏ qua.
    const now = el.contentDocument;
    if (now?.URL === 'about:srcdoc' && now.readyState === 'complete' && now !== attached.current) attach();
    return () => {
      el.removeEventListener('load', attach);
      observer?.disconnect();
    };
  }, [own, page]);

  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    if (!own) return dress(doc, { theme, fontSize });
    fitPage(frame.current!, doc, fontSize / DEFAULT_SIZE);
    latest.current.onLayout(frame.current!);
  }, [own, theme, fontSize]);

  return (
    <iframe
      ref={frame}
      className="reading-frame"
      srcDoc={page.srcDoc}
      title={title}
      sandbox="allow-same-origin"
      referrerPolicy="no-referrer"
    />
  );
}

/**
 * Cỡ khung cho .html: rộng bằng vùng đọc, hoặc rộng hơn khi file cố định bề rộng (vùng đọc kéo ngang được);
 * cao bằng nội dung, tính cả phần đặt vị trí tuyệt đối nằm ngoài <body>.
 */
function fitPage(el: HTMLIFrameElement, doc: Document, zoom: number) {
  const root = doc.documentElement;
  const area = el.closest('.scroll');
  doc.body.style.setProperty('zoom', String(zoom), 'important');
  // Đơn vị px bên trong đã phóng theo `zoom`, nên chia lại để 100vh vẫn là chiều cao vùng đọc.
  if (area) root.style.setProperty(VH, `${area.clientHeight / 100 / zoom}px`);
  el.style.width = '100%';
  el.style.height = '0';
  if (root.scrollWidth > root.clientWidth + 1) el.style.width = `${root.scrollWidth}px`;
  el.style.height = `${root.scrollHeight}px`;
}

function dress(doc: Document, { theme, fontSize }: { theme: Theme; fontSize: number }) {
  const root = doc.documentElement;
  if (!root) return;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  root.dataset.size = String(fontSize);
}
