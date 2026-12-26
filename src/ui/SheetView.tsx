import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import type { ApiError } from './api';
import type { OpenedDocument, SheetCell, SheetInfo } from './commands';
import { findRanges, FindMarks, type Finding } from './read/findWords';
import { ROW_HEIGHT, SheetRows, columnEdges, visibleColumns } from './read/sheetRows';

/** Vẽ thêm bấy nhiêu dòng ngoài màn hình, để cuộn nhanh không thấy chỗ trống. */
const SPARE_ROWS = 12;

type Props = {
  doc: OpenedDocument;
  /** Từ khóa vừa tìm, để tô. */
  finding: Finding | null;
  scroller: { readonly current: HTMLDivElement | null };
  /** Người dùng cuộn hay đổi sheet: sheet đếm từ 1, `ratio` là độ cao trong sheet. */
  onMoved: (sheet: number, ratio: number) => void;
  /** Vừa đổi sheet hay cỡ. `last` là đang ở sheet cuối. */
  onSettled: (last: boolean) => void;
  onError: (message: string) => void;
};

/**
 * Đọc bảng tính (US-42): mỗi sheet một thẻ, dòng đầu và cột đầu đứng yên khi cuộn. Chỉ vẽ các ô đang thấy, và chỉ nạp
 * các dòng gần chỗ đang xem, nên sheet 50.000 dòng vẫn nhẹ. Bấm vào ô thì hiện đủ chữ của ô ở dưới bảng.
 */
export function SheetView({ doc, finding, scroller, onMoved, onSettled, onError }: Props) {
  const sheets = doc.sheets;
  const [current, setCurrent] = useState(() => Math.min(Math.max(doc.position.page_no ?? 1, 1), sheets.length));
  /** Dòng đầu tiên đang thấy của từng sheet, để đổi qua đổi lại vẫn về chỗ cũ. */
  const places = useRef(new Map([[current, (doc.position.ratio ?? 0) * (sheets[current - 1]?.rows ?? 0)]]));
  const sheet = sheets[current - 1];

  const choose = (n: number) => {
    if (n === current) return;
    setCurrent(n);
    onMoved(n, sheets[n - 1].rows ? (places.current.get(n) ?? 0) / sheets[n - 1].rows : 0);
  };

  return (
    <Grid
      key={current}
      revisionId={doc.revision_id}
      number={current}
      finding={finding}
      sheet={sheet}
      start={places.current.get(current) ?? 0}
      scroller={scroller}
      onRow={(row) => {
        places.current.set(current, row);
        onMoved(current, sheet.rows ? Math.min(1, row / sheet.rows) : 0);
      }}
      onSettled={() => onSettled(current === sheets.length)}
      onError={onError}
    >
      {sheets.length > 1 && (
        <div className="sheet-tabs" role="tablist" aria-label="Sheet">
          {sheets.map((s, i) => (
            <button key={i} type="button" role="tab" aria-selected={i + 1 === current} onClick={() => choose(i + 1)}>
              {s.name}
            </button>
          ))}
        </div>
      )}
    </Grid>
  );
}

type GridProps = {
  revisionId: number;
  number: number;
  finding: Finding | null;
  sheet: SheetInfo;
  /** Dòng đặt ở đầu lúc mở, có phần lẻ. */
  start: number;
  scroller: Props['scroller'];
  onRow: (row: number) => void;
  onSettled: () => void;
  onError: (message: string) => void;
  /** Các thẻ sheet. */
  children: ReactNode;
};

type View = { rows: [number, number]; columns: [number, number] };

function Grid({ revisionId, number, finding, sheet, start, scroller, onRow, onSettled, onError, children }: GridProps) {
  const top = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [chosen, setChosen] = useState<{ row: number; column: number; text: string } | null>(null);
  const edges = useMemo(() => columnEdges(sheet.widths), [sheet]);
  const [view, setView] = useState<View>({ rows: [0, SPARE_ROWS], columns: [0, Math.min(8, sheet.widths.length)] });
  const latest = useRef({ onRow, onSettled, onError });
  latest.current = { onRow, onSettled, onError };
  const rows = useRef<SheetRows | null>(null);

  useEffect(() => {
    const fail = (e: unknown) => latest.current.onError((e as ApiError).message);
    rows.current = new SheetRows(revisionId, number, redraw, fail);
    return () => rows.current?.close();
  }, [revisionId, number]);

  useLayoutEffect(() => {
    const box = scroller.current!;
    const width = edges[edges.length - 1];
    /** Đầu bảng cách mép dưới của phần thẻ bao nhiêu, âm khi đã cuộn qua. */
    const above = () => top.current!.getBoundingClientRect().bottom - grid.current!.getBoundingClientRect().top;
    const measure = () => {
      const head = top.current!;
      head.style.width = `${box.clientWidth}px`;
      grid.current!.style.setProperty('--sheet-top', `${head.offsetHeight}px`);
      const first = Math.floor(Math.max(0, above()) / ROW_HEIGHT);
      const count = Math.ceil(box.clientHeight / ROW_HEIGHT);
      const left = box.getBoundingClientRect().left - grid.current!.getBoundingClientRect().left;
      const next: View = {
        rows: [Math.max(0, first - SPARE_ROWS), Math.min(sheet.rows, first + count + SPARE_ROWS)],
        columns: visibleColumns(edges, Math.max(0, left), Math.min(width, Math.max(0, left) + Math.max(box.clientWidth, 800))),
      };
      setView((old) => (String([old.rows, old.columns]) === String([next.rows, next.columns]) ? old : next));
    };
    /** `scrollTop` app vừa tự đặt: event cuộn đi kèm không phải của người dùng. */
    let placed: number | null = null;
    measure();
    // Sheet mới mở: về chỗ cũ của nó, sao cho dòng `start` nằm ngay dưới phần thẻ. Lần đầu phần thẻ còn chưa dính vào
    // mép trên, nên đo và chỉnh thêm một lần nữa.
    if (start > 0) for (let i = 0; i < 2; i++) box.scrollTop += start * ROW_HEIGHT - above();
    else box.scrollTop = 0;
    placed = box.scrollTop;
    box.scrollLeft = 0;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
      if (placed !== null && Math.abs(box.scrollTop - placed) < 2) return;
      placed = null;
      latest.current.onRow(Math.min(sheet.rows, Math.max(0, above()) / ROW_HEIGHT));
    };
    latest.current.onSettled();
    box.addEventListener('scroll', onScroll);
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => {
      cancelAnimationFrame(frame);
      box.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
    // `start` chỉ dùng lúc mở sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edges, sheet, scroller]);

  useEffect(() => rows.current?.need(...view.rows), [view, revisionId, number]);

  // Các ô vẽ lại khi cuộn, nên mỗi lần vẽ xong thì tô lại từ khóa. Trên màn hình chỉ có vài chục dòng.
  const marks = useRef<FindMarks | null>(null);
  useEffect(() => {
    if (!finding) return;
    marks.current = new FindMarks(window);
    return () => marks.current?.close();
  }, [finding]);
  useEffect(() => {
    if (!finding || !grid.current) return;
    const found = finding.sheet === number ? grid.current.querySelector(`[aria-rowindex="${finding.row! + 1}"]`) : null;
    marks.current?.clear();
    marks.current?.add(findRanges(grid.current, finding.query, '.sheet-row', found).ranges);
  });

  const width = edges[edges.length - 1];
  const [from, to] = view.columns;
  const line = (row: number) => {
    const cells = new Map<number, SheetCell>((rows.current?.get(row) ?? []).map((c) => [c[0], c]));
    const cell = (column: number) => {
      const [, text = '', number = false] = cells.get(column) ?? [];
      const on = chosen?.row === row && chosen.column === column;
      return (
        <div
          key={column}
          role={row === 0 ? 'columnheader' : column === 0 ? 'rowheader' : 'cell'}
          aria-colindex={column + 1}
          className={`${number ? 'number' : ''}${on ? ' on' : ''}`}
          style={{ left: column ? edges[column] : undefined, width: edges[column + 1] - edges[column] }}
          onClick={() => setChosen(text ? { row, column, text } : null)}
        >
          {text}
        </div>
      );
    };
    const shown = [0];
    for (let c = Math.max(1, from); c < to; c++) shown.push(c);
    return (
      <div key={row} role="row" aria-rowindex={row + 1} className="sheet-row" style={{ width, top: row ? row * ROW_HEIGHT : undefined }}>
        {shown.map(cell)}
      </div>
    );
  };

  const body = [];
  for (let r = Math.max(1, view.rows[0]); r < view.rows[1]; r++) body.push(line(r));
  return (
    <div className="sheet" style={{ minWidth: width }}>
      <div className="sheet-top" ref={top}>
        {children}
        {sheet.truncated && (
          <p className="script-off" role="note">
            Chỉ hiện {sheet.rows.toLocaleString('vi-VN')} dòng đầu. Lưu file gốc để xem đủ.
          </p>
        )}
      </div>
      {sheet.rows === 0 ? (
        <div ref={grid}>
          <p className="hint">Sheet này trống.</p>
        </div>
      ) : (
        <div
          className="sheet-grid"
          role="table"
          aria-label={sheet.name}
          aria-rowcount={sheet.rows}
          aria-colcount={sheet.widths.length}
          ref={grid}
          style={{ width, height: sheet.rows * ROW_HEIGHT }}
        >
          {line(0)}
          {body}
        </div>
      )}
      {chosen && (
        <div className="sheet-cell" aria-live="polite">
          {chosen.text}
        </div>
      )}
    </div>
  );
}
