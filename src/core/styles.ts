import type { GraphNode } from './parse';
import type { Shape } from './shapes';
import { themeOf, type ThemeName } from './themes';

/** The node type registry. Names double as Mermaid classes. */
export const STYLES = ['plainCard', 'mainCard', 'pillCard', 'accentCard', 'slotCard'] as const;
export type StyleName = (typeof STYLES)[number];

/** The editable look of a card. Colors are hex codes. */
export interface CardLook {
  fill: string;
  border: string;
  borderStyle: 'solid' | 'dashed' | 'none';
  borderWidth: number;
  radius: number;
  titleColor: string;
  textColor: string;
  /** Used by cards with a pill. */
  pillFill: string;
  pillBorder: string;
  pillText: string;
  /** Used by cards with slots. Dashed and highlighted slots are outlined in `border`. */
  slotFill: string;
  slotBorder: string;
  slotHighlight: string;
}

/** What a diagram saves for a style: changes to a built-in one, or a custom one built on `base`. */
export type CardStyle = Partial<CardLook> & { base?: StyleName };
export type CustomStyles = ReadonlyMap<string, CardStyle>;

export const BORDER_STYLES = ['solid', 'dashed', 'none'] as const;
export const MAX_BORDER = 12;
export const MAX_RADIUS = 60;

const COMMON = ['fill', 'border', 'borderStyle', 'borderWidth', 'radius', 'titleColor', 'textColor'] as const;
/** The parts of the look that a kind of card actually shows. */
export function lookFields(base: StyleName): readonly (keyof CardLook)[] {
  if (base === 'pillCard') return [...COMMON, 'pillFill', 'pillBorder', 'pillText'];
  if (base === 'slotCard') return [...COMMON, 'slotFill', 'slotBorder', 'slotHighlight'];
  return COMMON;
}

/** The kind of card a style name draws. Unknown names draw a plain card. */
export function baseOf(name: string, styles?: CustomStyles): StyleName {
  return isStyle(name) ? name : (styles?.get(name)?.base ?? 'plainCard');
}

/** Everything that decides how a diagram looks: a theme, and changes to it. A `Layout` is one of these. */
export interface Styling {
  theme?: ThemeName;
  colors?: PageColors;
  styles?: CustomStyles;
}

/** The look before the style's own changes: the theme's, plus changes to the style it builds on. */
export function inheritedLook(name: string, { theme, styles }: Styling = {}): CardLook {
  const base = baseOf(name, styles);
  const look = themeOf(theme).looks[base];
  return isStyle(name) ? look : { ...look, ...styles?.get(base) };
}

export function resolveLook(name: string, styling: Styling = {}): CardLook {
  return { ...inheritedLook(name, styling), ...styling.styles?.get(name) };
}

const COLOR_FIELDS = [
  'fill',
  'border',
  'titleColor',
  'textColor',
  'pillFill',
  'pillBorder',
  'pillText',
  'slotFill',
  'slotBorder',
  'slotHighlight',
] as const;

/**
 * The look of a style on one kind of page. Themes have colors for dark pages, but someone's own colors were chosen
 * to go together, so a style with any of those looks the same everywhere.
 */
export function pageLook(name: string, styling: Styling = {}, mode: PageMode = 'light'): CardLook {
  const look = resolveLook(name, styling);
  if (mode === 'light' || hasOwnCardColors(name, styling.styles)) return look;
  const dark = themeOf(styling.theme).darkLooks[baseOf(name, styling.styles)];
  return { ...look, ...Object.fromEntries(COLOR_FIELDS.map((key) => [key, dark[key]])) };
}

export const hasOwnCardColors = (name: string, styles?: CustomStyles): boolean =>
  [name, baseOf(name, styles)].some((one) => COLOR_FIELDS.some((key) => styles?.get(one)?.[key] !== undefined));

/** Pills and slots need a rectangle around them. Other cards can have any of Mermaid's shapes. */
export const canHaveShape = (base: StyleName): boolean => base !== 'pillCard' && base !== 'slotCard';

/**
 * How a node is drawn. The colors and border come from its style, or without one, from Mermaid. A style replaces only
 * Mermaid's rounded corners, so a database still looks like one.
 */
export function nodeAppearance(
  node: Pick<GraphNode, 'classNames' | 'shape' | 'look'>,
  styling: Styling = {},
  mode: PageMode = 'light',
): { base: StyleName; look: CardLook; shape: Shape } {
  const { styles } = styling;
  const style = registeredStyle(node, styles);
  if (style) {
    const base = baseOf(style, styles);
    const shape = canHaveShape(base) && node.shape !== 'round' ? node.shape : 'rect';
    return { base, look: pageLook(style, styling, mode), shape };
  }
  const { fill, stroke, strokeWidth, isDashed, color } = node.look ?? {};
  const own = styles?.get('plainCard');
  const plain = fill || color ? resolveLook('plainCard', styling) : pageLook('plainCard', styling, mode);
  const look: CardLook = {
    ...plain,
    borderStyle: isDashed === undefined ? (own?.borderStyle ?? 'solid') : isDashed ? 'dashed' : 'solid',
    borderWidth: strokeWidth ?? own?.borderWidth ?? 1.5,
    radius: own?.radius ?? (node.shape === 'round' ? 16 : 5),
    fill: fill ?? plain.fill,
    border: stroke ?? plain.border,
    titleColor: color ?? plain.titleColor,
    textColor: color ?? plain.textColor,
  };
  return { base: 'plainCard', look, shape: node.shape };
}

/** Canvas-wide colors. */
export interface DiagramColors {
  /** A hex code, or `PAGE` from `themes.ts`. */
  canvas: string;
  arrow: string;
  label: string;
}
export const PAGE_MODES = ['light', 'dark'] as const;
export type PageMode = (typeof PAGE_MODES)[number];
/** Changes to the theme's colors, for readers with a light or a dark page. */
export type PageColors = Partial<Record<PageMode, Partial<DiagramColors>>>;

export const resolveColors = (mode: PageMode, { theme, colors }: Styling = {}): DiagramColors => ({
  ...themeOf(theme).colors[mode],
  ...colors?.[mode],
});

/** Only the colors that look different from `base`, which is the theme itself unless it says otherwise. */
export function changedColors(styling: Styling, base: Styling = { theme: styling.theme }): PageColors {
  const out: PageColors = {};
  for (const mode of PAGE_MODES) {
    const from = resolveColors(mode, base);
    const own = Object.entries(resolveColors(mode, styling)).filter(([key, value]) => value !== from[key as keyof DiagramColors]);
    if (own.length > 0) out[mode] = Object.fromEntries(own);
  }
  return out;
}

const HEX_COLOR = /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i;
export const isColor = (value: unknown): value is string => typeof value === 'string' && HEX_COLOR.test(value);

const KEYWORDS = 'call class classDef click default direction end flowchart graph href linkStyle style subgraph'.split(' ');
/** Why a name can't be used for a custom style, or undefined if it can. */
export function styleNameProblem(name: string): string | undefined {
  if (!/^[a-z]\w*(?:-\w+)*$/i.test(name)) return 'Use letters, digits, - and _ for the name, starting with a letter.';
  if (KEYWORDS.some((k) => k.toLowerCase() === name.toLowerCase())) return `"${name}" has a special meaning in Mermaid.`;
  return undefined;
}

/** Names are saved in files, so they can't change. */
export const ICONS = [
  'none',
  'bell',
  'bolt',
  'calendar',
  'chart',
  'chat',
  'check',
  'clock',
  'cloud',
  'code',
  'cpu',
  'database',
  'document',
  'folder',
  'gear',
  'globe',
  'image',
  'key',
  'layers',
  'link',
  'list',
  'lock',
  'mail',
  'network',
  'package',
  'phone',
  'search',
  'server',
  'shield',
  'sparkles',
  'star',
  'terminal',
  'user',
  'users',
  'warning',
] as const;
export type IconName = (typeof ICONS)[number];

export const SLOT_STATES = ['solid', 'dashed', 'highlighted'] as const;
export interface Slot {
  label: string;
  state: (typeof SLOT_STATES)[number];
  /** Width relative to the other slots. */
  weight: number;
}

export function isStyle(name: string): name is StyleName {
  return (STYLES as readonly string[]).includes(name);
}

/** The registered style a node uses, or undefined when it falls back to `plainCard`. */
export function registeredStyle(node: Pick<GraphNode, 'classNames'>, styles?: CustomStyles): string | undefined {
  return node.classNames.findLast((name) => isStyle(name) || styles?.has(name));
}

type Props = Record<string, unknown> | undefined;

// Props come from saved files, so read them defensively.
export function readIcon(props: Props, usual: IconName): IconName {
  return ICONS.find((icon) => icon === props?.icon) ?? usual;
}
export function readSlotLooks(props: Props): Omit<Slot, 'label'>[] {
  if (!Array.isArray(props?.slots)) return [];
  return props.slots.map((raw: unknown) => {
    const slot = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    return {
      state: SLOT_STATES.find((s) => s === slot.state) ?? 'solid',
      weight: typeof slot.weight === 'number' && slot.weight > 0 ? slot.weight : 1,
    };
  });
}
