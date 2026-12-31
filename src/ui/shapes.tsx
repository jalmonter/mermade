import type { DrawnShape } from '../core/outline';
import type { CardLook } from '../core/styles';
import type { Size } from '../core/workspace';

/** Padding leaves room for the text inside the shape. */
export const SHAPE_LAYOUT: Record<DrawnShape, { padding: string; isRound?: boolean }> = {
  stadium: { padding: '12px 28px' },
  subroutine: { padding: '12px 24px' },
  cylinder: { padding: '28px 20px 18px' },
  circle: { padding: '22px', isRound: true },
  doublecircle: { padding: '28px', isRound: true },
  flag: { padding: '12px 18px 12px 34px' },
  diamond: { padding: '42px 54px' },
  hexagon: { padding: '14px 34px' },
  'lean-right': { padding: '12px 34px' },
  'lean-left': { padding: '12px 34px' },
  trapezoid: { padding: '12px 34px' },
  'inv-trapezoid': { padding: '12px 34px' },
};

export function ShapeOutline({ paths, box, look }: { paths: string[]; box: Size; look: CardLook }) {
  return (
    <svg aria-hidden width={box.width} height={box.height} className="absolute inset-0 overflow-visible">
      {paths.map((path, i) => (
        <path
          key={i}
          d={path}
          style={{
            fill: i === 0 ? look.fill : 'none',
            stroke: look.borderStyle === 'none' ? 'none' : look.border,
            strokeWidth: look.borderWidth,
            strokeDasharray: look.borderStyle === 'dashed' ? '5 4' : undefined,
            strokeLinejoin: 'round',
          }}
        />
      ))}
    </svg>
  );
}
