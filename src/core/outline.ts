import type { Shape } from './shapes';
import type { HandleSide, Size } from './workspace';

/** Shapes that need more than a border, which are drawn as paths behind the text. */
export type DrawnShape = Exclude<Shape, 'rect' | 'round'>;

interface Outline {
  /** The first one is filled, and the rest are only lines. */
  paths: string[];
  /** How far a side's middle is from the edge of the box, where arrows should end. */
  insets?: Partial<Record<HandleSide, number>>;
}

const polygon = (...points: [number, number][]) => `M${points.map((p) => p.join(' ')).join('L')}Z`;
const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}Z`;

export function outline(shape: DrawnShape, { width: w, height: h }: Size): Outline {
  const slant = Math.min(h * 0.35, 24);
  const sides = { left: slant / 2, right: slant / 2 };
  switch (shape) {
    case 'stadium': {
      const r = Math.min(w, h) / 2;
      return { paths: [`M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 ${r} 0Z`] };
    }
    case 'subroutine':
      return { paths: [polygon([0, 0], [w, 0], [w, h], [0, h]), `M10 0V${h}M${w - 10} 0V${h}`] };
    case 'cylinder': {
      const [rx, ry] = [w / 2, 9];
      const body = `M0 ${ry}A${rx} ${ry} 0 0 1 ${w} ${ry}V${h - ry}A${rx} ${ry} 0 0 1 0 ${h - ry}Z`;
      return { paths: [body, `M0 ${ry}A${rx} ${ry} 0 0 0 ${w} ${ry}`] };
    }
    case 'circle':
      return { paths: [ellipse(w / 2, h / 2, w / 2, h / 2)] };
    case 'doublecircle':
      return { paths: [ellipse(w / 2, h / 2, w / 2, h / 2), ellipse(w / 2, h / 2, w / 2 - 6, h / 2 - 6)] };
    case 'flag':
      return { paths: [polygon([0, 0], [w, 0], [w, h], [0, h], [slant, h / 2])], insets: { left: slant } };
    case 'diamond':
      return { paths: [polygon([w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2])] };
    case 'hexagon':
      return { paths: [polygon([slant, 0], [w - slant, 0], [w, h / 2], [w - slant, h], [slant, h], [0, h / 2])] };
    case 'lean-right':
      return { paths: [polygon([slant, 0], [w, 0], [w - slant, h], [0, h])], insets: sides };
    case 'lean-left':
      return { paths: [polygon([0, 0], [w - slant, 0], [w, h], [slant, h])], insets: sides };
    case 'trapezoid':
      return { paths: [polygon([slant, 0], [w - slant, 0], [w, h], [0, h])], insets: sides };
    case 'inv-trapezoid':
      return { paths: [polygon([0, 0], [w, 0], [w - slant, h], [slant, h])], insets: sides };
  }
}
