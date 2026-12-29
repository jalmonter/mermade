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
import { deserializeLayout, newLayout, type Layout } from './workspace';

/** Layouts stored in a repository's `.mermade` folder, next to Markdown files with named diagrams. */

export const STYLES_PATH = '.mermade/styles.json';
export const layoutPath = (name: string) => `.mermade/layouts/${name}.json`;

export const NAME_RULE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** The name given in a `%% mermade: name` comment. Names become file names, so only safe characters count. */
export function diagramName(source: string): string | undefined {
  return /^[ \t]*%%[ \t]*mermade:[ \t]*([a-z0-9][a-z0-9-]{0,63})[ \t]*\r?$/m.exec(source)?.[1];
}

/** Adds a name to a source that has none. Front matter has to stay first. */
export function withName(source: string, name: string): string {
  if (diagramName(source)) return source;
  const frontMatter = /^\s*---\r?\n[\s\S]*?\n---[ \t]*\r?\n/.exec(source)?.[0] ?? '';
  return `${frontMatter}%% mermade: ${name}\n${source.slice(frontMatter.length)}`;
}

export type SharedStyles = Pick<Layout, 'theme' | 'colors' | 'styles'>;

/** Reads the contents of `.mermade/styles.json`, if the repository has one. */
export function readSharedStyles(json?: string): SharedStyles {
  if (json === undefined) return {};
  return readFile(STYLES_PATH, json, ({ version, theme, colors, styles }) =>
    deserializeLayout({ version, theme, colors, styles, diagramId: 'shared', nodes: {}, edges: {} }),
  );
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

/** The contents of a diagram's layout file. Styles and colors that match the shared ones are left out. */
export function layoutFile(layout: Layout, repositoryStyles: SharedStyles): string {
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
  const content = {
    version: VERSION,
    grid,
    // The default is written too, when the repository uses another theme.
    theme: isSameTheme(theme, repositoryStyles.theme) ? undefined : (theme ?? DEFAULT_THEME),
    colors: Object.keys(ownColors).length > 0 ? ownColors : undefined,
    styles: ownStyles.size > 0 ? sorted(ownStyles) : undefined,
    nodes: Object.fromEntries(nodes),
    edges: Object.fromEntries(edges),
  };
  return `${format(content)}\n`;
}

/**
 * Combines a diagram's layout file with the repository's shared styles. The diagram's own values win.
 * Without a layout file, every node is placed automatically.
 * Throws an Error that names the file if either one isn't valid.
 */
export function readRepoLayout(name: string, layoutJson?: string, stylesJson?: string): Layout {
  const layout =
    layoutJson === undefined
      ? { ...newLayout(), diagramId: name }
      : readFile(layoutPath(name), layoutJson, (raw) => deserializeLayout({ ...raw, diagramId: name }));
  // Each reader has a different screen, so the diagram is always fitted instead.
  delete layout.viewport;
  if (stylesJson === undefined) return layout;

  const all = readSharedStyles(stylesJson);
  const theme = layout.theme ?? all.theme;
  const shared = sharedFor(all, theme);
  const styles = new Map(shared.styles);
  for (const [style, own] of layout.styles ?? []) styles.set(style, { ...styles.get(style), ...own });
  return { ...layout, theme, colors: mergeColors(shared.colors, layout.colors), styles };
}

function readFile(path: string, json: string, read: (raw: Record<string, unknown>) => Layout): Layout {
  try {
    const raw: unknown = JSON.parse(json);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('it must contain an object');
    return read(raw as Record<string, unknown>);
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

function mergeColors(shared: PageColors = {}, own: PageColors = {}): PageColors {
  const out: PageColors = {};
  for (const mode of PAGE_MODES) if (shared[mode] || own[mode]) out[mode] = { ...shared[mode], ...own[mode] };
  return out;
}
