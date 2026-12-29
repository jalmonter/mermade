import { describe, expect, it } from 'vitest';
import {
  colorSharing,
  diagramName,
  layoutFile,
  readRepoLayout,
  readSharedStyles,
  stylesFile,
  styleSharing,
  withName,
} from './repo';
import { VERSION } from './migrations';
import { sampleWorkspace } from './sample';
import { WorkspaceStore } from './store';
import { serializeLayout } from './workspace';

describe('diagramName', () => {
  it.each([
    ['%% mermade: chat-flow\nflowchart LR\n a-->b', 'chat-flow'],
    ['flowchart LR\r\n  %%mermade:x1  \r\n a-->b', 'x1'],
    ['flowchart LR\n a-->b', undefined],
    ['%% mermade: ../../secret', undefined],
    ['%% mermade: a/b', undefined],
    ['%% mermade: Chat', undefined],
    ['%% mermade: two words', undefined],
    ['%% mermade:\nflowchart', undefined],
    ['flowchart LR\n a["%% mermade: no"]', undefined],
  ])('reads %j', (source, name) => expect(diagramName(source)).toBe(name));
});

describe('readRepoLayout', () => {
  const file = (extra: object = {}) => JSON.stringify({ version: 1, nodes: {}, edges: {}, ...extra });

  it("reads a layout exported from the app, without the author's viewport", () => {
    const { layout } = sampleWorkspace();
    const read = readRepoLayout('chat', serializeLayout({ ...layout, viewport: { x: 1, y: 2, zoom: 3 } }));
    expect(read).toEqual({ ...layout, diagramId: 'chat' });
  });

  it('applies shared styles under the diagram’s own', () => {
    const shared = {
      version: 1,
      colors: { canvas: '#ffffff', arrow: '#111111' },
      styles: { teal: { base: 'cacheCard', fill: '#008080', radius: 4 }, neutral: { radius: 2 } },
    };
    const own = file({ colors: { arrow: '#222222' }, styles: { teal: { base: 'cacheCard', radius: 9 } } });
    const layout = readRepoLayout('chat', own, JSON.stringify(shared));
    expect(layout.colors).toEqual({
      light: { canvas: '#ffffff', arrow: '#222222' },
      dark: { canvas: '#ffffff', arrow: '#222222' },
    });
    expect(Object.fromEntries(layout.styles!)).toEqual({
      teal: { base: 'cacheCard', fill: '#008080', radius: 9 },
      neutral: { radius: 2 },
    });
  });

  it.each([
    ['{', undefined, /^\.mermade\/layouts\/chat\.json: /],
    ['[]', undefined, /must contain an object/],
    [file({ version: 99 }), undefined, /newer version/],
    [file(), '{"version":1,"colors":{"canvas":"url(x)"}}', /^\.mermade\/styles\.json: .*hex color/],
    [file(), '{}', /^\.mermade\/styles\.json: .*version/],
  ])('names the invalid file (%#)', (layout, styles, message) => {
    expect(() => readRepoLayout('chat', layout, styles)).toThrow(message);
  });
});

it.each([
  ['flowchart LR', '%% mermade: x\nflowchart LR'],
  ['---\ntitle: T\n---\nflowchart LR', '---\ntitle: T\n---\n%% mermade: x\nflowchart LR'],
  ['%% mermade: old\nflowchart LR', '%% mermade: old\nflowchart LR'],
])('withName(%j)', (source, expected) => expect(withName(source, 'x')).toBe(expected));

describe('layoutFile', () => {
  const STYLES = JSON.stringify({
    version: 1,
    colors: { dark: { canvas: '#ffffff' } },
    styles: { teal: { base: 'cacheCard', fill: '#008080' }, neutral: { radius: 2 } },
  });
  const shared = readSharedStyles(STYLES);
  const reopen = (text: string) => readRepoLayout('x', text, STYLES);

  it('leaves out everything that matches the shared styles', () => {
    const layout = readRepoLayout('x', undefined, STYLES);
    expect(JSON.parse(layoutFile(layout, shared))).toEqual({ version: VERSION, nodes: {}, edges: {} });
  });

  it('keeps differences, including going back to a default', () => {
    const layout = readRepoLayout('x', undefined, STYLES);
    layout.colors = { dark: { arrow: '#ff0000' } };
    layout.styles = new Map([
      ['teal', { base: 'cacheCard', fill: '#008080', radius: 3 }],
      ['own', { base: 'kvBadge', fill: '#123456' }],
    ]);
    const text = layoutFile(layout, shared);
    expect(JSON.parse(text)).toMatchObject({
      colors: { dark: { canvas: 'page', arrow: '#ff0000' } },
      styles: { teal: { base: 'cacheCard', radius: 3 }, own: { base: 'kvBadge', fill: '#123456' }, neutral: { radius: 12 } },
    });
    expect(layoutFile(reopen(text), shared)).toBe(text);
  });

  it('reproduces the sample diagram', () => {
    const { layout } = sampleWorkspace();
    expect(readRepoLayout('x', layoutFile(layout, {}))).toEqual({ ...layout, diagramId: 'x' });
  });
});

describe('sharing', () => {
  const open = (styles?: string, layout?: string) =>
    new WorkspaceStore(
      { mermaid: 'flowchart LR\n a:::orangeCard --> b', layout: readRepoLayout('x', layout, styles) },
      readSharedStyles(styles),
    );
  const sharing = (store: WorkspaceStore, name: string) => styleSharing(name, store.getState().layout, store.getState().shared!);
  /** What another diagram, without a layout of its own, sees after a save. */
  const elsewhere = (store: WorkspaceStore) => readRepoLayout('other', undefined, stylesFile(store.getState().shared!));
  const ownFile = (store: WorkspaceStore) => JSON.parse(layoutFile(store.getState().layout, store.getState().shared!));

  it('shares a changed style, follows later changes, and undoes', () => {
    const store = open();
    store.patchStyle('orangeCard', { radius: 3 }, 'radius');
    expect(sharing(store, 'orangeCard')).toBe('none');
    store.shareStyle('orangeCard');
    expect(sharing(store, 'orangeCard')).toBe('same');
    expect(elsewhere(store).styles?.get('orangeCard')).toEqual({ radius: 3 });
    expect(ownFile(store).styles).toBeUndefined();

    store.patchStyle('orangeCard', { radius: 5 }, 'again');
    expect(sharing(store, 'orangeCard')).toBe('different');
    expect(elsewhere(store).styles?.get('orangeCard')).toEqual({ radius: 3 });
    expect(ownFile(store).styles).toEqual({ orangeCard: { radius: 5 } });
    store.matchSharedStyle('orangeCard');
    expect(sharing(store, 'orangeCard')).toBe('same');
    for (let i = 0; i < 3; i++) store.undo();
    expect(sharing(store, 'orangeCard')).toBe('none');
  });

  it('keeps the look here when it is no longer shared', () => {
    const store = open(stylesFile({ styles: new Map([['teal', { base: 'cacheCard', fill: '#008080' }]]) }));
    store.unshareStyle('teal');
    expect(elsewhere(store).styles?.has('teal')).toBe(false);
    expect(ownFile(store).styles.teal).toMatchObject({ base: 'cacheCard', fill: '#008080' });
  });

  it('deletes a shared custom style for good', () => {
    const store = open(stylesFile({ styles: new Map([['teal', { base: 'cacheCard' }]]) }));
    store.removeStyle('teal');
    const { layout, shared } = store.getState();
    expect(readRepoLayout('x', layoutFile(layout, shared!), stylesFile(shared!)).styles?.has('teal')).toBe(false);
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
    expect(readRepoLayout('x', layoutFile(layout, shared!), stylesFile(shared!)).colors).toEqual({ light: { canvas: 'page' } });
    store.matchSharedColors();
    store.unshareColors();
    expect(elsewhere(store).colors).toEqual({});
    expect(ownFile(store).colors).toEqual({ light: { canvas: '#fafafa' } });
  });
});
