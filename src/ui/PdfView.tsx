import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import type { OpenedDocument, PdfZoom } from './commands';
import { Icon } from './icons';
import type { Place } from './Reader';
import { nextZoom } from './read/pageLayout';
import type { Finding } from './read/findWords';
import type { OutlineItem, PdfPages } from './read/pdfPages';

type Props = {
  place: Ref<Place>;
  doc: OpenedDocument;
  /** File PDF: File gốc, hoặc bản PDF do Office tạo. */
  url: string;
  zoom: PdfZoom;
  /** Từ khóa vừa tìm, để tô và để tới đúng chỗ. */
  finding: Finding | null;
  onZoom: (zoom: PdfZoom) => void;
  scroller: { readonly current: HTMLDivElement | null };
  /** Chỗ trên thanh trên cùng để đặt ô số Trang và nút phóng. */
  bar: HTMLElement | null;
  onMoved: (page: number, ratio: number) => void;
  onSettled: () => void;
  onOutline: (items: OutlineItem[]) => void;
  onLink: (url: string) => void;
  onHover: (url: string | null) => void;
  onError: (message: string) => void;
};

/** Đọc PDF (US-15), slide (US-43) và bản Đúng bố cục (US-16, US-42): các Trang nối dọc, ô số Trang, phóng to thu nhỏ. Phần vẽ nằm ở `read/pdfPages.ts`. */
export function PdfView(props: Props) {
  const { doc, url, zoom, onZoom, scroller, bar } = props;
  const root = useRef<HTMLDivElement>(null);
  const pages = useRef<PdfPages | null>(null);
  const start = useRef({ page: doc.position.page_no ?? 1, ratio: doc.position.ratio ?? 0 });
  /** Số Trang, `null` khi PDF chưa mở xong. */
  const total = useRef<number | null>(null);
  const [shown, setShown] = useState({ page: doc.position.page_no ?? 1, percent: 100 });
  const [count, setCount] = useState(1);
  const [drawn, setDrawn] = useState(false);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    let alive = true;
    const fail = () => alive && latest.current.onError(doc.kind === 'pdf' ? 'Không hiện được PDF này. File có thể đã hỏng.' : 'Không hiện được bản PDF do Office tạo. File có thể đã hỏng hoặc không còn.');
    // pdf.js nặng nên chỉ nạp khi mở PDF.
    import('./read/pdfPages').then(({ PdfPages }) => {
      if (!alive) return;
      pages.current = new PdfPages(scroller.current!, root.current!, url, start.current, latest.current.zoom, latest.current.finding, {
        onCount: (n) => {
          total.current = n;
          setCount(n);
        },
        onDrawn: () => setDrawn(true),
        onOutline: (items) => latest.current.onOutline(items),
        onShown: (page, percent) =>
          setShown((s) => (s.page === page && s.percent === percent ? s : { page, percent })),
        onMoved: (page, ratio) => latest.current.onMoved(page, ratio),
        onSettled: () => latest.current.onSettled(),
        onLink: (link) => latest.current.onLink(link),
        onHover: (link) => latest.current.onHover(link),
        onError: fail,
      });
    }, fail);
    return () => {
      alive = false;
      pages.current?.destroy();
      pages.current = null;
    };
    // Đổi File hay chế độ xem thì `url` đổi và cả phần này dựng lại. Bookmark đổi thì PDF phải đứng yên.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, scroller]);

  useEffect(() => pages.current?.setZoom(zoom), [zoom]);

  useImperativeHandle(props.place, () => ({
    here: () => pages.current?.here() ?? null,
    go: ({ page_no, ratio }) => {
      const to = { page: page_no ?? 1, ratio: ratio ?? 0 };
      if (total.current !== null && to.page > total.current) return false;
      // PDF chưa mở xong thì mở ra ở chỗ này luôn.
      start.current = to;
      pages.current?.goTo(to.page, to.ratio);
      return true;
    },
  }));

  function goTo(page: number) {
    pages.current?.goTo(page);
    // Để Page Down, phím mũi tên cuộn được ngay.
    scroller.current?.focus({ preventScroll: true });
  }

  const smaller = nextZoom(shown.percent, -1);
  const bigger = nextZoom(shown.percent, 1);
  return (
    <>
      {bar &&
        createPortal(
          <>
            <PageBox unit={doc.kind === 'slide' ? 'Slide' : 'Trang'} page={shown.page} count={count} onGo={goTo} />
            <button
              type="button"
              className="ib"
              aria-label="Thu nhỏ"
              title="Thu nhỏ"
              disabled={!smaller}
              onClick={() => smaller && onZoom(smaller)}
            >
              <Icon name="minus" />
            </button>
            <span className="zoom">{shown.percent}%</span>
            <button
              type="button"
              className="ib"
              aria-label="Phóng to"
              title="Phóng to"
              disabled={!bigger}
              onClick={() => bigger && onZoom(bigger)}
            >
              <Icon name="plus" />
            </button>
            <button type="button" className="fit" aria-pressed={zoom === 'fit-page'} onClick={() => onZoom('fit-page')}>
              Vừa khung
            </button>
          </>,
          bar,
        )}
      {!drawn && (
        <p className="hint pdf-wait" role="status">
          {doc.kind === 'pdf' ? 'Đang mở PDF…' : 'Đang mở…'}
        </p>
      )}
      <div className="pdf-pages" ref={root} />
    </>
  );
}

type PageBoxProps = { unit: string; page: number; count: number; onGo: (page: number) => void };

/** Ô "Trang 47/60", "Slide 4/18": gõ số rồi Enter để nhảy tới. Số ngoài khoảng, hay bỏ dở, thì trở về số cũ. */
export function PageBox({ unit, page, count, onGo }: PageBoxProps) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <label className="page-box">
      {unit}
      <input
        type="text"
        inputMode="numeric"
        value={typed ?? page}
        style={{ width: `${String(count).length + 3}ch` }}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => setTyped(null)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setTyped(null);
          if (e.key !== 'Enter' || typed === null) return;
          const n = /^\d+$/.test(typed.trim()) ? Number(typed) : 0;
          if (n >= 1 && n <= count) onGo(n);
          setTyped(null);
          e.currentTarget.blur();
        }}
      />
      /{count}
    </label>
  );
}
