/** Mermaid's own node shapes and colors, for cards without a Mermade style. */

export type Shape =
  | 'rect'
  | 'round'
  | 'stadium'
  | 'subroutine'
  | 'cylinder'
  | 'circle'
  | 'doublecircle'
  | 'flag'
  | 'diamond'
  | 'hexagon'
  | 'lean-right'
  | 'lean-left'
  | 'trapezoid'
  | 'inv-trapezoid';

/** The names Mermaid uses for each shape, from both `A{text}` and `A@{ shape: name }`. */
const NAMES: Record<Shape, string> = {
  rect: 'square rect rectangle proc process',
  round: 'round rounded event',
  stadium: 'stadium pill terminal',
  subroutine: 'subroutine subproc subprocess fr-rect framed-rectangle',
  cylinder: 'cylinder cyl db database',
  circle: 'circle circ',
  doublecircle: 'doublecircle dbl-circ double-circle',
  flag: 'odd',
  diamond: 'diamond diam decision question',
  hexagon: 'hexagon hex prepare',
  'lean-right': 'lean_right lean-r lean-right in-out',
  'lean-left': 'lean_left lean-l lean-left out-in',
  trapezoid: 'trapezoid trap-b trapezoid-bottom priority',
  'inv-trapezoid': 'inv_trapezoid trap-t trapezoid-top inv-trapezoid manual',
};
const SHAPES = new Map(Object.entries(NAMES).flatMap(([shape, names]) => names.split(' ').map((n) => [n, shape as Shape])));

/** Undefined for shapes that Mermade can't draw. Nodes without a shape are rectangles. */
export const toShape = (type: string | null | undefined): Shape | undefined => (type ? SHAPES.get(type) : 'rect');

/** The parts of `classDef`, `style`, and `linkStyle` that Mermade draws. */
export interface MermaidLook {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  isDashed?: boolean;
  color?: string;
}

// Only plain colors, so a diagram can't load anything through `url()`.
const COLOR = /^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|[a-z]+)$/i;
const MAX_STROKE = 12;

/** Reads declarations such as `fill:#f96`. Later ones win, and undefined means there was nothing to use. */
export function readLook(declarations: readonly string[]): MermaidLook | undefined {
  const look: MermaidLook = {};
  for (const declaration of declarations) {
    const [, name, raw] = /^\s*([\w-]+)\s*:\s*(.*?)\s*(?:!important)?\s*$/.exec(declaration) ?? [];
    if (!name) continue;
    if (name === 'fill' || name === 'stroke' || name === 'color') {
      if (COLOR.test(raw)) look[name] = raw === 'none' ? 'transparent' : raw;
    } else if (name === 'stroke-width') {
      const width = parseFloat(raw);
      if (width >= 0) look.strokeWidth = Math.min(width, MAX_STROKE);
    } else if (name === 'stroke-dasharray') look.isDashed = /[1-9]/.test(raw);
  }
  return Object.keys(look).length > 0 ? look : undefined;
}

/** How each shape is written around a label. */
export const BRACKETS: Record<Shape, [string, string]> = {
  rect: ['[', ']'],
  round: ['(', ')'],
  stadium: ['([', '])'],
  subroutine: ['[[', ']]'],
  cylinder: ['[(', ')]'],
  circle: ['((', '))'],
  doublecircle: ['(((', ')))'],
  flag: ['>', ']'],
  diamond: ['{', '}'],
  hexagon: ['{{', '}}'],
  'lean-right': ['[/', '/]'],
  'lean-left': ['[\\', '\\]'],
  trapezoid: ['[/', '\\]'],
  'inv-trapezoid': ['[\\', '/]'],
};
