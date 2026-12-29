import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, type Edge, type EdgeProps, type Position } from '@xyflow/react';
import type { Point } from '../core/workspace';

export type LabeledEdge = Edge<
  { label: string; labelColor?: string; labelOffset?: Point; sourceOffset: number; targetOffset: number },
  'smoothstep'
>;

/** Slides an endpoint along the side of the node it is attached to. */
function slide(x: number, y: number, side: Position, offset: number): Point {
  return side === 'top' || side === 'bottom' ? { x: x + offset, y } : { x, y: y + offset };
}

function SmoothStepEdge(props: EdgeProps<LabeledEdge>) {
  const { label = '', labelOffset = { x: 0, y: 0 }, sourceOffset = 0, targetOffset = 0 } = props.data ?? {};
  const source = slide(props.sourceX, props.sourceY, props.sourcePosition, sourceOffset);
  const target = slide(props.targetX, props.targetY, props.targetPosition, targetOffset);
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX: source.x,
    sourceY: source.y,
    sourcePosition: props.sourcePosition,
    targetX: target.x,
    targetY: target.y,
    targetPosition: props.targetPosition,
    borderRadius: 14,
  });
  return (
    <>
      <BaseEdge path={path} markerStart={props.markerStart} markerEnd={props.markerEnd} style={props.style} />
      {label && (
        <EdgeLabelRenderer>
          <div
            data-edge-label
            className="pointer-events-none absolute rounded-full bg-[var(--canvas)] px-2 text-center text-[15px] leading-5 whitespace-pre text-[var(--label)]"
            style={{
              color: props.data?.labelColor,
              transform: `translate(-50%, -50%) translate(${labelX + labelOffset.x}px, ${labelY + labelOffset.y}px)`,
            }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const edgeTypes = { smoothstep: SmoothStepEdge };
