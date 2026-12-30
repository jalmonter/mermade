import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapCenter } from './geometry';
import { sampleWorkspace } from './sample';
import { PARSE_DELAY, WorkspaceStore } from './store';
import { deserializeWorkspace, newLayout, serializeWorkspace } from './workspace';

const SIZE = { width: 160, height: 64 };
const measure = (s: WorkspaceStore) => s.setSizes(s.getState().graph!.nodes.map((n) => [n.id, SIZE]));
function open(mermaid: string) {
  const store = new WorkspaceStore({ mermaid, layout: newLayout() });
  measure(store);
  return store;
}
const settle = (store: WorkspaceStore) => {
  vi.advanceTimersByTime(PARSE_DELAY);
  measure(store);
};
const content = (s: WorkspaceStore) => {
  const { source, layout } = s.getState();
  return { source, nodes: layout.nodes, edges: layout.edges };
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('undo and redo', () => {
  it('reverses text edits, drags and inspector changes in order', () => {
    const store = open('flowchart LR\n a["A"] --> b');
    const steps = [content(store)];
    const step = (change: () => void) => {
      change();
      vi.advanceTimersByTime(1000);
      measure(store);
      steps.push(content(store));
    };
    step(() => store.setSource('flowchart LR\n a["A"] --> b --> c'));
    step(() => {
      store.moveNodes([['a', { x: 400, y: 0 }]], 'drag:1');
      store.moveNodes([['a', { x: 480, y: 16 }]], 'drag:1');
    });
    step(() => store.setNodeStyle('a', 'cacheCard'));
    step(() => store.setCardText('a', { pill: 'Hot' }));
    step(() => store.patchEdge('a->b#0', { targetHandle: 'top' }, 'handles'));
    step(() => store.setCardText('a', { title: 'Renamed' }));

    for (const expected of steps.slice(0, -1).reverse()) {
      store.undo();
      measure(store);
      expect(content(store)).toEqual(expected);
    }
    expect(store.getState().canUndo).toBe(false);
    for (const expected of steps.slice(1)) {
      store.redo();
      measure(store);
      expect(content(store)).toEqual(expected);
    }
    expect(store.getState().canRedo).toBe(false);
  });

  it('groups continuous typing, and splits it at a pause', () => {
    const store = open('flowchart LR\n a');
    store.setSource('flowchart LR\n ab');
    vi.advanceTimersByTime(100);
    store.setSource('flowchart LR\n abc');
    vi.advanceTimersByTime(1000);
    store.setSource('flowchart LR\n abcd');
    settle(store);
    store.undo();
    expect(store.getState().source).toBe('flowchart LR\n abc');
    store.undo();
    expect(store.getState().source).toBe('flowchart LR\n a');
  });

  it('restores the matching diagram when undo lands on a syntax error', () => {
    const store = open('flowchart LR\n a');
    store.setSource('flowchart LR\n a -->');
    vi.advanceTimersByTime(1000);
    store.setSource('flowchart LR\n a --> b');
    settle(store);
    store.undo();
    const { graph, layout, errors } = store.getState();
    expect(errors).not.toEqual([]);
    expect(graph!.nodes.map((n) => n.id)).toEqual(['a']);
    expect([...layout.nodes.keys()]).toEqual(['a']);
  });

  it('keeps the viewport, and clears redo after a new change', () => {
    const store = open('flowchart LR\n a');
    store.moveNodes([['a', { x: 160, y: 0 }]], 'drag:1');
    store.setViewport({ x: 5, y: 6, zoom: 2 });
    store.undo();
    expect(store.getState().layout.viewport).toEqual({ x: 5, y: 6, zoom: 2 });
    store.moveNodes([['a', { x: 320, y: 0 }]], 'drag:2');
    expect(store.getState().canRedo).toBe(false);
  });

  it('refuses source edits while there is a syntax error', () => {
    const store = open('flowchart LR\n a');
    store.setSource('flowchart LR\n a -->');
    expect(store.setCardText('a', { title: 'x' })).toContain('syntax error');
    expect(store.getState().source).toBe('flowchart LR\n a -->');
  });

  it('can undo opening the example', () => {
    const store = open('flowchart LR\n mine');
    const before = content(store);
    store.replaceContent(sampleWorkspace());
    expect(store.getState().graph!.nodes).toHaveLength(8);
    store.undo();
    expect(content(store)).toEqual(before);
  });
});

describe('tidying the whole diagram', () => {
  it('re-runs auto-layout, keeps sizes and props, and can be undone', () => {
    const store = new WorkspaceStore(sampleWorkspace());
    store.setSizes(
      store.getState().graph!.nodes.map((n) => [n.id, sampleWorkspace().layout.nodes.get(n.id)!.size as typeof SIZE]),
    );
    const before = content(store);
    const arrangement = store.arrange({});
    if ('problem' in arrangement) throw new Error(arrangement.problem);
    // Nothing changes until it is kept.
    expect(content(store)).toEqual(before);
    store.keepArrangement(arrangement);
    const { layout } = store.getState();
    expect(layout.edges.size).toBe(0);
    for (const [id, n] of before.nodes) {
      const now = layout.nodes.get(id)!;
      expect([now.size, now.props]).toEqual([n.size, n.props]);
      expect(now.position).toBeDefined();
    }
    expect(layout.nodes.get('stock')!.position).not.toEqual(before.nodes.get('stock')!.position);
    store.undo();
    expect(content(store)).toEqual(before);
  });
});

it.each([1, 8, 32])('places new nodes on a %d px grid', (grid) => {
  const store = new WorkspaceStore({ mermaid: 'flowchart LR\n a --> b\n a --> c', layout: { ...newLayout(), grid } });
  measure(store);
  store.setSource('flowchart LR\n a --> b\n a --> c\n a --> d');
  settle(store);
  for (const { position } of store.getState().layout.nodes.values()) {
    expect(snapCenter(position!, SIZE, grid)).toEqual(position);
  }
});

it('forgets the old diagram when another one replaces it', () => {
  const store = open('flowchart LR\n a --> b');
  store.moveNodes([['b', { x: 960, y: 960 }]], 'drag:1');
  store.setSource('flowchart LR\n a');
  settle(store);
  store.replaceContent({ mermaid: 'flowchart LR\n a --> b', layout: newLayout() });
  measure(store);
  expect(store.getState().layout.nodes.get('b')!.position).not.toEqual({ x: 960, y: 960 });
});

describe('sample layout', () => {
  it('covers the whole diagram, with every center on the grid', () => {
    const { layout } = sampleWorkspace();
    const store = new WorkspaceStore(sampleWorkspace());
    const { graph } = store.getState();
    expect(new Set(layout.nodes.keys())).toEqual(new Set(graph!.nodes.map((n) => n.id)));
    // Overrides for edges that don't exist would have been dropped.
    expect(store.getState().layout.edges).toEqual(layout.edges);
    for (const n of layout.nodes.values()) {
      expect(snapCenter(n.position!, n.size as typeof SIZE)).toEqual(n.position);
    }
  });
  it('survives saving and loading', () => {
    const workspace = sampleWorkspace();
    expect(deserializeWorkspace(serializeWorkspace(workspace))).toEqual(workspace);
  });
});
