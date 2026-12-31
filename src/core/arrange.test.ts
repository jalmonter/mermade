import { describe, expect, it } from 'vitest';
import { align, distribute, guidesFor, pull } from './arrange';
import { overlaps, snapCenter } from './geometry';
import { WorkspaceStore } from './store';
import { newLayout, type EdgeLayout, type Point, type Rect } from './workspace';

const SIZE = { width: 160, height: 64 };
const rect = (x: number, y: number, width = 100, height = 50): Rect => ({ x, y, width, height });

function open(mermaid: string, at: Record<string, [number, number]> = {}, edges: Record<string, EdgeLayout> = {}) {
  const nodes = new Map(Object.entries(at).map(([id, [x, y]]) => [id, { position: { x, y } }]));
  const store = new WorkspaceStore({ mermaid, layout: { ...newLayout(), nodes, edges: new Map(Object.entries(edges)) } });
  store.setSizes(store.getState().graph!.nodes.map((n) => [n.id, SIZE]));
  return store;
}
const at = (store: WorkspaceStore, id: string): Point => store.getState().layout.nodes.get(id)!.position!;
function keep(store: WorkspaceStore, options: Parameters<WorkspaceStore['arrange']>[0]) {
  const arrangement = store.arrange(options);
  if ('problem' in arrangement) throw new Error(arrangement.problem);
  expect(store.keepArrangement(arrangement)).toBeUndefined();
}

describe('align and distribute', () => {
  const rects = new Map([
    ['a', rect(0, 0)],
    ['b', rect(48, 100, 60)],
    ['c', rect(200, 300, 40, 20)],
  ]);
  const xs = (points: Map<string, Point>) => [...points].map(([id, p]) => [id, p.x]);

  it('lines up sides', () => {
    expect(xs(align(rects, 'left'))).toEqual([['a', 0], ['b', 0], ['c', 0]]); // prettier-ignore
    expect(xs(align(rects, 'right'))).toEqual([['a', 140], ['b', 180], ['c', 200]]); // prettier-ignore
    expect([...align(rects, 'bottom').values()].map((p) => p.y)).toEqual([270, 270, 300]);
    expect([...align(rects, 'top').entries()].map(([id, p]) => p.x === rects.get(id)!.x)).toEqual([true, true, true]);
  });

  it('puts centers on the grid', () => {
    // The middle is 120, and the grid has 112 and 128.
    expect(xs(align(rects, 'center'))).toEqual([['a', 78], ['b', 98], ['c', 108]]); // prettier-ignore
  });

  it('makes the space between cards equal, in the order they are in', () => {
    const points = distribute(new Map([['c', rect(400, 0)], ['b', rect(110, 7, 200)], ['a', rect(0, 0)]]), 'x'); // prettier-ignore
    expect(Object.fromEntries(points)).toEqual({ a: { x: 0, y: 0 }, b: { x: 150, y: 7 }, c: { x: 400, y: 0 } });
  });
});

describe('guides', () => {
  it('pulls centers before sides, and only from close by', () => {
    expect(pull(rect(3, 200), [rect(0, 0)], 6)).toEqual({ x: -3, y: undefined });
    // The left sides are 1 apart, and the centers 4.
    expect(pull(rect(1, 200, 106), [rect(0, 0)], 6).x).toBe(-4);
    expect(pull(rect(1, 200, 160), [rect(0, 0)], 6).x).toBe(-1);
    expect(pull(rect(7, 200), [rect(0, 0)], 6).x).toBeUndefined();
  });

  it('draws a line across every card that is lined up', () => {
    expect(guidesFor(rect(0, 200), [rect(0, 0), rect(0, 400), rect(300, 90)])).toEqual([{ axis: 'x', at: 50, from: 0, to: 450 }]);
    expect(guidesFor(rect(0, 200, 160), [rect(0, 0)])).toEqual([{ axis: 'x', at: 0, from: 0, to: 250 }]);
    expect(guidesFor(rect(20, 200), [rect(0, 0)])).toEqual([]);
  });
});

describe('tidying up some cards', () => {
  const TEXT = 'flowchart LR\n a --> b --> c\n c --> d';
  const PLACES: Record<string, [number, number]> = { a: [0, 0], b: [16, 500], c: [500, 48], d: [2000, 0] };

  it('leaves the others alone, and stays around the same place', () => {
    const store = open(TEXT, PLACES);
    keep(store, { ids: new Set(['a', 'b', 'c']) });
    expect(at(store, 'd')).toEqual({ x: 2000, y: 0 });
    const [a, b, c] = ['a', 'b', 'c'].map((id) => at(store, id));
    expect([a.y, c.y]).toEqual([b.y, b.y]);
    expect(a.x < b.x && b.x < c.x).toBe(true);
    // The middle was at 330, 282.
    expect(Math.abs(b.x + 80 - 330)).toBeLessThanOrEqual(16);
    expect(Math.abs(b.y + 32 - 282)).toBeLessThanOrEqual(16);
    for (const p of [a, b, c]) expect(snapCenter(p, SIZE)).toEqual(p);
    store.undo();
    expect(at(store, 'b')).toEqual({ x: 16, y: 500 });
  });

  it("doesn't cover other cards", () => {
    const store = open(TEXT, { ...PLACES, d: [250, 250] });
    keep(store, { ids: new Set(['a', 'b', 'c']) });
    const d = { ...at(store, 'd'), ...SIZE };
    for (const id of ['a', 'b', 'c']) expect(overlaps({ ...at(store, id), ...SIZE }, d)).toBe(false);
  });

  it('frees only the ends of arrows that moved', () => {
    const sides: EdgeLayout = {
      sourceHandle: 'top',
      targetHandle: 'bottom',
      sourceOffset: 4,
      lane: 9,
      labelOffset: { x: 1, y: 2 },
    };
    const store = open(TEXT, PLACES, { 'a->b#0': { ...sides, type: 'straight' }, 'c->d#0': sides });
    keep(store, { ids: new Set(['a', 'b', 'c']) });
    expect(Object.fromEntries(store.getState().layout.edges)).toEqual({
      'a->b#0': { type: 'straight' },
      'c->d#0': { targetHandle: 'bottom', labelOffset: { x: 1, y: 2 } },
    });
  });

  it('works for the cards of a nested group, with arrows to the group', () => {
    const store = open('flowchart TB\n subgraph g\n subgraph h\n a --> b\n end\n c\n end\n d --> h', {
      a: [0, 0], b: [0, 16], c: [16, 0], d: [0, 900] }); // prettier-ignore
    keep(store, { ids: new Set(['a', 'b', 'c']) });
    const rects = ['a', 'b', 'c'].map((id) => ({ ...at(store, id), ...SIZE }));
    rects.forEach((r, i) => rects.slice(i + 1).forEach((other) => expect(overlaps(r, other)).toBe(false)));
  });
});

describe('changing the direction', () => {
  it('writes it in the text and turns the cards, as one step', () => {
    const store = open('flowchart LR\n a --> b');
    keep(store, { direction: 'TB' });
    expect(store.getState().source).toBe('flowchart TB\n a --> b');
    expect(store.getState().graph!.direction).toBe('TB');
    expect(at(store, 'b').x).toBe(at(store, 'a').x);
    expect(at(store, 'b').y).toBeGreaterThan(at(store, 'a').y);
    store.undo();
    expect(store.getState().source).toBe('flowchart LR\n a --> b');
    expect(at(store, 'b').y).toBe(at(store, 'a').y);
  });

  it.each([
    ['graph TD;a-->b', 'graph LR;a-->b'],
    ['flowchart\n a', 'flowchart LR\n a'],
    ['---\ntitle: TB\n---\n%% TB\nflowchart-elk  TB\n a', '---\ntitle: TB\n---\n%% TB\nflowchart-elk LR\n a'],
  ])('changes only the first line of %j', (before, after) => {
    const store = open(before);
    keep(store, { direction: 'LR' });
    expect(store.getState().source).toBe(after);
  });

  it('waits for syntax errors to be fixed', () => {
    const store = open('flowchart LR\n a');
    store.setSource('flowchart LR\n a -->');
    expect(store.arrange({ direction: 'TB' })).toHaveProperty('problem');
  });
});
