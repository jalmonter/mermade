import type { CardLook, DiagramColors, PageMode, StyleName } from './styles';

/** The canvas color that stands for the background of the page the diagram is on. */
export const PAGE = 'page';

/** Ready-made themes: the look everything starts from, before a diagram's own changes. */
export interface DiagramTheme {
  label: string;
  colors: Record<PageMode, DiagramColors>;
  /** What saved changes to a style are based on. */
  looks: Record<StyleName, CardLook>;
  /** For dark pages. Only the colors differ. */
  darkLooks: Record<StyleName, CardLook>;
}

type Card = Pick<CardLook, 'fill' | 'border' | 'titleColor' | 'textColor'>;
interface Palette {
  main: Card;
  plain: Card;
  /** Also used for pills. */
  accent: Card;
  slots: Pick<CardLook, 'slotFill' | 'slotBorder' | 'slotHighlight'>;
  radius?: number;
}

function looks({ main, plain, accent, slots, radius = 12 }: Palette): Record<StyleName, CardLook> {
  const base: CardLook = {
    ...main,
    ...slots,
    borderStyle: 'solid',
    borderWidth: 1.5,
    radius,
    pillFill: accent.fill,
    pillBorder: accent.border,
    pillText: accent.titleColor,
  };
  return {
    plainCard: { ...base, ...plain, borderStyle: 'dashed', borderWidth: 1 },
    mainCard: base,
    pillCard: base,
    accentCard: { ...base, ...accent, radius: Math.min(radius, 10) },
    slotCard: base,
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

/** Dark on every page. */
const midnight = looks({
  main: card('#1e293b', '#38bdf8', '#f1f5f9', '#cbd5e1'),
  plain: card('#273449', '#64748b', '#e2e8f0', '#cbd5e1'),
  accent: card('#172554', '#60a5fa', '#dbeafe', '#bfdbfe'),
  slots: slots('#0f172a', '#475569', '#075985'),
});

export const DEFAULT_THEME = 'default';

/** Names are saved in files, so they can't change. */
export const THEMES = {
  default: {
    label: 'Default',
    colors: { light: colors('#6e7781', '#57606a'), dark: colors('#666c79', '#818894') },
    looks: looks({
      main: card('#fff8f0', '#ed7a2f', '#2b2d33', '#2b2d33'),
      plain: card('#f4f6fa', '#aab2c0', '#2b2d33', '#2b2d33'),
      accent: card('#eef4ff', '#6b9be8', '#1f4a94', '#4a5262'),
      slots: slots('#ffffff', '#a4adbb', '#ffe0bd'),
    }),
    darkLooks: looks({
      main: card('#2a1f17', '#d9702c', '#fbe9da', '#e2d3c6'),
      plain: card('#252a33', '#6d7788', '#e3e6ec', '#c6cbd5'),
      accent: card('#17253f', '#5a8ad6', '#c3d8fb', '#b6bfce'),
      slots: slots('#14171c', '#6d7788', '#5c3a1c'),
    }),
  },
  ember: {
    label: 'Ember',
    colors: { light: colors('#8c7b6b', '#6b5d50'), dark: colors('#666c7a', '#828996') },
    looks: looks({
      main: card('#fef8ec', '#ed7a2f', '#1c1c1f', '#1f1e20'),
      plain: card('#f7f8fc', '#abb0b9', '#1c1c1f', '#1f1e20'),
      accent: card('#f1f5ff', '#6b9be8', '#1f4a94', '#414954'),
      slots: slots('#ffffff', '#a9afb8', '#ffe2c0'),
    }),
    darkLooks: looks({
      main: card('#2d2014', '#d9702c', '#fbeedb', '#e4d6c4'),
      plain: card('#2a2a2e', '#7a7d86', '#ececef', '#cdced3'),
      accent: card('#1a2540', '#5a8ad6', '#c3d8fb', '#b9c0cb'),
      slots: slots('#17161a', '#7a7d86', '#5f3d1a'),
    }),
  },
  ocean: {
    label: 'Ocean',
    colors: { light: colors('#5b7f95', '#47687c'), dark: colors('#4d7690', '#86a9bf') },
    looks: looks({
      main: card('#eaf6fd', '#1f87c0', '#0c4160', '#2d5066'),
      plain: card('#f2f6f9', '#9db3c2', '#24404f', '#3b5563'),
      accent: card('#e3f8f4', '#2a9d8f', '#125c53', '#3a5f5a'),
      slots: slots('#ffffff', '#9db3c2', '#b9e0f5'),
    }),
    darkLooks: looks({
      main: card('#0f2c3d', '#3a9fd6', '#d3ecfa', '#b5cedd'),
      plain: card('#1d2830', '#6a8494', '#d9e4ea', '#b9c8d1'),
      accent: card('#0f312d', '#35b3a3', '#c4efe8', '#b1cdc8'),
      slots: slots('#0d1a22', '#6a8494', '#1f5673'),
    }),
  },
  forest: {
    label: 'Forest',
    colors: { light: colors('#6d8065', '#55664f'), dark: colors('#58745d', '#8fa893') },
    looks: looks({
      main: card('#f0f7ea', '#5a9440', '#274a1b', '#44583b'),
      plain: card('#f5f6f1', '#aab5a2', '#333c2e', '#4a5344'),
      accent: card('#fdf5dc', '#c79a2b', '#6b4e0b', '#5f5435'),
      slots: slots('#ffffff', '#aab5a2', '#cfe6bd'),
    }),
    darkLooks: looks({
      main: card('#1d2e16', '#6fae52', '#d9edcf', '#bfd1b5'),
      plain: card('#242a20', '#77846d', '#dfe5da', '#c2cabb'),
      accent: card('#332a10', '#cfa43a', '#f5e3b0', '#d6cba9'),
      slots: slots('#141a11', '#77846d', '#35582a'),
    }),
  },
  grape: {
    label: 'Grape',
    colors: { light: colors('#8073a0', '#665a85'), dark: colors('#73629c', '#a596c7') },
    looks: looks({
      main: card('#f5f0ff', '#8257d8', '#3f2380', '#55457a'),
      plain: card('#f6f5fa', '#b3accb', '#3a3450', '#524b69'),
      accent: card('#ffeef6', '#d65a98', '#862556', '#6d4157'),
      slots: slots('#ffffff', '#b3accb', '#dccbfa'),
    }),
    darkLooks: looks({
      main: card('#281d40', '#9670e6', '#e6dbff', '#cabfe2'),
      plain: card('#26232f', '#7d7596', '#e3e0ec', '#c6c1d3'),
      accent: card('#3a1a2b', '#dd6ba4', '#ffd3e6', '#dfbccc'),
      slots: slots('#171320', '#7d7596', '#4b3580'),
    }),
  },
  mono: {
    label: 'Mono',
    colors: { light: colors('#404040', '#404040'), dark: colors('#8c8c8c', '#a6a6a6') },
    looks: looks({
      main: card('#ffffff', '#1a1a1a', '#111111', '#333333'),
      plain: card('#f5f5f5', '#8a8a8a', '#222222', '#444444'),
      accent: card('#eeeeee', '#1a1a1a', '#111111', '#444444'),
      slots: slots('#ffffff', '#8a8a8a', '#d0d0d0'),
      radius: 2,
    }),
    darkLooks: looks({
      main: card('#242424', '#e0e0e0', '#f2f2f2', '#cfcfcf'),
      plain: card('#2a2a2a', '#8a8a8a', '#e6e6e6', '#c4c4c4'),
      accent: card('#333333', '#e0e0e0', '#f2f2f2', '#cccccc'),
      slots: slots('#161616', '#8a8a8a', '#505050'),
      radius: 2,
    }),
  },
  midnight: {
    label: 'Midnight',
    colors: { light: colors('#64748b', '#475569'), dark: colors('#64748b', '#94a3b8') },
    looks: midnight,
    darkLooks: midnight,
  },
} satisfies Record<string, DiagramTheme>;

export type ThemeName = keyof typeof THEMES;
export const THEME_NAMES = Object.keys(THEMES) as ThemeName[];
export const themeOf = (theme: ThemeName = DEFAULT_THEME): DiagramTheme => THEMES[theme];
export const isSameTheme = (a?: ThemeName, b?: ThemeName) => themeOf(a) === themeOf(b);
