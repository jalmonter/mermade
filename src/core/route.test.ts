import { describe, expect, it } from 'vitest';
import { graphOf, stateOf } from './testing';
import { borderLength, ignoredSettings, passesBehind, routeArrows, routeInput, sharedLength } from './route';

type Edges = Parameters<typeof stateOf>[2];
const PLACES = { a: [0, 0], b: [600, 0] } as const;
const routes = (text: string, places: Parameters<typeof stateOf>[1], edges?: Edges) => {
  const state = stateOf(text, places, edges);
  const input = routeInput({ ...state, graph: graphOf(text) });
  return { input, all: [...routeArrows(input).values()] };
};
/** Every card that an arrow is behind, other than its own. */
const hidden = ({ input, all }: ReturnType<typeof routes>) =>
  all.flatMap(({ id, edge, line }) =>
    [...input.cards].flatMap(([card, rect]) =>
      card !== edge.source && card !== edge.target && passesBehind(line, rect) ? [`${id} ${card}`] : [],
    ),
  );

describe('arrows', () => {
  it('stay as they were when nothing is in the way', () => {
    const { all } = routes('flowchart LR\n a --> b', PLACES);
    expect(all[0]).toMatchObject({ source: { side: 'right' }, target: { side: 'left' }, lane: 0 });
    expect(all[0].line.points).toEqual([
      { x: 163, y: 40 },
      { x: 597, y: 40 },
    ]);
  });

  it("don't double back between cards that are close together", () => {
    const { all } = routes('flowchart LR\n a --> b', { a: [0, 0], b: [190, 60] });
    expect(all[0].line.points.map((p) => p.x)).toEqual([163, 175, 175, 187]);
    expect(all[0].line.axis).toBe('x');
  });

  it('go around cards', () => {
    expect(hidden(routes('flowchart LR\n a --> b\n c', { ...PLACES, c: [300, 0] }))).toEqual([]);
  });

  it('go around cards without changing the sides that were chosen', () => {
    // The usual path turns halfway, which is behind c.
    const found = routes(
      'flowchart LR\n a --> b\n c',
      { a: [0, 0], b: [600, 400], c: [300, 160] },
      {
        'a->b#0': { sourceHandle: 'right', targetHandle: 'left' },
      },
    );
    expect(hidden(found)).toEqual([]);
    expect(found.all[0]).toMatchObject({ source: { side: 'right' }, target: { side: 'left' } });
    expect(found.all[0].lane).not.toBe(0);
  });

  it('use the lane that was chosen, even behind a card', () => {
    const { all } = routes('flowchart LR\n a --> b\n c', { a: [0, 0], b: [600, 400], c: [300, 160] }, { 'a->b#0': { lane: 30 } });
    expect(all[0].lane).toBe(30);
    expect(all[0].line.points[1].x).toBe(410);
  });

  it('that connect the same sides of the same cards stay apart, with their labels', () => {
    const sides = { sourceHandle: 'top', targetHandle: 'top' } as const;
    const text = 'flowchart LR\n a -- "one way" --> b\n b -- "and back" --> a';
    const straight = { sourceHandle: 'right', targetHandle: 'left' } as const;
    const back = { sourceHandle: 'left', targetHandle: 'right' } as const;
    for (const edges of [
      { 'a->b#0': sides, 'b->a#0': sides },
      { 'a->b#0': straight, 'b->a#0': back },
    ]) {
      const [one, two] = routes(text, PLACES, edges).all;
      expect(sharedLength(one.line, two.line, 20)).toBeLessThan(24);
      const [a, b] = [one.label!, two.label!];
      expect(a.y + a.height <= b.y || b.y + b.height <= a.y || a.x + a.width <= b.x || b.x + b.width <= a.x).toBe(true);
    }
  });

  it('that are all automatic stay apart too', () => {
    const { all } = routes('flowchart LR\n a --> b\n a --> b\n a --> b\n b --> a\n b --> a\n c', { ...PLACES, c: [300, 0] });
    all.forEach((one, i) => all.slice(i + 1).forEach((two) => expect(sharedLength(one.line, two.line, 20)).toBeLessThan(24)));
  });

  it("don't run along the border of a group when they move apart", () => {
    // One lane further out is exactly on the border of the group around both cards.
    const { input, all } = routes('flowchart LR\n subgraph g\n a --> b\n b --> a\n end', PLACES, {
      'a->b#0': { sourceHandle: 'top', targetHandle: 'top', lane: 1 },
      'b->a#0': { sourceHandle: 'top', targetHandle: 'top' },
    });
    for (const { line } of all) expect(borderLength(line, input.groups[0].rect)).toBe(0);
  });

  it('reach the outline of slanted shapes', () => {
    const [left] = routes('flowchart LR\n a[/x/] --> b', PLACES).all;
    expect(left.source.at.x).toBeCloseTo(151, 0);
  });

  it('say which settings have no effect', () => {
    const saved = { sourceOffset: 90, lane: 20 };
    const { all } = routes('flowchart LR\n a --> b', PLACES, { 'a->b#0': { ...saved, targetOffset: 28 } });
    expect(ignoredSettings(all[0], saved)).toEqual([
      "its start can't shift by 90, because the side is too short, so it shifts by 28",
      'it has no middle stretch that can move',
    ]);
    expect(ignoredSettings(all[0], { sourceOffset: 28 })).toEqual([]);
  });
});

describe('labels', () => {
  const text = 'flowchart LR\n a -- "a label" --> b\n subgraph g\n c\n end';

  it('move along the arrow to where they can be read', () => {
    // The border of the group is in the middle of the arrow.
    const [arrow] = routes(text, { ...PLACES, c: [404, 90] }).all;
    expect(arrow.labelShift.x).not.toBe(0);
    expect(arrow.labelShift.y).toBe(0);
  });

  it('stay where they were put', () => {
    const [arrow] = routes(text, { ...PLACES, c: [404, 90] }, { 'a->b#0': { labelOffset: { x: 3, y: -4 } } }).all;
    expect(arrow.labelShift).toEqual({ x: 3, y: -4 });
  });
});

it('is quick enough to follow a drag', () => {
  const ids = Array.from({ length: 100 }, (_, i) => `n${i}`);
  const text = `flowchart LR\n${ids.map((id, i) => ` ${id} -- "to ${i}" --> n${(i * 37 + 11) % 100}`).join('\n')}`;
  const places = Object.fromEntries(ids.map((id, i) => [id, [(i % 10) * 260, Math.floor(i / 10) * 160]]));
  const { input } = routes(text, places as never);
  const start = performance.now();
  routeArrows(input);
  // Far more than it takes, since other tests run at the same time.
  expect(performance.now() - start).toBeLessThan(1000);
});
