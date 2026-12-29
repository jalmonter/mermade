import { describe, expect, it } from 'vitest';
import { importFile } from './files';
import { codeToStyles, LayoutCodeError, stylesToCode } from './layoutCode';
import { sampleWorkspace } from './sample';
import { WorkspaceStore } from './store';
import { baseOf, resolveLook, styleNameProblem } from './styles';
import { serializeWorkspace } from './workspace';

const open = () => new WorkspaceStore(sampleWorkspace());
const styles = (store: WorkspaceStore) => store.getState().layout.styles;
const source = (store: WorkspaceStore) => store.getState().source;

describe('card styles', () => {
  it('changes a built-in style, and stores only the difference', () => {
    const store = open();
    store.patchStyle('orangeCard', { border: '#00ff00' }, 'border');
    store.patchStyle('orangeCard', { radius: 12 }, 'radius');
    expect(styles(store)).toEqual(new Map([['orangeCard', { border: '#00ff00' }]]));
    expect(resolveLook('orangeCard', store.getState().layout)).toMatchObject({ border: '#00ff00', fill: '#fff8f0' });
    store.patchStyle('orangeCard', { border: '#ed7a2f' }, 'border-again');
    expect(styles(store)!.size).toBe(0);
  });

  it('creates a style from a card, as one undo step', () => {
    const store = open();
    const before = source(store);
    store.patchStyle('cacheCard', { fill: '#112233' }, 'fill');
    expect(store.createStyle('payment', 'gpu-card')).toBeUndefined();
    expect(source(store)).toBe(
      before.replace(
        'payment["Payment service<br/>[Payment cache]"]:::cacheCard',
        'payment["Payment service<br/>[Payment cache]"]:::gpu-card',
      ),
    );
    expect(baseOf('gpu-card', styles(store))).toBe('cacheCard');
    // The copy is independent of the style it came from.
    store.patchStyle('cacheCard', { fill: '#445566' }, 'fill2');
    expect(resolveLook('gpu-card', store.getState().layout).fill).toBe('#112233');
    store.undo();
    store.undo();
    expect(source(store)).toBe(before);
    expect(styles(store)!.has('gpu-card')).toBe(false);
  });

  it('switches between custom and built-in styles, and survives deletion', () => {
    const store = open();
    store.createStyle('payment', 'mine');
    expect(store.setNodeStyle('invoice', 'mine')).toBeUndefined();
    expect(source(store)).toContain('invoice["Invoice maker<br/>[Invoice cache]"]:::mine');
    expect(store.setNodeStyle('payment', 'neutral')).toBeUndefined();
    store.removeStyle('mine');
    expect(baseOf('mine', styles(store))).toBe('neutral');
    expect(store.setNodeStyle('invoice', 'cacheCard')).toBeUndefined();
    expect(source(store)).toContain('invoice["Invoice maker<br/>[Invoice cache]"]:::cacheCard');
  });

  it.each(['end', 'Class', '1st', 'a b', 'a-', '', 'x:y', 'neutral'])('refuses the name %j', (name) => {
    const store = open();
    expect(store.createStyle('payment', name)).toEqual(expect.any(String));
    expect(source(store)).toBe(sampleWorkspace().mermaid);
  });

  it.each(['myCard', 'my-card', 'card_2', 'constructor', 'LR', 'x'])('accepts the name %j', (name) => {
    expect(styleNameProblem(name)).toBeUndefined();
    const store = open();
    expect(store.createStyle('payment', name)).toBeUndefined();
    expect(store.getState().errors).toEqual([]);
  });

  it('is part of an exported workspace', () => {
    const store = open();
    store.createStyle('payment', 'mine');
    store.patchColors('dark', { canvas: '#ffffff' }, 'canvas');
    const { layout } = store.getState();
    const imported = importFile('a.json', serializeWorkspace({ mermaid: source(store), layout }), sampleWorkspace());
    expect(imported.layout).toEqual({ ...layout, diagramId: imported.layout.diagramId });
  });
});

describe('styles as code', () => {
  it('lists every built-in style, and saves nothing until something changes', () => {
    const { layout } = open().getState();
    const code = stylesToCode(layout);
    expect(Object.keys(JSON.parse(code).styles)).toEqual(['neutral', 'orangeCard', 'cacheCard', 'kvBadge', 'slotContainer']);
    expect(codeToStyles(code, layout)).toMatchObject({ colors: {}, styles: new Map() });
  });

  it('round-trips changes and custom styles', () => {
    const store = open();
    store.createStyle('payment', 'mine');
    store.patchStyle('kvBadge', { radius: 4 }, 'radius');
    store.patchColors('light', { arrow: '#ff0000' }, 'arrow');
    const { layout } = store.getState();
    expect(codeToStyles(stylesToCode(layout), layout)).toEqual(layout);
  });

  it.each([
    ['"#ed7a2f"', '"url(x)"', /hex color/],
    ['"#ed7a2f"', '"orange"', /hex color/],
    ['"fill"', '"fil"', /can't have "fil"/],
    ['"arrow"', '"arow"', /can't have "arow"/],
    ['"dark"', '"night"', /can't have "night"/],
    ['"kvBadge"', '"other"', /needs a base/],
    ['"radius": 12', '"radius": 900', /between 0 and 60/],
    ['"solid"', '"wavy"', /borderStyle must be/],
    ['"colors"', '"colours"', /can't have "colours"/],
  ])('reports %s changed to %s', (before, after, message) => {
    const { layout } = open().getState();
    const run = () => codeToStyles(stylesToCode(layout).replace(before, after), layout);
    expect(run).toThrow(message);
    expect(run).toThrow(LayoutCodeError);
  });
});
