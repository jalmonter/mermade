import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { overlaps } from './geometry';
import { SAMPLE, sampleWorkspace } from './sample';
import { loadWorkspace, saveWorkspace } from './storage';
import { PARSE_DELAY, WorkspaceStore } from './store';
import { deserializeWorkspace, newLayout, serializeWorkspace, type Rect } from './workspace';

const SIZE = { width: 160, height: 64 };

/** Stands in for the canvas, which reports the size of every node it renders. */
function measure(store: WorkspaceStore) {
  store.setSizes(store.getState().graph!.nodes.map((n) => [n.id, SIZE]));
}
function open(mermaid: string) {
  const store = new WorkspaceStore({ mermaid, layout: newLayout() });
  if (store.getState().graph) measure(store);
  return store;
}
function edit(store: WorkspaceStore, source: string) {
  store.setSource(source);
  vi.advanceTimersByTime(PARSE_DELAY);
  measure(store);
}
function positions(store: WorkspaceStore) {
  return Object.fromEntries([...store.getState().layout.nodes].map(([id, n]) => [id, n.position]));
}
function expectNoOverlap(store: WorkspaceStore) {
  const { graph, layout } = store.getState();
  const rects = graph!.nodes.map((n): Rect => ({ ...layout.nodes.get(n.id)!.position!, ...SIZE }));
  rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => expect(overlaps(a, b)).toBe(false)));
}
function memoryStorage() {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('milestone 1 acceptance criteria', () => {
  it('lays out the example without overlaps', () => {
    const store = open(SAMPLE);
    expect(store.getState().layout.nodes.size).toBe(8);
    expectNoOverlap(store);
  });

  it('moves nothing when a label is renamed', () => {
    const store = open(SAMPLE);
    store.moveNodes([['packing', { x: 1000, y: 512 }]], 'drag:1');
    const before = positions(store);
    edit(store, SAMPLE.replace('Packing<br/>', 'Gift packing<br/>'));
    expect(store.getState().graph!.nodes[2].title).toBe('Gift packing');
    expect(positions(store)).toEqual(before);
  });

  it('adds nodes without moving or overlapping existing ones', () => {
    const store = open(SAMPLE);
    const before = positions(store);
    edit(store, `${SAMPLE}\n new_order --> n1 --> n2\n n3 --> delivery\n new_order --> n4\n lonely`);
    expect(positions(store)).toMatchObject(before);
    expect(store.getState().layout.nodes.size).toBe(13);
    expectNoOverlap(store);
  });

  it('leaves the canvas unchanged on a syntax error', () => {
    const store = open(SAMPLE);
    const { graph, layout } = store.getState();
    store.setSource(`${SAMPLE}\n new_order -->`);
    vi.advanceTimersByTime(PARSE_DELAY);
    expect(store.getState().errors).not.toEqual([]);
    expect(store.getState().graph).toBe(graph);
    expect(store.getState().layout).toBe(layout);
  });

  it('restores the position of a deleted node when its ID returns', () => {
    const store = open('flowchart LR\n a --> b');
    store.moveNodes([['b', { x: 640, y: 320 }]], 'drag:1');
    edit(store, 'flowchart LR\n a');
    expect(store.getState().layout.nodes.has('b')).toBe(false);
    edit(store, 'flowchart LR\n a --> b');
    expect(positions(store).b).toEqual({ x: 640, y: 320 });
  });

  it('restores source and positions after a reload', () => {
    const storage = memoryStorage();
    const store = open(SAMPLE);
    store.moveNodes([['delivery', { x: -320, y: 48 }]], 'drag:1');
    const { source, layout } = store.getState();
    saveWorkspace(storage, { mermaid: source, layout });
    const reopened = new WorkspaceStore(loadWorkspace(storage, sampleWorkspace).workspace);
    measure(reopened);
    expect(reopened.getState().source).toBe(source);
    expect(positions(reopened)).toEqual(positions(store));
  });
});

describe('sync details', () => {
  it('does not reuse a remembered position that is now taken', () => {
    const store = open('flowchart LR\n a');
    // Typing "bar" one letter at a time creates and deletes short-lived nodes.
    for (const id of ['b', 'ba', 'bar']) edit(store, `flowchart LR\n a --> ${id}`);
    edit(store, 'flowchart LR\n a --> bar\n a --> b');
    expectNoOverlap(store);
  });

  it('keeps saved positions when a diagram opens with a syntax error', () => {
    const layout = newLayout();
    layout.nodes.set('a', { position: { x: 80, y: 80 } });
    const store = new WorkspaceStore({ mermaid: 'flowchart LR\n a -->', layout });
    expect(store.getState().graph).toBeUndefined();
    edit(store, 'flowchart LR\n a');
    expect(positions(store)).toEqual({ a: { x: 80, y: 80 } });
  });

  it('waits for the typing pause before parsing', () => {
    const store = open('flowchart LR\n a');
    store.setSource('flowchart LR\n a --> b');
    vi.advanceTimersByTime(PARSE_DELAY - 1);
    expect(store.getState().graph!.nodes).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(store.getState().graph!.nodes).toHaveLength(2);
  });

  it('restores props and edge overrides along with a returning node', () => {
    const layout = newLayout();
    layout.nodes.set('b', { position: { x: 0, y: 0 }, props: { badge: 'x' } });
    layout.edges.set('a->b#0', { sourceHandle: 'top' });
    const store = new WorkspaceStore({ mermaid: 'flowchart LR\n a --> b', layout });
    measure(store);
    edit(store, 'flowchart LR\n a');
    edit(store, 'flowchart LR\n a --> b');
    expect(store.getState().layout.nodes.get('b')).toEqual({ position: { x: 0, y: 0 }, props: { badge: 'x' } });
    expect(store.getState().layout.edges.get('a->b#0')).toEqual({ sourceHandle: 'top' });
  });

  it.each(['LR', 'RL', 'TB', 'BT'])('places generated diagrams without overlaps (%s)', (direction) => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 40; round++) {
      const lines = [`flowchart ${direction}`];
      for (let s = 0; s < 3; s++) {
        lines.push(`subgraph s${s}`, `n${s * 3}`, `n${s * 3 + 1}`);
        if (random(2)) lines.push(`subgraph t${s}`, `m${s}`, 'end');
        lines.push('end');
      }
      const ids = ['s0', 's1', 's2', ...Array.from({ length: 12 }, (_, i) => `n${i}`)];
      for (let e = 0; e < 14; e++) lines.push(`${ids[random(15)]} --> ${ids[random(15)]}`);
      const store = open(lines.slice(0, -5).join('\n'));
      expect(store.getState().errors).toEqual([]);
      expectNoOverlap(store);
      edit(store, lines.join('\n'));
      expectNoOverlap(store);
    }
  });

  it('accepts IDs that match built-in object properties', () => {
    const store = open('flowchart LR\n constructor --> toString');
    const { source, layout } = store.getState();
    expect(deserializeWorkspace(serializeWorkspace({ mermaid: source, layout })).layout.nodes).toEqual(layout.nodes);
  });
});

describe('storage', () => {
  it('starts a new diagram but keeps unreadable data', () => {
    const storage = memoryStorage();
    storage.setItem('mermade:current', 'x');
    storage.setItem('mermade:diagram:x', '{"version":99}');
    const { workspace, problem } = loadWorkspace(storage, sampleWorkspace);
    expect(problem).toContain('newer version');
    saveWorkspace(storage, workspace);
    expect(storage.data.get('mermade:diagram:x')).toBe('{"version":99}');
  });
});

describe('building on the canvas', () => {
  const SIZE_B = { width: 160, height: 64 };
  const sized = (mermaid: string) => {
    const store = new WorkspaceStore({ mermaid, layout: newLayout() });
    measureAll(store);
    return store;
  };
  const measureAll = (s: WorkspaceStore) => s.setSizes(s.getState().graph!.nodes.map((n) => [n.id, SIZE_B]));
  const at = (s: WorkspaceStore, id: string) => s.getState().layout.nodes.get(id)?.position;

  it('puts a card where it was dropped, and one undo removes it', () => {
    const store = sized('flowchart LR\n');
    const { fitRequest } = store.getState();
    expect(store.addCard({ prefix: 'card', label: 'Card' }, { x: 400, y: 160 })).toEqual({ id: 'card1' });
    expect(at(store, 'card1')).toBeUndefined();
    measureAll(store);
    expect(at(store, 'card1')).toEqual({ x: 320, y: 128 });
    // The view must not jump.
    expect(store.getState().fitRequest).toBe(fitRequest);
    store.addCard({ prefix: 'card', label: 'Card' }, { x: 400, y: 160 }, { isFree: true });
    measureAll(store);
    expect(at(store, 'card2')).not.toEqual(at(store, 'card1'));
    store.undo();
    store.undo();
    expect(store.getState()).toMatchObject({ source: 'flowchart LR\n', canUndo: false });
  });

  it("doesn't give a new card what a deleted one had", () => {
    const store = sized('flowchart LR\n');
    store.addCard({ prefix: 'card', label: 'Card' }, { x: 0, y: 0 });
    measureAll(store);
    store.patchNode('card1', { props: { icon: 'bell' } }, 'icon');
    expect(store.removeItems(new Set(['card1']), new Set())).toBeUndefined();
    store.addCard({ prefix: 'card', label: 'Card' }, { x: 0, y: 0 });
    measureAll(store);
    expect(store.getState().layout.nodes.get('card1')?.props).toBeUndefined();
  });

  it('keeps the routes of parallel arrows when one goes', () => {
    const store = sized('flowchart LR\n a --> b\n a --> b\n a --> b');
    store.patchEdge('a->b#0', { sourceHandle: 'top' }, 'handles');
    store.patchEdge('a->b#2', { sourceHandle: 'bottom' }, 'handles');
    expect(store.removeItems(new Set(), new Set(['a->b#0']))).toBeUndefined();
    expect([...store.getState().layout.edges]).toEqual([['a->b#1', { sourceHandle: 'bottom' }]]);
    expect(store.connect('a', 'b', { targetHandle: 'top' })).toBeUndefined();
    expect(store.getState().layout.edges.get('a->b#2')).toEqual({ targetHandle: 'top' });
  });

  it('groups cards, and keeps arrow routes', () => {
    const store = sized('flowchart LR\n subgraph s\n  a --> b\n  c\n end\n a --> b');
    store.patchEdge('a->b#0', { sourceHandle: 'top' }, 'handles');
    const position = at(store, 'a');
    // The first arrow has to leave the group along with `a`, and stays the first.
    expect(store.moveToGroup(new Set(['a']), undefined)).toBeUndefined();
    expect(store.getState().layout.edges.get('a->b#0')).toEqual({ sourceHandle: 'top' });
    expect(at(store, 'a')).toEqual(position);
    expect(store.groupCards(new Set(['a', 'b']))).toEqual({ id: 'group1' });
    expect(store.renameGroup('group1', 'Two')).toEqual({ id: 'group1' });
    expect(store.getState().graph?.subgraphs.find((s) => s.id === 'group1')?.title).toBe('Two');
    expect(store.ungroup('group1')).toBeUndefined();
    expect(store.getState().graph?.subgraphs.map((s) => s.id)).toEqual(['s']);
  });

  it('makes a drag into a group one undo step', () => {
    const store = sized('flowchart LR\n subgraph s\n  a\n end\n b');
    const before = at(store, 'b');
    store.moveNodes([['b', { x: 960, y: 960 }]], 'drag:1');
    expect(store.moveToGroup(new Set(['b']), 's', 'drag:1')).toBeUndefined();
    store.undo();
    expect(at(store, 'b')).toEqual(before);
    expect(store.getState().source).toBe('flowchart LR\n subgraph s\n  a\n end\n b');
    expect(store.getState().canUndo).toBe(false);
  });

  it('adds a card to the group it was dropped on', () => {
    const store = sized('flowchart LR\n subgraph s\n  a\n end\n');
    store.addCard({ prefix: 'card', label: 'Card' }, { x: 0, y: 0 }, { from: 'a', to: 's' });
    expect(store.getState().graph).toMatchObject({ edges: [{ source: 'a', target: 'card1' }] });
    expect(store.getState().graph?.nodes.find((n) => n.id === 'card1')?.subgraphId).toBe('s');
  });
});

describe('copies', () => {
  const place = (store: WorkspaceStore, at: Record<string, [number, number]>) =>
    store.moveNodes(
      Object.entries(at).map(([id, [x, y]]) => [id, { x, y }]),
      'drag:1',
    );
  const ids = (result: { ids: string[] } | { problem: string }) => ('ids' in result ? result.ids : result.problem);

  it('go beside the originals with everything they had, as one step', () => {
    const store = open('flowchart LR\n  subgraph g\n    a[A] --> b[B]\n  end\n  c');
    place(store, { a: [0, 0], b: [320, 0] });
    store.patchNode('a', { props: { icon: 'star' }, size: { width: 200 } }, 'x');
    store.patchEdge('a->b#0', { sourceHandle: 'top' }, 'x');
    const before = store.getState().source;
    const clip = store.copy(new Set(['a', 'b']))!;
    expect(ids(store.paste(clip))).toEqual(['a2', 'b2']);
    measure(store);
    const { layout, graph } = store.getState();
    expect(layout.nodes.get('a2')).toEqual({ position: { x: 32, y: 32 }, size: { width: 200 }, props: { icon: 'star' } });
    expect(layout.edges.get('a2->b2#0')).toEqual({ sourceHandle: 'top' });
    expect(graph!.subgraphs[0].nodeIds.toSorted()).toEqual(['a', 'a2', 'b', 'b2']);
    expect(ids(store.paste(clip))).toEqual(['a3', 'b3']);
    expect(store.getState().layout.nodes.get('a3')!.position).toEqual({ x: 64, y: 64 });
    store.undo();
    store.undo();
    expect(store.getState().source).toBe(before);
  });

  it('go in view if the originals are out of sight', () => {
    const store = open('flowchart LR\n  a[A]');
    place(store, { a: [0, 0] });
    store.paste(store.copy(new Set(['a']))!, { x: 4000, y: 4000, width: 800, height: 600 });
    const { x, y } = store.getState().layout.nodes.get('a2')!.position!;
    expect([Math.abs(x + 80 - 4400) <= 16, Math.abs(y + 40 - 4300) <= 16]).toEqual([true, true]);
  });

  it('keep custom styles in another diagram', () => {
    const from = open('flowchart LR\n  a[A]:::plainCard');
    from.createStyle('a', 'mine');
    const to = open('flowchart LR\n  x');
    to.paste(from.copy(new Set(['a']))!);
    expect(to.getState().layout.styles?.has('mine')).toBe(true);
    expect(to.getState().source).toContain('a[A]:::mine');
  });

  it('are placed automatically without positions, and shown', () => {
    const store = open('flowchart LR\n  x');
    const { fitRequest } = store.getState();
    store.paste({ text: 'flowchart LR\n  a --> b' });
    measure(store);
    expectNoOverlap(store);
    expect(store.getState().fitRequest).toBe(fitRequest + 1);
    expect(store.paste({ text: 'hello' })).toHaveProperty('problem');
  });
});

it('keeps the look of an arrow that is moved', () => {
  const store = open('flowchart LR\n  a --> b\n  c');
  store.patchEdge('a->b#0', { sourceHandle: 'top', sourceOffset: 8, targetHandle: 'left', targetOffset: 4 }, 'x');
  expect(store.reconnect('a->b#0', 'target', 'c', 'bottom')).toEqual({ id: 'a->c#0' });
  expect(store.getState().layout.edges.get('a->c#0')).toEqual({
    sourceHandle: 'top',
    sourceOffset: 8,
    targetHandle: 'bottom',
  });
  store.undo();
  expect(store.getState().layout.edges.get('a->b#0')).toMatchObject({ targetHandle: 'left' });
});
