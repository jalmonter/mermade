import { BaseEdge, EdgeLabelRenderer, type Edge, type EdgeProps } from '@xyflow/react';
import type { Line } from '../core/route';
import type { Point } from '../core/workspace';
import { InlineText, type FinishEdit } from './InlineText';

export type LabeledEdge = Edge<
  {
    label: string;
    labelColor?: string;
    line: Line;
    labelShift: Point;
    /** Missing where arrows can't be changed. */
    onPick?: () => void;
    onEdit?: () => void;
    /** Set while the label is being changed. */
    onFinish?: FinishEdit;
  },
  'smoothstep'
>;

function RoutedEdge(props: EdgeProps<LabeledEdge>) {
  if (!props.data) return null;
  const { label, line, labelShift, onPick, onEdit, onFinish } = props.data;
  const { path, middle } = line;
  return (
    <>
      <BaseEdge path={path} markerStart={props.markerStart} markerEnd={props.markerEnd} style={props.style} />
      {(label || onFinish) && (
        <EdgeLabelRenderer>
          <div
            data-edge-label
            // A selected arrow can be in front of its label, and then gets the click itself.
            onClick={onPick}
            onDoubleClick={onEdit}
            className={`${onPick ? 'nopan pointer-events-auto cursor-pointer' : 'pointer-events-none'} absolute rounded-full bg-[var(--canvas)] px-2 text-center text-[15px] leading-5 whitespace-pre text-[var(--label)] ${onFinish ? 'z-1001 outline-2 outline-sky-400' : ''}`}
            style={{
              color: props.data.labelColor,
              transform: `translate(-50%, -50%) translate(${middle.x + labelShift.x}px, ${middle.y + labelShift.y}px)`,
            }}
          >
            {onFinish ? <InlineText label="Arrow label" multiline value={label} onFinish={onFinish} /> : label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const edgeTypes = { smoothstep: RoutedEdge };
