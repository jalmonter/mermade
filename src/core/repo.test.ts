import { describe, expect, it } from 'vitest';
import { colorSharing, readBlock, readSharedStyles, writeBlock, stylesFile, styleSharing } from './repo';
import { VERSION } from './migrations';
import { sampleWorkspace } from './sample';
import { WorkspaceStore } from './store';
import { openLayout, saveLayout } from './testing';

describe('shared styles', () => {
  const file = (extra: object = {}) => JSON.stringify({ version: 1, nodes: {}, edges: {}, ...extra });

  it('applies shared styles under the diagram’s own', () => {
    const shared = {
      version: 1,
      colors: { canvas: '#ffffff', arrow: '#111111' },
      styles: { teal: { base: 'pillCard', fill: '#008080', radius: 4 }, plainCard: { radius: 2 } },
    };
    const own = file({ colors: { arrow: '#222222' }, styles: { teal: { base: 'pillCard', radius: 9 } } });
    const layout = openLayout(own, JSON.stringify(shared));
    expect(layout.colors).toEqual({
      light: { canvas: '#ffffff', arrow: '#222222' },
      dark: { canvas: '#ffffff', arrow: '#222222' },
    });
    expect(Object.fromEntries(layout.styles!)).toEqual({
      teal: { base: 'pillCard', fill: '#008080', radius: 9 },
      plainCard: { radius: 2 },
    });
  });

  it.each([
    ['{', /^\.mermade\/styles\.json: /],
    ['[]', /must contain an object/],
    ['{}', /version/],
    ['{"version":99}', /newer version/],
    ['{"version":1,"colors":{"canvas":"url(x)"}}', /^\.mermade\/styles\.json: .*hex color/],
  ])('names the invalid file %s', (styles, message) => {
    expect(() => readSharedStyles(styles)).toThrow(message);
  });
});

describe('ownLayout', () => {
  const STYLES = JSON.stringify({
    version: 1,
    colors: { dark: { canvas: '#ffffff' } },
    styles: { teal: { base: 'pillCard', fill: '#008080' }, plainCard: { radius: 2 } },
  });
  const shared = readSharedStyles(STYLES);
  const reopen = (text: string) => openLayout(text, STYLES);

  it('leaves out everything that matches the shared styles', () => {
    const layout = openLayout(undefined, STYLES);
    expect(JSON.parse(saveLayout(layout, shared))).toEqual({ version: VERSION, nodes: {}, edges: {} });
  });

  it('keeps differences, including going back to a default', () => {
    const layout = openLayout(undefined, STYLES);
    layout.colors = { dark: { arrow: '#ff0000' } };
    layout.styles = new Map([
      ['teal', { base: 'pillCard', fill: '#008080', radius: 3 }],
      ['own', { base: 'accentCard', fill: '#123456' }],
    ]);
    const text = saveLayout(layout, shared);
    expect(JSON.parse(text)).toMatchObject({
      colors: { dark: { canvas: 'page', arrow: '#ff0000' } },
      styles: { teal: { base: 'pillCard', radius: 3 }, own: { base: 'accentCard', fill: '#123456' }, plainCard: { radius: 12 } },
    });
    expect(saveLayout(reopen(text), shared)).toBe(text);
  });

  it('reproduces the sample diagram', () => {
    const { mermaid, layout } = sampleWorkspace();
    const read = readBlock(writeBlock({ mermaid, layout }));
    expect(read).toEqual({ mermaid: mermaid.trimEnd(), layout: { ...layout, diagramId: read.layout.diagramId } });
  });
});

describe('sharing', () => {
  const open = (styles?: string, layout?: string) =>
    new WorkspaceStore(
      { mermaid: 'flowchart LR\n a:::mainCard --> b', layout: openLayout(layout, styles) },
      readSharedStyles(styles),
    );
  const sharing = (store: WorkspaceStore, name: string) => styleSharing(name, store.getState().layout, store.getState().shared!);
  /** What another diagram, without a layout of its own, sees after a save. */
  const elsewhere = (store: WorkspaceStore) => openLayout(undefined, stylesFile(store.getState().shared!));
  const ownFile = (store: WorkspaceStore) => JSON.parse(saveLayout(store.getState().layout, store.getState().shared!));

  it('shares a changed style, follows later changes, and undoes', () => {
    const store = open();
    store.patchStyle('mainCard', { radius: 3 }, 'radius');
    expect(sharing(store, 'mainCard')).toBe('none');
    store.shareStyle('mainCard');
    expect(sharing(store, 'mainCard')).toBe('same');
    expect(elsewhere(store).styles?.get('mainCard')).toEqual({ radius: 3 });
    expect(ownFile(store).styles).toBeUndefined();

    store.patchStyle('mainCard', { radius: 5 }, 'again');
    expect(sharing(store, 'mainCard')).toBe('different');
    expect(elsewhere(store).styles?.get('mainCard')).toEqual({ radius: 3 });
    expect(ownFile(store).styles).toEqual({ mainCard: { radius: 5 } });
    store.matchSharedStyle('mainCard');
    expect(sharing(store, 'mainCard')).toBe('same');
    for (let i = 0; i < 3; i++) store.undo();
    expect(sharing(store, 'mainCard')).toBe('none');
  });

  it('keeps the look here when it is no longer shared', () => {
    const store = open(stylesFile({ styles: new Map([['teal', { base: 'pillCard', fill: '#008080' }]]) }));
    store.unshareStyle('teal');
    expect(elsewhere(store).styles?.has('teal')).toBeFalsy();
    expect(ownFile(store).styles.teal).toMatchObject({ base: 'pillCard', fill: '#008080' });
  });

  it('deletes a shared custom style for good', () => {
    const store = open(stylesFile({ styles: new Map([['teal', { base: 'pillCard' }]]) }));
    store.removeStyle('teal');
    const { layout, shared } = store.getState();
    expect(openLayout(saveLayout(layout, shared!), stylesFile(shared!)).styles?.has('teal')).toBeFalsy();
  });

  it('shares colors', () => {
    const store = open();
    store.patchColors('light', { canvas: '#fafafa' }, 'canvas');
    store.shareColors();
    expect(elsewhere(store).colors).toEqual({ light: { canvas: '#fafafa' } });
    expect(ownFile(store).colors).toBeUndefined();
    store.patchColors('light', { canvas: undefined }, 'back');
    expect(colorSharing(store.getState().layout, store.getState().shared!)).toBe('different');
    // Has to be written, or the shared color would apply.
    expect(ownFile(store).colors).toEqual({ light: { canvas: 'page' } });
    const { layout, shared } = store.getState();
    expect(openLayout(saveLayout(layout, shared!), stylesFile(shared!)).colors).toEqual({ light: { canvas: 'page' } });
    store.matchSharedColors();
    store.unshareColors();
    expect(elsewhere(store).colors).toBeUndefined();
    expect(ownFile(store).colors).toEqual({ light: { canvas: '#fafafa' } });
  });
});
