/**
 * Trang đo của ticket 06, chỉ có khi build với VITE_THU_PDF=1 (xem ticket 06, "Cách đo lại"). Không vào bản phát hành.
 * Chờ 4 giây để lấy mức nền bộ nhớ, mở bản 1 qua `bookdoc://`, đo tới khi vẽ xong Trang đầu, rồi tự cuộn hết file.
 * Kết quả và lỗi hiện ở đầu trang. Bộ nhớ đo từ ngoài bằng scripts/do-pdf-thu.ps1.
 * Cách vẽ ở đây (bể canvas, mở lại file) là để đo, ticket 12 làm lại cho màn hình Đọc.
 */
import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { openPdf } from '../../convert/pdf';
import { originalUrl } from '../bookdoc';

/** Chỉ giữ hình của Trang đang xem và vài Trang quanh nó. */
const KEEP_BEFORE = 1;
const KEEP_AFTER = 2;
const PAGE_WIDTH = 800;
const PAUSE_MS = 4000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function ThuPdf() {
  const scroller = useRef<HTMLDivElement>(null);
  const [log, setLog] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    const say = (line: string) => {
      setLog((l) => [...l.slice(-30), line]);
    };
    // Bản release không có devtools, nên chép cảnh báo và lỗi của pdf.js lên màn hình.
    for (const level of ['log', 'warn', 'error'] as const) {
      const original = console[level].bind(console);
      console[level] = (...args: unknown[]) => {
        original(...args);
        say(`${level}: ${args.map(String).join(' ').slice(0, 300)}`);
      };
    }
    window.addEventListener('error', (e) => say(`onerror: ${e.message}`));
    window.addEventListener('unhandledrejection', (e) => say(`rejection: ${String(e.reason)}`));
    run(scroller.current!, say, () => alive).catch((e: unknown) => say(`loi ${String(e)}`));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div style={{ display: 'grid', gridTemplateRows: 'auto 1fr', height: '100vh' }}>
      <pre style={{ margin: 0, padding: 8, fontSize: 12 }}>{log.join('\n')}</pre>
      <div ref={scroller} style={{ overflow: 'auto' }} />
    </div>
  );
}

/**
 * Đọc thêm quá chừng này MB sau lúc mở thì đóng file rồi mở lại (VITE_THU_PDF_RECYCLE_MB). 0 là không làm.
 * Không tính phần đọc lúc mở (khoảng 26 MB với file thử), nếu không ngưỡng nhỏ sẽ mở lại liên tục.
 * pdf.js cấp một bộ đệm bằng cả file và giữ mọi đoạn đã đọc; đóng file thì worker của nó trả hết bộ nhớ.
 */
const RECYCLE_MB = Number(import.meta.env.VITE_THU_PDF_RECYCLE_MB ?? 0);

async function run(box: HTMLDivElement, say: (s: string) => void, alive: () => boolean) {
  say('cho');
  await sleep(PAUSE_MS);

  say('mo');
  const t0 = performance.now();
  const url = originalUrl(1);
  let opened = await openPdf(url);
  let fetchedBefore = 0;
  const doc = await opened.task.promise;
  let openCost = 0;
  const first = await doc.getPage(1);
  const scale = PAGE_WIDTH / first.getViewport({ scale: 1 }).width;
  const pageHeight = first.getViewport({ scale }).height;
  const pages = new Pages(doc, box, scale, pageHeight, (i, e) => say(`loi-ve trang ${i}: ${String(e)}`));
  await pages.show(1);
  const firstMs = Math.round(performance.now() - t0);
  const mb = () => ((fetchedBefore + opened.bytesFetched()) / 1024 / 1024).toFixed(1);
  say(`trang-dau ${firstMs}ms ${doc.numPages}trang nap${mb()}MB`);
  openCost = opened.bytesFetched();
  await sleep(PAUSE_MS);

  const t1 = performance.now();
  let slowest = 0;
  let recycles = 0;
  for (let i = 1; i <= doc.numPages && alive(); i++) {
    const ts = performance.now();
    if (RECYCLE_MB && opened.bytesFetched() - openCost > RECYCLE_MB * 1024 * 1024) {
      await pages.settle();
      const old = opened;
      fetchedBefore += old.bytesFetched();
      opened = await openPdf(url);
      pages.swap(await opened.task.promise);
      await old.task.destroy();
      recycles++;
    }
    box.scrollTop = (i - 1) * (pageHeight + 8);
    await pages.show(i);
    slowest = Math.max(slowest, performance.now() - ts);
  }
  const total = ((performance.now() - t1) / 1000).toFixed(1);
  say(`xong ${doc.numPages}trang ${total}s cham-nhat${Math.round(slowest)}ms nap${mb()}MB mo-lai${recycles}`);
}

/** Việc vẽ một Trang vào một canvas mượn từ bể. */
type Job = { done: Promise<void>; task?: RenderTask; cancelled: boolean; canvas: HTMLCanvasElement };

/**
 * Các Trang xếp dọc, mỗi Trang là một khung trống cùng cỡ. Chỉ Trang gần chỗ đang xem có hình.
 * Canvas lấy từ một bể cố định, dùng lại mà không đổi cỡ, để khỏi cấp lại bộ nhớ đồ họa mỗi Trang.
 */
class Pages {
  private readonly slots: HTMLDivElement[] = [];
  private readonly free: HTMLCanvasElement[] = [];
  private readonly jobs = new Map<number, Job>();

  constructor(
    private doc: PDFDocumentProxy,
    box: HTMLDivElement,
    private readonly scale: number,
    pageHeight: number,
    private readonly onError: (page: number, e: unknown) => void,
  ) {
    for (let i = 1; i <= doc.numPages; i++) {
      const d = document.createElement('div');
      d.style.cssText = `width:${PAGE_WIDTH}px;height:${pageHeight}px;margin:0 auto 8px;background:#fff`;
      box.append(d);
      this.slots.push(d);
    }
    this.canvasStyle = `display:block;width:${PAGE_WIDTH}px;height:${pageHeight}px`;
  }

  private readonly canvasStyle: string;

  /** Canvas rảnh trong bể. Bể chỉ lớn thêm khi mọi canvas đều đang dùng hoặc đang dừng vẽ. */
  private takeCanvas(): HTMLCanvasElement {
    const reused = this.free.pop();
    if (reused) return reused;
    const c = document.createElement('canvas');
    c.style.cssText = this.canvasStyle;
    return c;
  }

  /** Vẽ Trang `n` và vài Trang quanh nó, trả canvas của các Trang ở xa về bể. Xong khi Trang `n` vẽ xong. */
  async show(n: number) {
    const from = Math.max(1, n - KEEP_BEFORE);
    const to = Math.min(this.doc.numPages, n + KEEP_AFTER);
    for (const i of [...this.jobs.keys()]) if (i < from || i > to) this.forget(i);
    for (let i = from; i <= to; i++) if (!this.jobs.has(i)) this.jobs.set(i, this.draw(i));
    await this.jobs.get(n)!.done;
  }

  /** Chờ mọi Trang đang vẽ xong. */
  async settle() {
    await Promise.all([...this.jobs.values()].map((j) => j.done));
  }

  /** Dùng bản mở lại của cùng file. Hình đã vẽ vẫn giữ nguyên trên canvas. */
  swap(doc: PDFDocumentProxy) {
    this.doc = doc;
  }

  private draw(i: number): Job {
    const canvas = this.takeCanvas();
    this.slots[i - 1].append(canvas);
    const job: Job = { done: Promise.resolve(), cancelled: false, canvas };
    const doc = this.doc;
    job.done = (async () => {
      try {
        const page = await doc.getPage(i);
        if (job.cancelled) return;
        const viewport = page.getViewport({ scale: this.scale * (window.devicePixelRatio || 1) });
        if (canvas.width !== Math.floor(viewport.width)) canvas.width = viewport.width;
        if (canvas.height !== Math.floor(viewport.height)) canvas.height = viewport.height;
        job.task = page.render({ canvas, viewport });
        await job.task.promise;
        page.cleanup();
      } catch (e) {
        // Bị hủy vì đã cuộn đi chỗ khác thì bỏ qua, lỗi khác thì báo.
        if ((e as Error).name !== 'RenderingCancelledException') this.onError(i, e);
      }
    })();
    return job;
  }

  private forget(i: number) {
    const job = this.jobs.get(i)!;
    this.jobs.delete(i);
    job.cancelled = true;
    job.task?.cancel();
    job.canvas.remove();
    // Chỉ trả về bể khi đã dừng vẽ hẳn, để Trang khác không bị vẽ đè.
    void job.done.then(() => this.free.push(job.canvas));
  }
}
