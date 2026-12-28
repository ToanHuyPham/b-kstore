import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import type { Highlight, OpenedDocument, PdfZoom } from './commands';
import { Icon } from './icons';
import { usePen } from './Pen';
import { usePictures } from './Pictures';
import type { Place, Touched } from './Reader';
import { nextZoom } from './read/pageLayout';
import type { Finding } from './read/findWords';
import { Ink, PAGE_UNITS, PEN_COLOR } from './read/ink';
import type { OutlineItem, PdfPages } from './read/pdfPages';
import { areaOf } from './read/passages';

type Props = {
  place: Ref<Place>;
  doc: OpenedDocument;
  /** File PDF: File gốc, hoặc bản PDF do Office tạo. */
  url: string;
  zoom: PdfZoom;
  /** Từ khóa vừa tìm, để tô và để tới đúng chỗ. */
  finding: Finding | null;
  highlights: Highlight[];
  /** Vừa bôi đen chữ, vừa bấm vào Đoạn tô, hay vừa bấm ra ngoài. */
  onTouched: (t: Touched) => void;
  onZoom: (zoom: PdfZoom) => void;
  scroller: { readonly current: HTMLDivElement | null };
  /** Chỗ trên thanh trên cùng để đặt ô số Trang và nút phóng. */
  bar: HTMLElement | null;
  onMoved: (page: number, ratio: number) => void;
  onSettled: () => void;
  onOutline: (items: OutlineItem[]) => void;
  onLink: (url: string) => void;
  onHover: (url: string | null) => void;
  /** Một câu báo ngắn, ví dụ không ghi được nét vừa vẽ. */
  onNotice: (message: string) => void;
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
  // Đọc thử Bản cũ thì không vẽ được, và không hiện nét.
  const canInk = !doc.old_version;
  const ink = useRef<Ink | null>(null);
  const pictures = usePictures({ target: pages, scroller, enabled: canInk, drops: true, onStart: () => setTool(null), onNotice: props.onNotice });
  const { tool, setTool, setCanUndo, button, bar: penBar } = usePen({ ink, title: 'Bút: khoanh, gạch lên Trang. File gốc không đổi', extra: pictures.button });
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
      pages.current.setHighlights(latest.current.highlights);
      if (!canInk) return;
      const changed = (page: number | null) => {
        if (!alive || !ink.current) return;
        pages.current?.paintInk(page);
        setCanUndo(ink.current.canUndo);
      };
      ink.current = new Ink(doc.id, doc.revision_id, changed, (message) => alive && latest.current.onNotice(message));
      pages.current.setInk(ink.current);
    }, fail);
    return () => {
      alive = false;
      ink.current = null;
      setTool(null);
      pages.current?.destroy();
      pages.current = null;
    };
    // Đổi File hay chế độ xem thì `url` đổi và cả phần này dựng lại. Bookmark đổi thì PDF phải đứng yên.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, scroller]);

  useEffect(() => pages.current?.setZoom(zoom), [zoom]);
  useEffect(() => pages.current?.setHighlights(props.highlights), [props.highlights]);

  useEffect(() => {
    pages.current?.setTool(tool);
    if (tool) getSelection()?.removeAllRanges();
  }, [tool]);

  useEffect(() => {
    let from: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      from = e.button === 0 && root.current?.contains(e.target as Node) ? { x: e.clientX, y: e.clientY } : null;
    };
    const up = (e: PointerEvent) => {
      if (!from) return;
      const moved = Math.hypot(e.clientX - from.x, e.clientY - from.y) > 4;
      from = null;
      // Trình duyệt đặt lại chỗ bôi đen sau event này.
      setTimeout(() => {
        const p = pages.current;
        if (!p || inking.current) return;
        const passages = p.selected();
        if (passages.length) return latest.current.onTouched({ passages, area: areaOf(getSelection()!.getRangeAt(0)) });
        const id = moved ? null : p.highlightAt(e.clientX, e.clientY);
        latest.current.onTouched(id === null ? null : { id, area: areaOf(p.highlightRange(id)!) });
      });
    };
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
    };
  }, []);

  const inking = useRef(false);
  inking.current = tool !== null;

  useImperativeHandle(props.place, () => ({
    here: () => pages.current?.here() ?? null,
    selected: () => pages.current?.selected() ?? [],
    go: ({ page_no, ratio }) => {
      const to = { page: page_no ?? 1, ratio: ratio ?? 0 };
      if (total.current !== null && to.page > total.current) return false;
      // PDF chưa mở xong thì mở ra ở chỗ này luôn.
      start.current = to;
      pages.current?.goTo(to.page, to.ratio);
      return true;
    },
    zoom: (by) => {
      const next = by === 0 ? 'fit-page' : nextZoom(shown.percent, by);
      if (next) onZoom(next);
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
              title="Thu nhỏ (Ctrl + -)"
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
              title="Phóng to (Ctrl + =)"
              disabled={!bigger}
              onClick={() => bigger && onZoom(bigger)}
            >
              <Icon name="plus" />
            </button>
            <button type="button" className="fit" title="Ctrl + 0" aria-pressed={zoom === 'fit-page'} onClick={() => onZoom('fit-page')}>
              Vừa khung
            </button>
            {canInk && button}
            {canInk && pictures.button}
          </>,
          bar,
        )}
      {!drawn && (
        <p className="hint pdf-wait" role="status">
          {doc.kind === 'pdf' ? 'Đang mở PDF…' : 'Đang mở…'}
        </p>
      )}
      {penBar}
      {canInk && <PageEdges />}
      <div className="pdf-pages" ref={root} />
    </>
  );
}

/** Màu của nét đi ra lề Trang: trong Trang giữ màu bút vì giấy luôn trắng, ngoài Trang theo nền sáng tối của app. */
function PageEdges() {
  return (
    <svg className="page-edges" width="0" height="0" aria-hidden="true">
      {(['black', 'red', 'blue', 'green'] as const).map((pen) => (
        <linearGradient key={pen} id={`page-edge-${pen}`} gradientUnits="userSpaceOnUse" x1="0" x2={PAGE_UNITS} y1="0" y2="0">
          <stop className={pen} offset="0" />
          <stop offset="0" stopColor={PEN_COLOR[pen]} />
          <stop offset="1" stopColor={PEN_COLOR[pen]} />
          <stop className={pen} offset="1" />
        </linearGradient>
      ))}
    </svg>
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
