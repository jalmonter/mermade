import { describe, expect, it } from 'vitest';
import { codeToLayout, layoutToCode, LayoutCodeError } from './layoutCode';
import { sampleWorkspace } from './sample';
import { WorkspaceStore } from './store';

const setup = () => {
  const store = new WorkspaceStore(sampleWorkspace());
  const { layout, graph } = store.getState();
  return { store, layout, graph, code: layoutToCode(layout) };
};
function errorOf(run: () => unknown): LayoutCodeError {
  try {
    run();
  } catch (error) {
    if (error instanceof LayoutCodeError) return error;
  }
  throw new Error('expected a LayoutCodeError');
}

describe('layout code', () => {
  it('round-trips, and keeps short values on one line', () => {
    const { layout, graph, code } = setup();
    expect(codeToLayout(code, layout, graph)).toEqual({ ...layout, viewport: undefined });
    expect(code).toContain('"position": { "x": 16, "y": 24 }');
    expect(code).not.toContain('diagramId');
  });

  it.each([
    ['"position": { "x": 16', '"postion": { "x": 16', /can't have "postion"/, '"postion"'],
    ['"sourceOffset"', '"shift"', /can't have "shift"/, '"shift"'],
    ['"new_order": {', '"new_orderr": {', /no node "new_orderr"/, '"new_orderr"'],
    ['"new_order->payment#0"', '"new_order->nope#0"', /no edge/, '"new_order->nope#0"'],
    ['"x": 16,', '"x": 16', /valid JSON/, undefined],
    ['"x": 16,', '"x": "16",', /must be a number/, undefined],
    ['"sourceHandle": "bottom"', '"sourceHandle": "botom"', /must be one of/, undefined],
  ])('reports %j changed to %j', (before, after, message, at) => {
    const { layout, graph, code } = setup();
    const broken = code.replace(before, after);
    const error = errorOf(() => codeToLayout(broken, layout, graph));
    expect(error.message).toMatch(message);
    expect(at === undefined || broken.startsWith(at, error.offset)).toBe(true);
  });

  it.each(['[]', 'null', '5', '{}', ''])('rejects %j', (code) => {
    const { layout, graph } = setup();
    expect(errorOf(() => codeToLayout(code, layout, graph))).toBeInstanceOf(LayoutCodeError);
  });

  it('applies as an undoable change', () => {
    const { store, layout, graph, code } = setup();
    store.applyLayout(codeToLayout(code.replace('"weight": 2.2', '"weight": 3'), layout, graph));
    expect(store.getState().layout.nodes.get('parcel')!.props!.slots).toContainEqual({ state: 'dashed', weight: 3 });
    store.undo();
    expect(store.getState().layout.nodes).toEqual(layout.nodes);
  });
});
