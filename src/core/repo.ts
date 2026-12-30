import { decodeLayout, encodeLayout, joinBlock, splitBlock } from './embed';
import { format } from './layoutCode';
import { VERSION } from './migrations';
import {
  changedColors,
  isStyle,
  lookFields,
  resolveLook,
  baseOf,
  PAGE_MODES,
  type CardStyle,
  type CustomStyles,
  type PageColors,
  inheritedLook,
  type Styling,
} from './styles';
import { DEFAULT_THEME, isSameTheme, type ThemeName } from './themes';
import { deserializeLayout, newLayout, type Layout, type Workspace } from './workspace';

/** Diagrams in a repository: each block holds its own layout, and `.mermade/styles.json` holds what they share. */

export const STYLES_PATH = '.mermade/styles.json';

export type SharedStyles = Pick<Layout, 'theme' | 'colors' | 'styles'>;

/** Reads the contents of `.mermade/styles.json`, if the repository has one. */
export function readSharedStyles(json?: string): SharedStyles {
  if (json === undefined) return {};
  return explain(STYLES_PATH, () => {
    const raw: unknown = JSON.parse(json);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('it must contain an object');
    const { version, theme, colors, styles } = raw as Record<string, unknown>;
    return deserializeLayout({ version, theme, colors, styles, diagramId: 'shared', nodes: {}, edges: {} });
  });
}

/** The contents of `.mermade/styles.json`. */
export function stylesFile(shared: SharedStyles): string {
  const { theme, styles } = shared;
  const ownColors = changedColors(shared);
  return `${format({
    version: VERSION,
    theme: isSameTheme(theme) ? undefined : theme,
    colors: Object.keys(ownColors).length > 0 ? ownColors : undefined,
    styles: styles?.size ? sorted(styles) : undefined,
  })}\n`;
}

/** How a diagram's look relates to the repository's shared one. */
export type Sharing = 'none' | 'same' | 'different';

/**
 * The shared styles that apply to a diagram with this theme. Shared colors and changes to built-in styles
 * belong to the shared theme, so a diagram that chose another one only gets the custom styles.
 */
export function sharedFor(shared: SharedStyles, theme?: ThemeName): SharedStyles {
  return isSameTheme(shared.theme, theme) ? shared : { theme, styles: customOnly(shared.styles) };
}

export const customOnly = (styles?: CustomStyles) => new Map([...(styles ?? [])].filter(([name]) => !isStyle(name)));

/** Undefined for a built-in style in a diagram with its own theme, which can't be compared or shared. */
export function styleSharing(name: string, layout: Styling, shared: SharedStyles): Sharing | undefined {
  if (isStyle(name) && !isSameTheme(layout.theme, shared.theme)) return undefined;
  if (!shared.styles?.has(name)) return 'none';
  const theirs = sharedFor(shared, layout.theme);
  return JSON.stringify(completeStyle(name, layout)) === JSON.stringify(completeStyle(name, theirs)) ? 'same' : 'different';
}

export const hasOwnColors = (styling: Styling) => !isSameTheme(styling.theme) || Object.keys(changedColors(styling)).length > 0;

/** The theme and the colors are shared together. */
export function colorSharing(layout: Styling, shared: SharedStyles): Sharing {
  if (!hasOwnColors(shared)) return 'none';
  if (!isSameTheme(layout.theme, shared.theme)) return 'different';
  return Object.keys(changedColors(layout, shared)).length === 0 ? 'same' : 'different';
}

/** A style that doesn't depend on any other: custom ones with every field, built-in ones with what differs from the theme. */
export function completeStyle(name: string, styling: Styling): CardStyle {
  const base = baseOf(name, styling.styles);
  const look = resolveLook(name, styling);
  if (!isStyle(name)) return { base, ...Object.fromEntries(lookFields(base).map((key) => [key, look[key]])) };
  const defaults = inheritedLook(name, styling);
  return Object.fromEntries(lookFields(base).flatMap((key) => (look[key] === defaults[key] ? [] : [[key, look[key]]])));
}

// So saving again doesn't reorder the file.
const sorted = (styles: CustomStyles) => Object.fromEntries([...styles].sort(([a], [b]) => (a < b ? -1 : 1)));

/** What has to be saved with a diagram, as plain data. Styles and colors that match the shared ones are left out. */
export function ownLayout(layout: Layout, repositoryStyles: SharedStyles) {
  const { grid, theme, styles, nodes, edges } = layout;
  const shared = sharedFor(repositoryStyles, theme);
  const ownColors = changedColors(layout, shared);
  const ownStyles = new Map<string, CardStyle>();
  // A shared style may have been put back to its default here, so those are compared too.
  for (const name of new Set([...(styles?.keys() ?? []), ...[...(shared.styles?.keys() ?? [])].filter(isStyle)])) {
    const base = baseOf(name, styles);
    const isShared = isStyle(name) || shared.styles?.get(name)?.base === base;
    const look = resolveLook(name, layout);
    const sharedLook = resolveLook(name, shared);
    const own = isShared
      ? Object.fromEntries(lookFields(base).flatMap((key) => (look[key] === sharedLook[key] ? [] : [[key, look[key]]])))
      : styles!.get(name)!;
    if (Object.keys(own).length > 0) ownStyles.set(name, isStyle(name) ? own : { base, ...own });
  }
  return {
    grid,
    // The default is written too, when the repository uses another theme.
    theme: isSameTheme(theme, repositoryStyles.theme) ? undefined : (theme ?? DEFAULT_THEME),
    colors: Object.keys(ownColors).length > 0 ? ownColors : undefined,
    styles: ownStyles.size > 0 ? sorted(ownStyles) : undefined,
    nodes: Object.fromEntries(nodes),
    edges: Object.fromEntries(edges),
  };
}

/** The text of a Mermaid block: the diagram, followed by its layout. */
export function writeBlock({ mermaid, layout }: Workspace, shared: SharedStyles = {}): string {
  return joinBlock(mermaid, encodeLayout(ownLayout(layout, shared)));
}

/**
 * Reads a Mermaid block. Without a saved layout, every card is placed automatically.
 * Throws an Error with a readable message if the layout isn't valid.
 */
export function readBlock(text: string, shared: SharedStyles = {}): Workspace {
  const { source, layout } = splitBlock(text);
  if (layout === undefined) return { mermaid: source, layout: withShared(newLayout(), shared) };
  const { diagramId } = newLayout();
  const own = explain('The saved layout', () => deserializeLayout({ ...decodeLayout(layout), diagramId }));
  return { mermaid: source, layout: withShared(own, shared) };
}

/** Adds the repository's shared styles to a diagram's own layout, which wins. */
export function withShared(layout: Layout, all: SharedStyles): Layout {
  if (!all.theme && !all.colors && !all.styles) return layout;
  const theme = layout.theme ?? all.theme;
  const shared = sharedFor(all, theme);
  const styles = new Map(shared.styles);
  for (const [style, own] of layout.styles ?? []) styles.set(style, { ...styles.get(style), ...own });
  return { ...layout, theme, colors: mergeColors(shared.colors, layout.colors), styles };
}

function explain<T>(what: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw new Error(`${what}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

function mergeColors(shared: PageColors = {}, own: PageColors = {}): PageColors {
  const out: PageColors = {};
  for (const mode of PAGE_MODES) if (shared[mode] || own[mode]) out[mode] = { ...shared[mode], ...own[mode] };
  return out;
}
