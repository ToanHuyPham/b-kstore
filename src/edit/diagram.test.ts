import { describe, expect, it } from 'vitest';
import { addBlock, addChild, arrange, bounds, changeBlock, connect, DATA_ID, DiagramHistory, EMPTY, fromSvg, moveBlock, removeBlock, sizeOf, toData, wirePath, type Diagram } from './diagram';

const at = (d: Diagram, id: number) => d.nodes.find((n) => n.id === id)!;
/** Ô gốc 1 có ba nhánh 2, 3, 4; nhánh 3 có nhánh 5. */
function tree(): Diagram {
  let [d] = addBlock(EMPTY, 'idea', 0, 0);
  for (const parent of [1, 1, 1, 3]) [d] = addChild(d, parent);
  return d;
}

function overlap(d: Diagram): boolean {
  const boxes = d.nodes.map((n) => ({ ...n, ...sizeOf(d, n) }));
  return boxes.some((a, i) => boxes.slice(i + 1).some((b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2));
}

describe('nhánh ý', () => {
  it('thêm nhánh thì tự xếp, không chồng nhau, ô gốc đứng yên', () => {
    const d = tree();
    expect(overlap(d)).toBe(false);
    expect([at(d, 1).x, at(d, 1).y]).toEqual([0, 0]);
    expect(at(d, 2).y < at(d, 3).y && at(d, 3).y < at(d, 4).y).toBe(true);
    expect(at(d, 5).x).toBeGreaterThan(at(d, 3).x);
    expect(arrange(d)).toEqual(d);
  });

  it('thêm bên trái, và nhánh của nhánh trái cũng đi về bên trái', () => {
    let [d, id] = addChild(tree(), 1, true);
    expect(at(d, id).x).toBeLessThan(0);
    const left = id;
    [d, id] = addChild(d, left);
    expect(at(d, id).x).toBeLessThan(at(d, left).x);
    expect(overlap(d)).toBe(false);
  });

  it('kéo nhánh lên trên hay sang bên kia thì đổi thứ tự, đổi bên, nhánh con đi theo', () => {
    let d = arrange(moveBlock(tree(), 4, 0, -500));
    expect(at(d, 4).y < at(d, 2).y).toBe(true);
    d = arrange(moveBlock(tree(), 3, -600, 0));
    expect(at(d, 3).x < 0 && at(d, 5).x < at(d, 3).x).toBe(true);
  });

  it('xóa thì mất cả nhánh con; hai ô nối vòng thì không lặp mãi', () => {
    const d = removeBlock(tree(), 3);
    expect(d.nodes.map((n) => n.id)).toEqual([1, 2, 4]);
    expect(d.edges).toEqual([{ from: 1, to: 2 }, { from: 1, to: 4 }]);
    const loop = { ...tree(), edges: [{ from: 1, to: 2 }, { from: 2, to: 1 }] };
    expect(arrange(loop).nodes).toHaveLength(5);
    expect(removeBlock(loop, 1).nodes.map((n) => n.id)).toEqual([3, 4, 5]);
  });
});

describe('thiết bị', () => {
  it('đặt trùng chỗ thì né ra, nối thì chỉ một dây', () => {
    let [d] = addBlock(EMPTY, 'router', 0, 0);
    [d] = addBlock(d, 'server', 0, 0);
    expect(overlap(d)).toBe(false);
    d = connect(d, 1, 2)!;
    expect(d.edges).toHaveLength(1);
    expect([connect(d, 2, 1), connect(d, 1, 1)]).toEqual([null, null]);
    expect(removeBlock(d, 1)).toMatchObject({ nodes: [{ id: 2 }], edges: [] });
  });

  it('dây chạm mép hai khối, mũi tên nằm ở cuối', () => {
    const d: Diagram = {
      nodes: [{ id: 1, kind: 'router', x: 0, y: 0, text: 'A' }, { id: 2, kind: 'server', x: 0, y: 200, text: 'B' }],
      edges: [{ from: 1, to: 2, arrow: true }],
    };
    expect(wirePath(d, d.edges[0])).toEqual({ path: 'M0 27L0 173', middle: { x: 0, y: 100 }, arrow: 'M0 173L-5 162L5 162z' });
    expect(bounds(d)).toEqual({ x: -75, y: -23, w: 150, h: 246 });
  });
});

it('lùi và tiến; gõ một ô chữ là một bước', () => {
  const [start] = addBlock(EMPTY, 'idea', 0, 0);
  const h = new DiagramHistory(start, () => {});
  for (const text of ['M', 'Mộ', 'Một']) h.change(changeBlock(h.now, 1, { text }), 'text:1');
  h.change(moveBlock(h.now, 1, 10, 0));
  h.undo();
  expect([h.now.nodes[0].text, h.now.nodes[0].x]).toEqual(['Một', 0]);
  h.undo();
  expect([h.now.nodes[0].text, h.canUndo]).toEqual(['Ý mới', false]);
  h.redo();
  h.change(changeBlock(h.now, 1, { text: 'Khác' }));
  expect([h.canRedo, h.now.nodes[0].text]).toEqual([false, 'Khác']);
});

it('đọc dữ liệu trong .svg, từ chối ảnh khác và dữ liệu hỏng', () => {
  const svg = (data: string) => `<svg xmlns="http://www.w3.org/2000/svg"><metadata id="${DATA_ID}">${data.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</metadata></svg>`;
  const d = changeBlock(tree(), 1, { text: 'R&D <1>' });
  expect(fromSvg(svg(toData(d)))).toEqual(d);
  expect(fromSvg('<svg xmlns="http://www.w3.org/2000/svg"/>')).toBeNull();
  expect(fromSvg(svg('{"nodes":1}'))).toBeNull();
  expect(fromSvg(svg(toData(d).replace('"idea"', '"la"')))).toBeNull();
  expect(fromSvg(svg(toData({ nodes: [], edges: [{ from: 1, to: 2 }] })))).toBeNull();
});
