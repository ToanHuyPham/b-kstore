import { Component, createRef, type ReactNode } from 'react';

type Props = {
  /** Thứ tự các dòng đang hiện, ví dụ các id nối lại. Chỉ khi nó đổi mới có hiệu ứng. */
  order: string;
  /** CSS selector của các dòng: dòng mất đi thì mờ dần, dòng mới hiện thì có vệt màu, dòng khác trượt tới chỗ mới. */
  rows: string;
  /** Phần nằm dưới các dòng, chỉ trượt theo. */
  along?: string;
  /** Đổi thì là một danh sách khác, ví dụ vừa lọc theo Nhãn, nên đổi ngay không hiệu ứng. */
  scope?: string;
  /** Vệt màu rộng ra ngoài mép bấy nhiêu px, cho thứ mà bìa che gần hết nền. */
  halo?: number;
  children: ReactNode;
};

/** `row` phải hỏi từ lúc còn trong danh sách: rời ra rồi thì `.trash > li` không khớp nữa. */
type Spot = { rect: DOMRect; parent: HTMLElement | null; row: boolean };
type Before = Map<HTMLElement, Spot>;

const OUT_MS = 160;
const MOVE_MS = 180;
const FLASH_MS = 1400;
const FLASH = 'color-mix(in srgb, var(--accent) 24%, transparent)';

const canMove = () => 'animate' in Element.prototype && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const inSight = (r: DOMRect) => r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;

/**
 * Danh sách mà người dùng thấy được cái gì vừa mất, cái gì vừa trở lại (US-28, US-29).
 * Chỉ dời bằng `translate` và đổi độ mờ, không đổi chiều cao, nên chữ không phải xếp lại ở từng khung hình.
 * Dùng class vì chỉ `getSnapshotBeforeUpdate` đo được chỗ cũ ngay trước khi DOM đổi, mà không phải đo ở mọi lần vẽ.
 */
export class Glide extends Component<Props> {
  private box = createRef<HTMLDivElement>();
  private moving: Animation[] = [];

  private all(): HTMLElement[] {
    const { rows, along } = this.props;
    return [...this.box.current!.querySelectorAll<HTMLElement>(along ? `${rows}, ${along}` : rows)].filter((e) => !e.inert);
  }

  getSnapshotBeforeUpdate(old: Props): Before | null {
    if (old.order === this.props.order || old.scope !== this.props.scope || !canMove()) return null;
    return new Map(this.all().map((e) => [e, { rect: e.getBoundingClientRect(), parent: e.parentElement, row: e.matches(this.props.rows) }]));
  }

  componentDidUpdate(_old: Props, _state: unknown, before: Before | null) {
    if (!before) return;
    // Lần trượt trước còn dở thì chỗ cũ đã đo đúng chỗ mắt đang thấy, bỏ nó đi để đo chỗ mới.
    for (const a of this.moving) a.cancel();
    this.moving = [];
    const { rows, halo = 0 } = this.props;
    const now = this.all().map((e) => ({ e, rect: e.getBoundingClientRect() }));
    const shift = new Map<HTMLElement, { x: number; y: number }>();
    for (const { e, rect } of now) {
      const was = before.get(e)?.rect;
      if (was) shift.set(e, { x: was.left - rect.left, y: was.top - rect.top });
    }
    for (const { e, rect } of now) {
      const outer = e.parentElement!.closest<HTMLElement>(rows);
      const from = shift.get(e);
      if (!from) {
        // Cả Mục vừa hiện thì một vệt cho cả Mục là đủ.
        if (e.matches(rows) && inSight(rect) && (!outer || before.has(outer))) enter(e, halo);
        continue;
      }
      // Mục đã trượt thì Tài liệu bên trong đi theo rồi, chỉ trượt thêm phần còn lại.
      const carried = (outer && shift.get(outer)) ?? { x: 0, y: 0 };
      const [x, y] = [from.x - carried.x, from.y - carried.y];
      if ((Math.abs(x) < 1 && Math.abs(y) < 1) || !(inSight(rect) || inSight(before.get(e)!.rect))) continue;
      this.moving.push(e.animate([{ translate: `${x}px ${y}px` }], { duration: MOVE_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)' }));
    }
    for (const [e, { rect, parent, row }] of before) if (row && !e.isConnected && parent?.isConnected && inSight(rect)) leave(e, rect, parent);
  }

  render() {
    return (
      <div className="glide" ref={this.box}>
        {this.props.children}
      </div>
    );
  }
}

function enter(e: HTMLElement, halo: number) {
  e.animate([{ opacity: 0, translate: '0 -6px' }], { duration: MOVE_MS, easing: 'ease-out' });
  const flash = { backgroundColor: FLASH, boxShadow: `0 0 0 ${halo}px ${FLASH}` };
  e.animate([flash, { ...flash, offset: 0.4 }, {}], { duration: FLASH_MS, easing: 'ease-out' });
}

/** Dòng thật đã mất ngay, chỉ còn cái bóng mờ dần ở chỗ cũ: không bấm được, máy đọc màn hình không thấy. */
function leave(e: HTMLElement, was: DOMRect, parent: HTMLElement) {
  const ghost = e.cloneNode(true) as HTMLElement;
  ghost.inert = true;
  ghost.ariaHidden = 'true';
  ghost.classList.add('leaving');
  Object.assign(ghost.style, { width: `${was.width}px`, height: `${was.height}px`, left: '0', top: '0' });
  parent.append(ghost);
  const at = ghost.getBoundingClientRect();
  Object.assign(ghost.style, { left: `${was.left - at.left}px`, top: `${was.top - at.top}px` });
  const gone = ghost.animate([{ opacity: 1 }, { opacity: 0, translate: '-20px 0' }], { duration: OUT_MS, easing: 'ease-in', fill: 'forwards' });
  gone.onfinish = () => ghost.remove();
}
