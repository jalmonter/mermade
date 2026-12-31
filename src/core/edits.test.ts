import { describe, expect, it } from 'vitest';
import { applyEdit, applySize, readEdit } from './edits';
import { WorkspaceStore } from './store';
import { openLayout } from './testing';

const SIZE = { width: 160, height: 80 };
function open() {
  const layout = openLayout(
    '{ "version": 4, "nodes": { "a": { "position": { "x": 0, "y": 0 } }, "b": { "position": { "x": 400, "y": 300 } } }, "edges": {} }',
  );
  const store = new WorkspaceStore({ mermaid: 'flowchart LR\n a --> b\n subgraph g\n b\n end', layout });
  store.setSizes([
    ['a', SIZE],
    ['b', { width: 200, height: 40 }],
  ]);
  return store;
}
const edit = (store: WorkspaceStore, value: unknown) => {
  const one = readEdit(value);
  applySize(store, one);
  applyEdit(store, one);
};
const place = (value: object) => {
  const store = open();
  edit(store, { card: 'a', ...value });
  return store.getState().layout.nodes.get('a')!.position;
};

describe('edits', () => {
  it('move cards, on their own or next to others', () => {
    expect(place({ x: 5 })).toEqual({ x: 5, y: 0 });
    expect(place({ side: 'right', of: 'b', gap: 170 })).toEqual({ x: 770, y: 280 });
    expect(place({ side: 'top', of: 'b', gap: 10 })).toEqual({ x: 420, y: 210 });
    // The group is 24 larger on each side, and has a title.
    expect(place({ side: 'left', of: 'g', gap: 10 })).toEqual({ x: 206, y: 266 });
  });

  it('change arrows, and make them automatic again', () => {
    const store = open();
    const saved = () => store.getState().layout.edges.get('a->b#0');
    edit(store, { arrow: 'a->b#0', from: 'right-26', to: 'top', lane: 40, label: { x: 0, y: -18 } });
    const all = { sourceHandle: 'right', sourceOffset: -26, targetHandle: 'top', lane: 40, labelOffset: { x: 0, y: -18 } };
    expect(saved()).toEqual(all);
    edit(store, { arrow: 'a->b#0', from: null, to: null, lane: null, label: null });
    expect(saved()).toEqual({});
  });

  it('change sizes, and make them automatic again', () => {
    const store = open();
    edit(store, { card: 'a', width: 300 });
    expect(store.getState().layout.nodes.get('a')).toEqual({ position: { x: 0, y: 0 }, size: { width: 300 } });
    edit(store, { card: 'a', width: null });
    expect(store.getState().layout.nodes.get('a')!.size).toEqual({});
  });

  it.each([
    [{ x: 1 }, /either a "card" or an "arrow"/],
    [{ card: 'a', left: 1 }, /can't have "left"/],
    [{ card: 'a', x: '1' }, /"x" must be a number/],
    [{ card: 'a', width: 3 }, /at least 24/],
    [{ card: 'a', side: 'right' }, /go together/],
    [{ card: 'a', side: 'right', of: 'b', x: 1 }, /either "x" and "y"/],
    [{ card: 'z', x: 1 }, /no card "z". There are a, b/],
    [{ card: 'a', side: 'right', of: 'z' }, /no card or group "z"/],
    [{ card: 'a', side: 'right', of: 'a' }, /next to itself/],
    [{ arrow: 'a->b', lane: 1 }, /no arrow "a->b". There are a->b#0/],
    [{ arrow: 'a->b#0', from: 'up' }, /"up" isn't a side/],
    [{ arrow: 'a->b#0', label: { x: 1 } }, /needs an "x" and a "y"/],
  ])('explain a mistake: %j', (value, message) => {
    expect(() => edit(open(), value)).toThrow(message);
  });
});
