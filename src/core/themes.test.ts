import { describe, expect, it } from 'vitest';
import { VERSION } from './migrations';
import { openLayout, saveLayout } from './testing';
import { colorSharing, readSharedStyles, stylesFile, styleSharing } from './repo';
import { WorkspaceStore } from './store';
import { PAGE_MODES, resolveColors, resolveLook, STYLES } from './styles';
import { PAGE, THEME_NAMES, THEMES } from './themes';
import { deserializeLayout, serializeLayout } from './workspace';

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

it.each(THEME_NAMES)('%s is readable', (name) => {
  const { colors, looks, darkLooks } = THEMES[name];
  const unreadable: string[] = [];
  const check = (what: string, text: string, background: string, least: number) => {
    if (contrast(text, background) < least) unreadable.push(`${what} ${contrast(text, background).toFixed(2)}`);
  };
  // The app and VS Code, on light and dark pages.
  const pages = { light: ['#ffffff', '#f8f8f8'], dark: ['#0e1014', '#1f1f1f'] };
  for (const mode of PAGE_MODES) {
    const { canvas, arrow, label } = colors[mode];
    expect(canvas).toBe(PAGE);
    for (const page of pages[mode]) {
      check(`label on ${page}`, label, page, 4.5);
      check(`arrow on ${page}`, arrow, page, 3);
    }
  }
  for (const [style, look] of STYLES.flatMap((style) => [
    [style, looks[style]] as const,
    [`dark ${style}`, darkLooks[style]] as const,
  ])) {
    check(`${style} title`, look.titleColor, look.fill, 4.5);
    check(`${style} text`, look.textColor, look.fill, 4.5);
    check('pill', look.pillText, look.pillFill, 4.5);
    check('slot', look.textColor, look.slotFill, 4.5);
    check('highlighted slot', look.textColor, look.slotHighlight, 4.5);
  }
  expect(unreadable).toEqual([]);
  // Only the colors, or cards would change size with the page.
  const { radius, borderWidth, borderStyle } = looks.mainCard;
  expect(darkLooks.mainCard).toMatchObject({ radius, borderWidth, borderStyle });
});

const open = (styles?: string, layout?: string) =>
  new WorkspaceStore(
    { mermaid: 'flowchart LR\n a:::mainCard --> b', layout: openLayout(layout, styles) },
    readSharedStyles(styles),
  );
const files = (store: WorkspaceStore): [string, string] => {
  const { layout, shared } = store.getState();
  return [saveLayout(layout, shared!), stylesFile(shared!)];
};
const canvas = (store: WorkspaceStore) => resolveColors('light', store.getState().layout).canvas;
const fill = (store: WorkspaceStore) => resolveLook('mainCard', store.getState().layout).fill;

describe('choosing a theme', () => {
  it('replaces changes to the old one, keeps custom styles, and undoes in one step', () => {
    const store = open();
    store.createStyle('a', 'mine');
    store.patchStyle('mainCard', { fill: '#123456' }, 'fill');
    store.patchColors('light', { canvas: '#abcdef' }, 'canvas');
    store.setTheme('ocean');
    expect([canvas(store), fill(store)]).toEqual([PAGE, '#eaf6fd']);
    expect([...store.getState().layout.styles!.keys()]).toEqual(['mine']);
    store.undo();
    expect([canvas(store), fill(store)]).toEqual(['#abcdef', '#123456']);
  });

  it('survives saving, with changes on top', () => {
    const { layout } = open().getState();
    const themed = { ...layout, theme: 'grape' as const, colors: { dark: { arrow: '#ffffff' } } };
    expect(deserializeLayout(JSON.parse(serializeLayout(themed)))).toEqual(themed);
    expect(() => deserializeLayout({ ...JSON.parse(serializeLayout(layout)), theme: 'toString' })).toThrow(
      /theme must be one of/,
    );
  });
});

describe('sharing a theme', () => {
  const shared = stylesFile({
    theme: 'forest',
    colors: { light: { canvas: '#eeeeee' } },
    styles: new Map([
      ['mainCard', { fill: '#dddddd' }],
      ['teal', { base: 'pillCard' as const, fill: '#008080' }],
    ]),
  });

  it('is followed by diagrams without their own', () => {
    const store = open(shared);
    expect([canvas(store), fill(store)]).toEqual(['#eeeeee', '#dddddd']);
    expect(colorSharing(store.getState().layout, store.getState().shared!)).toBe('same');
    expect(JSON.parse(files(store)[0])).toEqual({ version: VERSION, nodes: {}, edges: {} });
  });

  it.each(['default', 'ocean'] as const)('can be replaced by %s in one diagram, which keeps shared custom styles', (theme) => {
    const store = open(shared);
    store.setTheme(theme);
    const { looks, colors } = THEMES[theme];
    const expected = [colors.light.canvas, looks.mainCard.fill];
    expect([canvas(store), fill(store)]).toEqual(expected);
    expect(styleSharing('mainCard', store.getState().layout, store.getState().shared!)).toBeUndefined();
    expect(styleSharing('teal', store.getState().layout, store.getState().shared!)).toBe('same');
    const [layout, styles] = files(store);
    expect(JSON.parse(layout)).toEqual({ version: VERSION, theme, nodes: {}, edges: {} });
    expect(styles).toBe(shared);
    const again = open(styles, layout);
    expect([canvas(again), fill(again)]).toEqual(expected);
    expect(again.getState().layout.styles?.get('teal')?.fill).toBe('#008080');

    again.matchSharedColors();
    expect([canvas(again), fill(again)]).toEqual(['#eeeeee', '#dddddd']);
  });

  it('updates the other diagrams, and stops without changing this one', () => {
    const store = open(shared);
    store.setTheme('ocean');
    store.patchStyle('mainCard', { radius: 3 }, 'radius');
    store.shareColors();
    const [layout, styles] = files(store);
    expect(JSON.parse(layout)).toMatchObject({ styles: { mainCard: { radius: 3 } } });
    expect(JSON.parse(layout).theme).toBeUndefined();
    expect(canvas(open(styles))).toBe(PAGE);
    expect(fill(open(styles))).toBe('#eaf6fd');

    store.unshareColors();
    const after = files(store);
    expect(canvas(open(after[1]))).toBe(PAGE);
    expect(canvas(open(after[1], after[0]))).toBe(PAGE);
  });
});
