import { expect, it } from 'vitest';
import { inspect } from './inspect';
import { openLayout, stateOf } from './testing';

const messages = (...args: Parameters<typeof stateOf>) => inspect(stateOf(...args)).problems.map((p) => p.message);

const PAIR = { a: [0, 0], b: [600, 0] } as const;

it('describes where everything is', () => {
  const found = inspect(
    stateOf('flowchart LR\n subgraph g [Group]\n a["One"]\n end\n a -- "go" --> b', { a: [0, 0], b: [400, 0] }),
  );
  expect(found).toMatchObject({
    direction: 'LR',
    cards: [
      { id: 'a', title: 'One', group: 'g', x: 0, y: 0, width: 160, height: 80 },
      { id: 'b', title: 'b', x: 400 },
    ],
    groups: [{ id: 'g', title: 'Group', x: -24, y: -52, width: 208, height: 156 }],
    arrows: [{ id: 'a->b#0', from: { id: 'a', side: 'right', offset: 0 }, to: { id: 'b', side: 'left' }, label: { text: 'go' } }],
    problems: [],
  });
});

it('finds what is hard to read', () => {
  const places = { a: [0, 0], b: [600, 0], c: [300, 0] } as const;
  const straight = { 'a->b#0': { sourceHandle: 'right', targetHandle: 'left' } } as const;
  expect(messages('flowchart LR\n a --> b\n c', places, straight)).toEqual(['a->b#0 passes behind card "c"']);
  expect(messages('flowchart LR\n a\n b', { a: [0, 0], b: [100, 40] })).toEqual(['card "a" overlaps card "b"']);
  expect(messages('flowchart LR\n subgraph g\n a\n end\n b', { a: [0, 0], b: [0, 90] })).toEqual([
    'card "b" overlaps group "g", which it isn\'t in',
  ]);
  expect(messages('flowchart LR\n a -- "x" --> b', PAIR, { 'a->b#0': { labelOffset: { x: 300, y: 0 } } })).toEqual([
    'the label of a->b#0 is on card "b"',
  ]);
  expect(messages('flowchart LR\n a --> b', PAIR, { 'a->b#0': { sourceOffset: 99, targetOffset: 28 } })).toEqual([
    "a->b#0: its start can't shift by 99, because the side is too short, so it shifts by 28",
  ]);
});

it('finds arrows that look like the border of a group', () => {
  const places = { a: [0, 0], b: [600, 0], c: [300, 116] } as const;
  const edges = { 'a->b#0': { sourceHandle: 'bottom', targetHandle: 'bottom', lane: -16 } } as const;
  expect(messages('flowchart LR\n a --> b\n subgraph g\n c\n end', places, edges)).toEqual([]);
  const onBorder = { 'a->b#0': { ...edges['a->b#0'], lane: -39 } };
  expect(messages('flowchart LR\n a --> b\n subgraph g\n c\n end', { ...places, c: [300, 143] }, onBorder)).toEqual([
    'a->b#0 runs along the border of group "g" for 208 units',
  ]);
});

it('tells arrows on the same line from one that splits', () => {
  // Both leave a at the same place.
  expect(messages('flowchart LR\n a --> b\n a --> c', { a: [0, 0], b: [600, 200], c: [600, 400] })).toEqual([]);
  // These have nothing to do with each other.
  const text = 'flowchart LR\n a --> b\n c --> d';
  const places = { a: [0, 0], b: [600, 400], c: [0, 200], d: [600, 200] } as const;
  const edges = {
    'a->b#0': { sourceHandle: 'right', targetHandle: 'right' },
    'c->d#0': { sourceHandle: 'bottom', targetHandle: 'right' },
  } as const;
  expect(messages(text, places, edges)).toEqual([expect.stringMatching(/^a->b#0 overlaps c->d#0 for \d+ units$/)]);
});

it('reports what only the caller knows', () => {
  const state = stateOf('flowchart LR\n a', { a: [0, 0] });
  state.layout.nodes.get('a')!.size = { width: 160 };
  const saved = openLayout('{ "version": 4, "nodes": { "old": {} }, "edges": { "a->old#0": {} } }');
  expect(inspect(state, { titleLines: new Map([['a', 2]]), saved }).problems.map((p) => p.message)).toEqual([
    'card "a" wraps its title to 2 lines at width 160',
    'the layout has a card "old" that isn\'t in the diagram',
    'the layout has an arrow "a->old#0" that isn\'t in the diagram',
  ]);
});
