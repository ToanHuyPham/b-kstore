/** Icon nét mảnh, vẽ lại từ bản nháp hướng B. */
const PATHS = {
  book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11',
  folder: 'M4 6h6l2 3h8v10H4z',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5 21 21',
  plus: 'M12 5v14M5 12h14',
  side: 'M4 5h16v14H4zM9.5 5v14',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM9 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  next: 'M9 5l7 7-7 7',
  more: 'M5 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM19 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  swap: 'M4 8h13l-3-3M20 16H7l3 3',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  x: 'M6 6l12 12M18 6L6 18',
  tag: 'M3 12V4h8l9 9-8 8zM7.5 7.5h.01',
  img: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  sticker: 'M3 7V3h4M21 7V3h-4M3 17v4h4M21 17v4h-4M6.5 7h11v10h-11zM6.5 15l3.5-3.5 2.5 2.5 1.5-1.5 3.5 3.5M14 9.8h.01',
  ok: 'M5 12l4 4 10-10',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  dup: 'M8 8h12v12H8zM4 16V4h12',
  minus: 'M5 12h14',
  flow: 'M4 6h16M4 11h16M4 16h10',
  page: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7',
  text: 'M3 18l5-12 5 12M4.7 14h6.6M14.5 18l3-7 3 7M15.6 15.5h3.8',
  pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M10 5h8M6 19h8M14 5l-4 14',
  strike: 'M4 12h16M16.5 8c0-2-2-3.5-4.5-3.5S7.5 6 7.5 8c0 1.5 1 2.5 2.5 3M7.5 16c0 2 2 3.5 4.5 3.5s4.5-1.5 4.5-3.5c0-1-.3-1.8-1-2.5',
  icode: 'M9 8l-4 4 4 4M15 8l4 4-4 4',
  ul: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  ol: 'M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M4 15.5c0-1.5 2.5-1.5 2.5 0 0 1-2.5 2-2.5 3.5h2.5',
  chk: 'M4 4h6v6H4zM5.5 7l1.2 1.2L9 5.5M13 7h7M4 14h6v6H4zM13 17h7',
  quote: 'M5 5v14M9 8h10M9 12h10M9 16h6',
  tbl: 'M4 5h16v14H4zM4 10h16M4 14.5h16M12 5v14',
  codeb: 'M4 5h16v14H4zM10 10l-2 2 2 2M14 10l2 2-2 2',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  save: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14',
  mark: 'M7 4h10v16l-5-4-5 4z',
  ink: 'M3 17c3-7 6-9 7-7s-3 7 0 7 4-4 6-4 1 3 5 3',
  eraser: 'M8 20l-5-5L13 5l7 7-8 8zM8 10l7 7M8 20h12',
  marker: 'M9 14l-3-3 9-8 5 5-8 9zM9 14l3 3M6 11v5h5M4 21h16',
  diagram: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
  cursor: 'M6 3l12 9-5.5 1.2L9.5 19z',
  hand: 'M8 12V6a1.5 1.5 0 0 1 3 0v5m0-6.5a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v6m0-3a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7h-1a7 7 0 0 1-5.5-2.7L4 14.5a1.6 1.6 0 0 1 2.4-2.1L8 14',
  wire: 'M7.5 16.5l9-9M3 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0M15 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  undo: 'M8 6L3 11l5 5M3 11h11a6 6 0 0 1 6 6v1',
  redo: 'M16 6l5 5-5 5M21 11H10a6 6 0 0 0-6 6v1',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export const STATUS_LABEL = { unread: 'Chưa đọc', reading: 'Đang đọc', done: 'Đã đọc' } as const;

/** Trạng thái đọc luôn có hình: vòng rỗng, nửa vòng, dấu tích. */
export function StatusIcon({ status }: { status: keyof typeof STATUS_LABEL }) {
  return (
    <svg className={`st ${status}`} viewBox="0 0 14 14" role="img" aria-label={STATUS_LABEL[status]}>
      {status === 'done' ? (
        <>
          <circle cx="7" cy="7" r="7" fill="currentColor" />
          <path d="M4 7.2l2.2 2.2L10.2 5" stroke="var(--paper)" strokeWidth="1.7" fill="none" />
        </>
      ) : (
        <>
          <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
          {status === 'reading' && <path d="M7 1a6 6 0 0 1 0 12z" fill="currentColor" />}
        </>
      )}
    </svg>
  );
}
