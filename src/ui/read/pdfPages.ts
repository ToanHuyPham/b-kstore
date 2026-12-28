/**
 * Vẽ PDF nối dọc bằng pdf.js (US-15). Ngoài React, vì mỗi lần cuộn đều chạy.
 *
 * Giữ bộ nhớ thấp, theo số đo ở ticket 06:
 * - Chỉ Trang đang thấy và một Trang mỗi bên có hình.
 * - Canvas dùng lại, không đổi cỡ, vì đổi cỡ mỗi Trang làm tiến trình đồ họa phình lên.
 * - pdf.js giữ mọi đoạn file đã đọc. Đọc thêm quá `REOPEN_AFTER` thì mở bản mới song song rồi mới đóng bản cũ.
 */
import { TextLayer, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from 'pdfjs-dist';
import { openPdf, type OpenedPdf } from '../../convert/pdf';
import type { Highlight as Painted, Pen, PdfZoom, Stroke } from '../commands';
import { findRanges, FindMarks, type Finding } from './findWords';
import { clampAway, ERASER_PX, follow, Gesture, PAGE_UNITS, pathOf, PEN_COLOR, PEN_WIDTH, type Canvas, type Ink, type Tool } from './ink';
import { PAGE_GAP, PageLayout } from './pageLayout';
import { firstBox, holds, PictureFrame, pictureShape, type Box } from './pictureFrame';
import { HighlightPaint, nearest, readText, TextIndex, type Passage } from './passages';

const REOPEN_AFTER = 32 * 1024 * 1024;
/** Một canvas tối đa bấy nhiêu điểm ảnh (64 MB). Phóng to hơn nữa thì hình hơi mờ thay vì tốn thêm bộ nhớ. */
const MAX_PIXELS = 16 * 1024 * 1024;
const MAX_FREE_CANVASES = 3;
/** Đang cuộn nhanh thì chờ một chút rồi mới vẽ, để không vẽ những Trang chỉ lướt qua. */
const SETTLE_MS = 80;
const PX_PER_POINT = 96 / 72;
/** Từ khóa vừa tìm nằm cách mép trên bấy nhiêu px, để còn thấy vài dòng phía trước. */
const FOUND_TOP = 120;

const SVG = 'http://www.w3.org/2000/svg';

export type OutlineItem = { text: string; level: number; go: () => void };

type Hooks = {
  /** Đã mở được file, có bấy nhiêu Trang. */
  onCount: (pages: number) => void;
  /** Có Trang vừa vẽ xong. */
  onDrawn: () => void;
  onOutline: (items: OutlineItem[]) => void;
  /** Trang đang xem và mức phóng đang thấy, tính bằng phần trăm. */
  onShown: (page: number, percent: number) => void;
  /** Người dùng cuộn hay nhảy tới chỗ này. */
  onMoved: (page: number, ratio: number) => void;
  /** Đã xếp lại các Trang. */
  onSettled: () => void;
  onLink: (url: string) => void;
  onHover: (url: string | null) => void;
  onError: () => void;
};

/** Đích của link trong PDF: tên, hoặc `[Trang, {name: kiểu}, …tọa độ]`. */
type Dest = string | unknown[] | null | undefined;
type Job = { width: number; cancelled: boolean; task?: RenderTask };
/** `found` là các chỗ đang tô từ khóa trên Trang, `text` là lớp chữ, `painted` là mã các Đoạn tô đã vẽ. */
type Drawn = { width: number; canvas: HTMLCanvasElement; found?: Range[]; text?: HTMLElement; painted?: number[] };

export class PdfPages {
  private layout: PageLayout | null = null;
  private source: Source | null = null;
  private readonly slots: HTMLElement[] = [];
  private readonly images = new WeakMap<Stroke, SVGImageElement>();
  private readonly jobs = new Map<number, Job>();
  private readonly drawn = new Map<number, Drawn>();
  private readonly free: HTMLCanvasElement[] = [];
  private readonly resize = new ResizeObserver(() => {
    if (this.root.clientWidth !== this.frameWidth) this.relayout();
  });
  private readonly box: HTMLElement;
  private readonly root: HTMLElement;
  private readonly url: string;
  private readonly hooks: Hooks;
  private zoom: PdfZoom;
  private frameWidth = 0;
  private at: { page: number; ratio: number };
  /** `scrollTop` app vừa tự đặt: event cuộn đi kèm không phải của người dùng. */
  private placed: number | null = null;
  private readonly finding: Finding | null;
  private readonly marks: FindMarks | null;
  /** Trang có chỗ vừa tìm, còn phải cuộn tới từ khóa trong đó. */
  private seek: number | null;
  private highlights: Painted[] = [];
  private readonly paint = new HighlightPaint(window);
  private ink: Ink | null = null;
  private tool: Tool | null = null;
  /** Nét đang vẽ dở. */
  private live: { page: number; path: SVGPathElement } | null = null;
  private readonly pictures: PictureFrame;
  private frame = 0;
  private reopening = false;
  private destroyed = false;

  /** `box` là vùng cuộn, `root` là chỗ đặt các Trang trong đó. */
  constructor(
    box: HTMLElement,
    root: HTMLElement,
    url: string,
    start: { page: number; ratio: number },
    zoom: PdfZoom,
    finding: Finding | null,
    hooks: Hooks,
  ) {
    this.box = box;
    this.root = root;
    this.url = url;
    this.at = start;
    this.zoom = zoom;
    this.finding = finding;
    this.seek = finding?.seek ? start.page : null;
    this.marks = finding && new FindMarks(window);
    this.hooks = hooks;
    this.pictures = new PictureFrame(root, { boxOf: (s) => this.boxOf(s), move: (s, to) => this.movePicture(s, to), remove: (s) => this.ink?.erase(s, []) });
    this.start().catch(() => this.fail());
  }

  private async start() {
    const source = await Source.open(this.url);
    if (this.destroyed) return source.close();
    this.source = source;
    const { doc } = source;
    this.hooks.onCount(doc.numPages);
    const page = await doc.getPage(Math.min(this.at.page, doc.numPages));
    if (this.destroyed) return;
    // Chỉ xảy ra khi vừa Thay file: chỗ cũ không còn thì về đầu (US-27).
    if (this.at.page > doc.numPages) this.at = { page: 1, ratio: 0 };
    this.layout = new PageLayout(doc.numPages, sizeOf(page));
    for (let i = 0; i < doc.numPages; i++) {
      const slot = document.createElement('div');
      slot.className = 'pdf-page';
      this.slots.push(slot);
    }
    this.root.replaceChildren(...this.slots);
    this.box.addEventListener('scroll', this.onScroll);
    this.root.addEventListener('pointerdown', this.onPointerDown);
    this.relayout();
    this.resize.observe(this.root);
    const outline = await readOutline(doc, (dest) => void this.goToDest(dest));
    if (!this.destroyed) this.hooks.onOutline(outline);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.box.removeEventListener('scroll', this.onScroll);
    this.root.removeEventListener('pointerdown', this.onPointerDown);
    for (const page of [...this.jobs.keys()]) this.cancel(page);
    for (const { canvas } of this.drawn.values()) discard(canvas);
    this.free.forEach(discard);
    this.marks?.close();
    this.pictures.close();
    this.paint.close();
    this.root.replaceChildren();
    void this.source?.close();
  }

  setZoom(zoom: PdfZoom) {
    if (zoom === this.zoom) return;
    this.zoom = zoom;
    this.relayout();
  }

  /** Chỗ đang xem. `null` khi chưa mở xong PDF. */
  here(): { page_no: number; ratio: number } | null {
    return this.layout ? { page_no: this.at.page, ratio: this.at.ratio } : null;
  }

  /** Nhảy tới Trang `page`. */
  goTo(page: number, ratio = 0) {
    this.seek = null;
    this.at = { page, ratio };
    // Chưa mở xong thì `start` sẽ hiện ra ở chỗ này.
    if (this.layout) this.place();
    this.hooks.onMoved(page, ratio);
  }

  // ---------- Đoạn tô (US-48) ----------

  setHighlights(list: Painted[]) {
    this.highlights = list;
    for (const page of this.drawn.keys()) this.paintPage(page);
  }

  private paintPage(n: number) {
    const drawn = this.drawn.get(n);
    if (!drawn?.text) return;
    drawn.painted?.forEach((id) => this.paint.remove(id));
    const mine = this.highlights.filter((h) => !h.is_lost && h.position.page_no === n);
    drawn.painted = mine.map((h) => h.id);
    if (mine.length === 0) return;
    const index = new TextIndex(drawn.text);
    const slot = this.slots[n - 1].getBoundingClientRect();
    for (const h of mine) {
      const ranges = index.find(h.quote).map((at) => index.range(at, h.quote));
      if (ranges.length === 0) continue;
      const y = slot.top + (h.position.ratio ?? 0) * slot.height;
      const range = ranges.length === 1 ? ranges[0] : nearest(ranges, (r) => Math.abs(r.getBoundingClientRect().top - y));
      this.paint.add(h.id, range, h.color, h.note !== '');
    }
  }

  /** Chữ đang bôi đen, mỗi Trang một đoạn. */
  selected(): Passage[] {
    const selection = getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return [];
    const range = selection.getRangeAt(0);
    return [...this.drawn]
      .sort(([a], [b]) => a - b)
      .flatMap(([page_no, { text }]) => {
        if (!text || !range.intersectsNode(text)) return [];
        const index = new TextIndex(text);
        const span = index.span(range);
        const quote = readText(text, range);
        if (!span || !quote) return [];
        const slot = this.slots[page_no - 1].getBoundingClientRect();
        const top = index.range(span[0], quote).getBoundingClientRect().top;
        return [{ position: { page_no, ratio: Math.min(1, Math.max(0, (top - slot.top) / slot.height)) }, quote }];
      });
  }

  /** Đoạn tô dưới con trỏ, và khung chữ của nó. */
  highlightAt(x: number, y: number): number | null {
    return this.paint.at(x, y);
  }

  highlightRange(id: number): Range | undefined {
    return this.paint.get(id);
  }

  // ---------- Nét bút (US-49) ----------

  setInk(ink: Ink | null) {
    this.ink = ink;
    this.paintInk(null);
  }

  /** Đang cầm bút nào. `null` là đang đọc: bôi đen chữ, bấm link như thường. */
  setTool(tool: Tool | null) {
    this.tool = tool;
    this.root.classList.toggle('inking', tool !== null);
    this.root.classList.toggle('erasing', tool === 'eraser');
    if (tool) this.pictures.close();
  }

  /** Vẽ lại nét của Trang `page`, `null` là mọi Trang đang có hình. */
  paintInk(page: number | null) {
    for (const n of page === null ? this.drawn.keys() : [page]) if (this.drawn.has(n)) this.drawInk(n);
    this.pictures.refresh();
  }

  private drawInk(n: number) {
    const slot = this.slots[n - 1];
    const strokes = this.ink?.onPage(n) ?? [];
    // Ảnh dán nằm dưới các nét, để vẽ đè lên được.
    const paths: SVGElement[] = strokes.filter((s) => s.picture).map((s) => this.imageFor(s));
    paths.push(...strokes.filter((s) => !s.picture).map((s) => this.pathFor(s.color, s.points)));
    if (this.live?.page === n) paths.push(this.live.path);
    let layer = slot.querySelector<SVGSVGElement>('.ink');
    if (paths.length === 0) return layer?.remove();
    if (!layer) {
      layer = document.createElementNS(SVG, 'svg');
      layer.classList.add('ink');
      layer.setAttribute('viewBox', `0 0 ${PAGE_UNITS} ${this.pageHeight(n)}`);
      layer.setAttribute('preserveAspectRatio', 'none');
      layer.setAttribute('aria-hidden', 'true');
      slot.append(layer);
    }
    layer.replaceChildren(...paths);
  }

  private pathFor(color: Pen, points: number[]): SVGPathElement {
    const path = document.createElementNS(SVG, 'path');
    path.classList.add(color);
    path.setAttribute('stroke', PEN_COLOR[color]);
    path.setAttribute('stroke-width', String(PEN_WIDTH[color]));
    this.shape(path, points);
    return path;
  }

  /** Dùng lại ảnh đã nạp: vẽ thêm một nét thì ảnh không chớp. */
  private imageFor(s: Stroke): SVGImageElement {
    let image = this.images.get(s);
    if (!image) this.images.set(s, (image = pictureShape(s)));
    return image;
  }

  private shape(path: SVGPathElement, points: number[]) {
    path.setAttribute('d', pathOf(points));
    // Ra tới lề Trang: nền ở đó có thể tối nên phần ngoài lề đổi màu, xem `PageEdges` trong `PdfView.tsx`.
    path.classList.toggle('off', points.some((x, i) => i % 2 === 0 && (x < 0 || x > PAGE_UNITS)));
  }

  // ---------- Ảnh dán (US-54) ----------

  /** Khung của ảnh, hay của nét, theo cửa sổ. `null` khi nó không còn, hay Trang của nó đang không có hình. */
  private boxOf(s: Stroke): Box | null {
    const n = s.page_no!;
    if (!this.drawn.has(n) || !this.ink?.onPage(n).includes(s)) return null;
    const r = this.slots[n - 1].getBoundingClientRect();
    const [xs, ys] = [0, 1].map((k) => s.points.filter((_, i) => i % 2 === k).map((v) => (v * r.width) / PAGE_UNITS + (k ? r.top : r.left)));
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
  }

  /** Trang đang có hình ở gần giữa khung `b` nhất. 0 khi chưa Trang nào có hình. */
  private pageUnder(b: Box): number {
    return this.pageAt((b.top + b.bottom) / 2);
  }

  /** Tọa độ trên Trang `n` của các điểm theo cửa sổ. */
  private onPaper(n: number, points: number[]): number[] {
    const r = this.slots[n - 1].getBoundingClientRect();
    return points.map((v, i) => clampAway(((v - (i % 2 ? r.top : r.left)) * PAGE_UNITS) / r.width));
  }

  /** Dán một ảnh cỡ `width` × `height` vào chỗ `at` theo cửa sổ, rồi chọn nó. */
  addPicture(hash: string, width: number, height: number, at: { x: number; y: number }) {
    const box = firstBox(width, height, at, this.box.getBoundingClientRect());
    const page_no = this.pageUnder(box);
    if (!page_no || !this.ink) return;
    const points = this.onPaper(page_no, [box.left, box.top, box.right, box.bottom]);
    const picture: Stroke = { id: 0, page_no, anchor: null, color: 'black', points, picture: hash };
    this.ink.draw(picture);
    this.pictures.select(picture);
  }

  /** Dời ảnh tới khung `to`, có khi sang Trang khác. Các nét vẽ trên ảnh đi theo. */
  private movePicture(picture: Stroke, to: Box): Stroke {
    const ink = this.ink!;
    const from = this.boxOf(picture)!;
    const page_no = this.pageUnder(to);
    const on = [...this.drawn.keys()].flatMap((n) => ink.onPage(n)).filter((s) => !s.picture && holds(from, this.boxOf(s)!));
    const grow = (to.right - to.left) / (from.right - from.left);
    const moved = on.map((s): Stroke => {
      const r = this.slots[s.page_no! - 1].getBoundingClientRect();
      const points = s.points.map((v, i) => {
        const [old, now, start] = i % 2 ? [from.top, to.top, r.top] : [from.left, to.left, r.left];
        return now + (start + (v * r.width) / PAGE_UNITS - old) * grow;
      });
      return { ...s, id: 0, page_no, points: this.onPaper(page_no, points) };
    });
    const next: Stroke = { ...picture, id: 0, page_no, points: this.onPaper(page_no, [to.left, to.top, to.right, to.bottom]) };
    ink.replace([picture, ...on], [next, ...moved]);
    return next;
  }

  /** Bề cao Trang `n` theo đơn vị của Nét bút. */
  private pageHeight(n: number): number {
    const { width, height } = this.layout!.size(n);
    return Math.round((height / width) * PAGE_UNITS);
  }

  /** Trang dưới con trỏ. Ở lề hay ở khe giữa hai Trang thì lấy Trang gần nhất đang có hình. */
  private pageNear(e: PointerEvent): number {
    const slot = (e.target as Element).closest<HTMLElement>('.pdf-page');
    return slot ? this.slots.indexOf(slot) + 1 : this.pageAt(e.clientY);
  }

  /** Trang đang có hình ở gần độ cao `y` của cửa sổ nhất. 0 khi chưa có. */
  private pageAt(y: number): number {
    const away = (n: number) => {
      const { top, bottom } = this.slots[n - 1].getBoundingClientRect();
      return Math.max(top - y, 0, y - bottom);
    };
    return this.drawn.size ? nearest([...this.drawn.keys()], away) : 0;
  }

  /** Vẽ hay tẩy từ lúc nhấn xuống tới lúc thả ra. Nét thuộc về Trang nơi bắt đầu vẽ, kể cả phần nằm ngoài Trang đó. */
  private draws(e: PointerEvent, tool: Tool, ink: Ink) {
    const page = this.pageNear(e);
    if (!this.drawn.has(page)) return;
    e.preventDefault();
    const slot = this.slots[page - 1];
    // Tẩy chạm được cả nét của Trang khác đang có hình, đổi sang tọa độ của Trang này.
    const flat = new Map<Stroke, Stroke>();
    if (tool === 'eraser') {
      const here = slot.getBoundingClientRect();
      for (const n of this.drawn.keys()) {
        const r = this.slots[n - 1].getBoundingClientRect();
        const [x, y] = [r.left - here.left, r.top - here.top].map((v) => (v / here.width) * PAGE_UNITS);
        for (const s of ink.onPage(n)) if (!s.picture) flat.set({ ...s, points: s.points.map((v, i) => (v * r.width) / here.width + (i % 2 ? y : x)) }, s);
      }
    }
    const canvas: Canvas = {
      onPage: () => [...flat.keys()],
      erase: (s, drag) => {
        ink.erase(flat.get(s)!, drag);
        flat.delete(s);
      },
      add: (...stroke) => ink.add(...stroke),
    };
    const gesture = new Gesture(canvas, page, tool, (points) => {
      if (this.live) return this.shape(this.live.path, points);
      this.live = { page, path: this.pathFor(tool as Pen, points) };
      this.drawInk(page);
    });
    const step = (m: PointerEvent) => {
      const r = slot.getBoundingClientRect();
      const unit = PAGE_UNITS / r.width;
      // Kéo ra ngoài vùng đọc thì dừng ở mép vùng đọc.
      const area = this.box.getBoundingClientRect();
      const x = Math.max(area.left, Math.min(area.left + this.box.clientWidth, m.clientX));
      const y = Math.max(area.top, Math.min(area.top + this.box.clientHeight, m.clientY));
      gesture.step([clampAway((x - r.left) * unit), clampAway((y - r.top) * unit)], ERASER_PX * unit);
    };
    step(e);
    follow(this.root, e, (m) => (m.getCoalescedEvents?.() ?? []).concat(m).forEach(step), () => {
      this.live = null;
      gesture.end();
    });
  }

  // ---------- Xếp Trang và cuộn ----------

  private relayout() {
    const { layout } = this;
    if (!layout) return;
    this.frameWidth = this.root.clientWidth || this.frameWidth;
    layout.arrange(this.zoom, this.frameWidth);
    let wide = false;
    this.slots.forEach((slot, i) => {
      const { width, height } = layout.box(i + 1);
      wide ||= width > this.frameWidth;
      slot.style.width = `${width}px`;
      slot.style.height = `${height}px`;
      // Lớp chữ của pdf.js tính cỡ theo biến này, nên tự co giãn cùng Trang.
      slot.style.setProperty('--total-scale-factor', String((width / layout.size(i + 1).width) * PX_PER_POINT));
    });
    this.root.classList.toggle('wide', wide);
    this.place();
    this.pictures.refresh();
    this.hooks.onSettled();
  }

  /** Đưa chỗ đang đọc về đầu màn hình. */
  private place() {
    const { page, ratio } = this.at;
    const top = page === 1 && ratio === 0 ? 0 : this.offset() + this.layout!.topOf(page, ratio) - PAGE_GAP;
    this.box.scrollTop = top;
    this.placed = this.box.scrollTop;
    this.show(page);
    this.draw(0);
  }

  /** Trang đầu cách đầu vùng cuộn bao nhiêu. */
  private offset(): number {
    return this.root.getBoundingClientRect().top - this.box.getBoundingClientRect().top + this.box.scrollTop;
  }

  private readonly onScroll = () => {
    if (this.placed !== null && Math.abs(this.box.scrollTop - this.placed) < 2) return;
    this.placed = null;
    this.seek = null;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      const layout = this.layout!;
      const y = this.box.scrollTop - this.offset() + PAGE_GAP;
      this.at = layout.at(y);
      // Trang cuối thường không lên tới đầu màn hình được: thấy hết nó thì tính là đang ở Trang cuối.
      this.show(y - PAGE_GAP + this.box.clientHeight >= layout.height ? layout.count : this.at.page);
      this.hooks.onMoved(this.at.page, this.at.ratio);
      this.draw(SETTLE_MS);
    });
  };

  private show(page: number) {
    this.hooks.onShown(page, Math.round(this.layout!.scale(page, this.zoom, this.frameWidth) * 100));
  }

  /** Đang cầm bút thì vẽ. Không thì Trang rộng hơn khung kéo được bằng chuột, bấm vào chữ vẫn là bôi đen. */
  private readonly onPointerDown = (e: PointerEvent) => {
    const { box, root } = this;
    if (this.tool && this.ink) return void (e.button === 0 && !this.live && this.draws(e, this.tool, this.ink));
    if (e.button === 0 && (e.target as Element).localName === 'image') {
      const picture = [...this.drawn.keys()].flatMap((n) => this.ink?.onPage(n) ?? []).find((s) => this.images.get(s) === e.target);
      if (picture) return this.pictures.press(picture, e);
    }
    if (e.button !== 0 || e.pointerType !== 'mouse' || box.scrollWidth <= box.clientWidth + 1) return;
    if ((e.target as Element).closest('.textLayer span, button')) return;
    e.preventDefault();
    getSelection()?.removeAllRanges();
    const from = { x: e.clientX, y: e.clientY, left: box.scrollLeft, top: box.scrollTop };
    root.classList.add('panning');
    const move = (m: PointerEvent) => {
      box.scrollLeft = from.left - (m.clientX - from.x);
      box.scrollTop = from.top - (m.clientY - from.y);
    };
    follow(this.root, e, move, () => root.classList.remove('panning'));
  };

  // ---------- Vẽ ----------

  /** Vẽ các Trang quanh chỗ đang xem, bỏ hình của Trang ở xa. */
  private draw(delay: number) {
    const layout = this.layout!;
    const y = this.box.scrollTop - this.offset();
    const [first, last] = layout.visible(y, y + this.box.clientHeight);
    const from = Math.max(1, first - 1);
    const to = Math.min(layout.count, last + 1);
    for (const page of [...this.jobs.keys()]) if (page < from || page > to) this.cancel(page);
    for (const page of [...this.drawn.keys()]) if (page < from || page > to) this.erase(page);
    // Trang đang thấy vẽ trước.
    const order = [last + 1, first - 1].filter((p) => p >= from && p <= to);
    for (let p = last; p >= first; p--) order.unshift(p);
    for (const page of order) {
      const { width } = layout.box(page);
      const job = this.jobs.get(page);
      if (job ? job.width === width : this.drawn.get(page)?.width === width) continue;
      this.cancel(page);
      const next: Job = { width, cancelled: false };
      this.jobs.set(page, next);
      void this.source!.use((doc) => this.drawPage(doc, page, next, delay)).then(() => {
        if (this.jobs.get(page) === next) this.jobs.delete(page);
        this.reopenIfHeavy();
      });
    }
  }

  private async drawPage(doc: PDFDocumentProxy, n: number, job: Job, delay: number) {
    let canvas: HTMLCanvasElement | null = null;
    let page: PDFPageProxy | undefined;
    try {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      if (job.cancelled) return;
      page = await doc.getPage(n);
      if (job.cancelled) return;
      // Cỡ thật khác cỡ đoán: xếp lại, việc đó tự mở một lượt vẽ mới cho Trang này.
      if (this.layout!.setSize(n, sizeOf(page))) {
        this.cancel(n);
        this.relayout();
        return;
      }
      const base = page.getViewport({ scale: 1 });
      const scale = (job.width / base.width) * devicePixelRatio;
      const limit = Math.sqrt(MAX_PIXELS / (base.width * base.height));
      const viewport = page.getViewport({ scale: Math.min(scale, limit) });
      canvas = this.takeCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      job.task = page.render({ canvas, viewport });
      await job.task.promise;
      if (job.cancelled) return;
      this.erase(n);
      this.drawn.set(n, { width: job.width, canvas });
      this.slots[n - 1].replaceChildren(canvas);
      canvas = null;
      this.drawInk(n);
      this.pictures.refresh();
      this.hooks.onDrawn();
      const layers = [await textLayer(page), await this.links(page)];
      if (job.cancelled) return;
      this.slots[n - 1].append(...layers.filter((l) => l !== null));
      if (layers[0]) {
        this.drawn.get(n)!.text = layers[0];
        this.paintPage(n);
        this.mark(n, layers[0]);
      }
    } catch {
      // Bị hủy vì đã cuộn đi chỗ khác hay đã đóng thì không phải lỗi.
      if (!job.cancelled) this.fail();
    } finally {
      if (canvas) this.release(canvas);
      // Kể cả khi bị hủy giữa chừng: không dọn thì pdf.js giữ ảnh đã giải nén của Trang này.
      page?.cleanup();
    }
  }

  /** Tô từ khóa vừa tìm trên Trang `n`, và lần đầu thì cuộn tới nó nếu còn nằm ngoài màn hình. */
  private mark(n: number, text: HTMLElement) {
    if (!this.finding || !this.marks) return;
    const { ranges, focus } = findRanges(text, this.finding.query, null, this.seek === n ? text : null);
    this.marks.add(ranges);
    this.drawn.get(n)!.found = ranges;
    if (this.seek !== n) return;
    this.seek = null;
    if (!focus) return;
    const [word, slot, box] = [focus, this.slots[n - 1], this.box].map((x) => x.getBoundingClientRect());
    if (word.bottom < box.bottom - FOUND_TOP / 2) return;
    this.at = { page: n, ratio: Math.max(0, (word.top - slot.top - FOUND_TOP) / slot.height) };
    this.place();
  }

  private cancel(page: number) {
    const job = this.jobs.get(page);
    if (!job) return;
    job.cancelled = true;
    job.task?.cancel();
    this.jobs.delete(page);
  }

  private erase(page: number) {
    const old = this.drawn.get(page);
    if (!old) return;
    this.drawn.delete(page);
    this.marks?.remove(old.found ?? []);
    old.painted?.forEach((id) => this.paint.remove(id));
    this.slots[page - 1].replaceChildren();
    this.release(old.canvas);
  }

  /** Canvas đúng cỡ này: lấy lại cái đang rảnh, không có thì tạo mới. */
  private takeCanvas(width: number, height: number): HTMLCanvasElement {
    const i = this.free.findIndex((c) => c.width === width && c.height === height);
    if (i >= 0) return this.free.splice(i, 1)[0];
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  private release(canvas: HTMLCanvasElement) {
    if (this.destroyed) return discard(canvas);
    this.free.push(canvas);
    if (this.free.length > MAX_FREE_CANVASES) discard(this.free.shift()!);
  }

  private reopenIfHeavy() {
    const old = this.source;
    if (!old || this.reopening || this.destroyed || old.extraBytes() < REOPEN_AFTER) return;
    this.reopening = true;
    void Source.open(this.url)
      .then(
        (next) => {
          if (this.destroyed) return next.close();
          this.source = next;
          return old.close();
        },
        () => {}, // Không mở lại được thì dùng tiếp bản đang có.
      )
      .finally(() => (this.reopening = false));
  }

  private fail() {
    if (!this.destroyed) this.hooks.onError();
  }

  // ---------- Link ----------

  /** Các vùng link của Trang. Là nút bấm chứ không phải `<a href>`, để không có gì tự mở được địa chỉ. */
  private async links(page: PDFPageProxy): Promise<HTMLElement | null> {
    type Annotation = { subtype: string; rect: number[]; url?: string; unsafeUrl?: string; dest?: Dest };
    const base = page.getViewport({ scale: 1 });
    const layer = document.createElement('div');
    for (const a of (await page.getAnnotations()) as Annotation[]) {
      const url = a.url ?? a.unsafeUrl;
      if (a.subtype !== 'Link' || (!url && !a.dest)) continue;
      const [x1, y1] = base.convertToViewportPoint(a.rect[0], a.rect[1]) as [number, number];
      const [x2, y2] = base.convertToViewportPoint(a.rect[2], a.rect[3]) as [number, number];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pdf-link';
      b.setAttribute('aria-label', url ?? 'Tới chỗ khác trong Tài liệu');
      b.style.left = `${(Math.min(x1, x2) / base.width) * 100}%`;
      b.style.top = `${(Math.min(y1, y2) / base.height) * 100}%`;
      b.style.width = `${(Math.abs(x2 - x1) / base.width) * 100}%`;
      b.style.height = `${(Math.abs(y2 - y1) / base.height) * 100}%`;
      b.addEventListener('click', () => (url ? this.hooks.onLink(url) : void this.goToDest(a.dest)));
      if (url) {
        b.addEventListener('mouseenter', () => this.hooks.onHover(url));
        b.addEventListener('mouseleave', () => this.hooks.onHover(null));
      }
      layer.append(b);
    }
    return layer.childElementCount ? layer : null;
  }

  private async goToDest(dest: Dest) {
    try {
      const target = await this.source!.use((doc) => findDest(doc, dest));
      if (target && !this.destroyed) this.goTo(target.page, target.ratio);
    } catch {
      // Link hỏng trong file: đứng yên.
    }
  }
}

/** Một lần mở file. Chỉ đóng khi không còn việc nào dùng tới. */
class Source {
  readonly doc: PDFDocumentProxy;
  private readonly opened: OpenedPdf;
  private readonly openCost: number;
  private readonly work = new Set<Promise<void>>();

  private constructor(opened: OpenedPdf, doc: PDFDocumentProxy) {
    this.opened = opened;
    this.doc = doc;
    this.openCost = opened.bytesFetched();
  }

  static async open(url: string): Promise<Source> {
    const opened = await openPdf(url);
    return new Source(opened, await opened.task.promise);
  }

  /** Số byte đã đọc sau lúc mở. */
  extraBytes(): number {
    return this.opened.bytesFetched() - this.openCost;
  }

  use<T>(action: (doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
    const result = action(this.doc);
    const done = result.then(
      () => {},
      () => {},
    );
    this.work.add(done);
    void done.then(() => this.work.delete(done));
    return result;
  }

  async close() {
    await Promise.all(this.work);
    await this.opened.task.destroy();
  }
}

function sizeOf(page: PDFPageProxy) {
  const { width, height } = page.getViewport({ scale: PX_PER_POINT });
  return { width, height };
}

/** Lớp chữ trong suốt nằm trên hình, để bôi đen và chép. Trang không có chữ thì `null`. */
async function textLayer(page: PDFPageProxy): Promise<HTMLElement | null> {
  const content = await page.getTextContent();
  if (content.items.length === 0) return null;
  const container = document.createElement('div');
  container.className = 'textLayer';
  await new TextLayer({ textContentSource: content, container, viewport: page.getViewport({ scale: 1 }) }).render();
  return container;
}

async function findDest(doc: PDFDocumentProxy, dest: Dest): Promise<{ page: number; ratio: number } | null> {
  const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
  if (!Array.isArray(explicit)) return null;
  const [ref, kind, ...args] = explicit as [unknown, { name?: string } | undefined, ...unknown[]];
  const index = typeof ref === 'number' ? ref : await doc.getPageIndex(ref as Parameters<typeof doc.getPageIndex>[0]);
  if (index < 0 || index >= doc.numPages) return null;
  // XYZ là [trái, trên, phóng]; FitH, FitBH là [trên]. Kiểu khác thì về đầu Trang.
  const y = kind?.name === 'XYZ' ? args[1] : kind?.name === 'FitH' || kind?.name === 'FitBH' ? args[0] : null;
  if (typeof y !== 'number') return { page: index + 1, ratio: 0 };
  const base = (await doc.getPage(index + 1)).getViewport({ scale: 1 });
  const top = (base.convertToViewportPoint(0, y) as [number, number])[1];
  return { page: index + 1, ratio: Math.min(1, Math.max(0, top / base.height)) };
}

/** Mục lục có sẵn trong PDF, lấy hai cấp đầu. */
async function readOutline(doc: PDFDocumentProxy, go: (dest: Dest) => void): Promise<OutlineItem[]> {
  type Node = { title: string; dest: Dest; items: Node[] };
  const top = ((await doc.getOutline().catch(() => null)) ?? []) as Node[];
  const items: OutlineItem[] = [];
  const walk = (nodes: Node[], level: number) => {
    for (const n of nodes) {
      if (n.title.trim() && n.dest) items.push({ text: n.title.trim(), level, go: () => go(n.dest) });
      if (level < 2) walk(n.items, level + 1);
    }
  };
  walk(top, 1);
  return items;
}

/** Trả bộ nhớ của canvas ngay, không chờ trình duyệt dọn. */
function discard(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}
