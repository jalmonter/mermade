import type { CardLook, DiagramColors, PageMode, StyleName } from './styles';

/** The canvas color that stands for the background of the page the diagram is on. */
export const PAGE = 'page';

/** Ready-made themes: the look everything starts from, before a diagram's own changes. */
export interface DiagramTheme {
  label: string;
  colors: Record<PageMode, DiagramColors>;
  looks: Record<StyleName, CardLook>;
}

type Card = Pick<CardLook, 'fill' | 'border' | 'titleColor' | 'textColor'>;
interface Palette {
  main: Card;
  neutral: Card;
  /** Also used for pills. */
  badge: Card;
  slots: Pick<CardLook, 'slotFill' | 'slotBorder' | 'slotHighlight'>;
  radius?: number;
}

function looks({ main, neutral, badge, slots, radius = 12 }: Palette): Record<StyleName, CardLook> {
  const base: CardLook = {
    ...main,
    ...slots,
    borderStyle: 'solid',
    borderWidth: 1.5,
    radius,
    pillFill: badge.fill,
    pillBorder: badge.border,
    pillText: badge.titleColor,
  };
  return {
    neutral: { ...base, ...neutral, borderStyle: 'dashed', borderWidth: 1 },
    orangeCard: base,
    cacheCard: base,
    kvBadge: { ...base, ...badge, radius: Math.min(radius, 10) },
    slotContainer: base,
  };
}

const card = (fill: string, border: string, titleColor: string, textColor: string): Card => ({
  fill,
  border,
  titleColor,
  textColor,
});
/** Themes leave the canvas to the page, so a diagram looks like a part of it. */
const colors = (arrow: string, label: string): DiagramColors => ({ canvas: PAGE, arrow, label });
const slots = (slotFill: string, slotBorder: string, slotHighlight: string) => ({ slotFill, slotBorder, slotHighlight });

export const DEFAULT_THEME = 'default';

/** Names are saved in files, so they can't change. */
export const THEMES = {
  default: {
    label: 'Default',
    colors: { light: colors('#6e7781', '#57606a'), dark: colors('#666c79', '#818894') },
    looks: looks({
      main: card('#fff8f0', '#ed7a2f', '#2b2d33', '#2b2d33'),
      neutral: card('#f4f6fa', '#aab2c0', '#2b2d33', '#2b2d33'),
      badge: card('#eef4ff', '#6b9be8', '#1f4a94', '#4a5262'),
      slots: slots('#ffffff', '#a4adbb', '#ffe0bd'),
    }),
  },
  ember: {
    label: 'Ember',
    colors: { light: colors('#8c7b6b', '#6b5d50'), dark: colors('#666c7a', '#828996') },
    looks: looks({
      main: card('#fef8ec', '#ed7a2f', '#1c1c1f', '#1f1e20'),
      neutral: card('#f7f8fc', '#abb0b9', '#1c1c1f', '#1f1e20'),
      badge: card('#f1f5ff', '#6b9be8', '#1f4a94', '#414954'),
      slots: slots('#ffffff', '#a9afb8', '#ffe2c0'),
    }),
  },
  ocean: {
    label: 'Ocean',
    colors: { light: colors('#5b7f95', '#47687c'), dark: colors('#4d7690', '#86a9bf') },
    looks: looks({
      main: card('#eaf6fd', '#1f87c0', '#0c4160', '#2d5066'),
      neutral: card('#f2f6f9', '#9db3c2', '#24404f', '#3b5563'),
      badge: card('#e3f8f4', '#2a9d8f', '#125c53', '#3a5f5a'),
      slots: slots('#ffffff', '#9db3c2', '#b9e0f5'),
    }),
  },
  forest: {
    label: 'Forest',
    colors: { light: colors('#6d8065', '#55664f'), dark: colors('#58745d', '#8fa893') },
    looks: looks({
      main: card('#f0f7ea', '#5a9440', '#274a1b', '#44583b'),
      neutral: card('#f5f6f1', '#aab5a2', '#333c2e', '#4a5344'),
      badge: card('#fdf5dc', '#c79a2b', '#6b4e0b', '#5f5435'),
      slots: slots('#ffffff', '#aab5a2', '#cfe6bd'),
    }),
  },
  grape: {
    label: 'Grape',
    colors: { light: colors('#8073a0', '#665a85'), dark: colors('#73629c', '#a596c7') },
    looks: looks({
      main: card('#f5f0ff', '#8257d8', '#3f2380', '#55457a'),
      neutral: card('#f6f5fa', '#b3accb', '#3a3450', '#524b69'),
      badge: card('#ffeef6', '#d65a98', '#862556', '#6d4157'),
      slots: slots('#ffffff', '#b3accb', '#dccbfa'),
    }),
  },
  mono: {
    label: 'Mono',
    colors: { light: colors('#404040', '#404040'), dark: colors('#8c8c8c', '#a6a6a6') },
    looks: looks({
      main: card('#ffffff', '#1a1a1a', '#111111', '#333333'),
      neutral: card('#f5f5f5', '#8a8a8a', '#222222', '#444444'),
      badge: card('#eeeeee', '#1a1a1a', '#111111', '#444444'),
      slots: slots('#ffffff', '#8a8a8a', '#d0d0d0'),
      radius: 2,
    }),
  },
  midnight: {
    label: 'Midnight',
    colors: { light: colors('#64748b', '#475569'), dark: colors('#64748b', '#94a3b8') },
    looks: looks({
      main: card('#1e293b', '#38bdf8', '#f1f5f9', '#cbd5e1'),
      neutral: card('#273449', '#64748b', '#e2e8f0', '#cbd5e1'),
      badge: card('#172554', '#60a5fa', '#dbeafe', '#bfdbfe'),
      slots: slots('#0f172a', '#475569', '#075985'),
    }),
  },
} satisfies Record<string, DiagramTheme>;

export type ThemeName = keyof typeof THEMES;
export const THEME_NAMES = Object.keys(THEMES) as ThemeName[];
export const themeOf = (theme: ThemeName = DEFAULT_THEME): DiagramTheme => THEMES[theme];
export const isSameTheme = (a?: ThemeName, b?: ThemeName) => themeOf(a) === themeOf(b);
