/** Icon nét mảnh, vẽ lại từ bản nháp hướng B. */
const PATHS = {
  book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5 21 21',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM9 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  next: 'M9 5l7 7-7 7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  swap: 'M4 8h13l-3-3M20 16H7l3 3',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  x: 'M6 6l12 12M18 6L6 18',
  tag: 'M3 12V4h8l9 9-8 8zM7.5 7.5h.01',
  img: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  ok: 'M5 12l4 4 10-10',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  dup: 'M8 8h12v12H8zM4 16V4h12',
  minus: 'M5 12h14',
  flow: 'M4 6h16M4 11h16M4 16h10',
  page: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7',
  text: 'M3 18l5-12 5 12M4.7 14h6.6M14.5 18l3-7 3 7M15.6 15.5h3.8',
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
