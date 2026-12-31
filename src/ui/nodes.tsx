import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { CardContent } from '../core/cardText';
import { type CardLook, type Slot, type StyleName } from '../core/styles';
import { outline, type DrawnShape } from '../core/outline';
import type { MermaidLook, Shape } from '../core/shapes';
import type { HandleSide, Size } from '../core/workspace';
import { Icon } from './icons';
import { InlineText, type Editing, type FinishEdit } from './InlineText';
import { SHAPE_LAYOUT, ShapeOutline } from './shapes';

export type CardData = CardContent & {
  /** The kind of card, which decides what it contains. */
  base: StyleName;
  look: CardLook;
  shape: Shape;
  /** The card's measured size, once it is known. */
  box?: Size;
  size?: Partial<Size>;
  placed: boolean;
  /** Set while text on the card is being changed. */
  editing?: { part: Editing['part']; onFinish: FinishEdit };
};
export type CardNode = Node<CardData, 'card'>;
export type ContainerNode = Node<
  {
    title: string;
    look?: MermaidLook;
    isSelected: boolean;
    /** A card that is being dragged would go in here. */
    isTarget: boolean;
    /** Missing where groups can't be edited. */
    onPick?: () => void;
    /** Set while the title is being changed. */
    onFinish?: FinishEdit;
  },
  'container'
>;

const SIDES: [HandleSide, Position][] = [
  ['top', Position.Top],
  ['right', Position.Right],
  ['bottom', Position.Bottom],
  ['left', Position.Left],
];

/** Anchors for edges only. The canvas uses loose mode, so they work at both ends of an edge. */
function EdgeAnchors({
  insets,
  isConnectable = false,
}: {
  insets?: Partial<Record<HandleSide, number>>;
  isConnectable?: boolean;
}) {
  return SIDES.map(([id, position]) => (
    <Handle
      key={id}
      id={id}
      type="source"
      position={position}
      isConnectable={isConnectable}
      // The dot is drawn around the handle, because arrows end at the handle's own edge.
      className={`opacity-0 ${
        isConnectable
          ? 'cursor-crosshair! group-hover/card:opacity-100 after:absolute after:-inset-1 after:rounded-full after:border-2 after:border-[var(--canvas)] after:bg-sky-400'
          : ''
      }`}
      style={{ [id]: insets?.[id] }}
    />
  ));
}

const PADDING: Record<StyleName, string> = {
  plainCard: 'px-4 py-3',
  mainCard: 'px-3.5 py-3',
  pillCard: 'px-2 py-2.5',
  slotCard: 'px-3 py-3',
  accentCard: 'px-4 py-1',
};
const BODIES: Record<StyleName, (data: CardData) => ReactNode> = {
  plainCard: Heading,
  mainCard: Heading,
  pillCard: CacheBody,
  slotCard: SlotBody,
  accentCard: AccentBody,
};

function Card({ data, selected, isConnectable }: NodeProps<CardNode>) {
  const { look } = data;
  const { shape } = data;
  if (shape !== 'rect' && shape !== 'round') return <ShapedCard {...{ data, shape, selected, isConnectable }} />;
  const Body = BODIES[data.base];
  return (
    <div
      data-style={data.base}
      style={{
        width: data.size?.width,
        minHeight: data.size?.height,
        backgroundColor: look.fill,
        border: `${look.borderWidth}px ${look.borderStyle} ${look.border}`,
        borderRadius: look.radius,
        color: look.textColor,
      }}
      className={`group/card flex min-w-28 flex-col justify-center text-center text-[16px] leading-[21px] ${
        data.size?.width ? '' : 'max-w-96'
      } ${PADDING[data.base]} ${selected ? 'outline-2 outline-offset-3 outline-sky-400' : ''} ${data.placed ? '' : 'opacity-0'}`}
    >
      <EdgeAnchors isConnectable={isConnectable} />
      <Body {...data} />
    </div>
  );
}

/** A card in one of Mermaid's other shapes, drawn behind the text. */
interface ShapedProps {
  data: CardData;
  shape: DrawnShape;
  selected: boolean;
  isConnectable: boolean;
}
function ShapedCard({ data, shape, selected, isConnectable }: ShapedProps) {
  const { look, size, box } = data;
  const { padding, isRound } = SHAPE_LAYOUT[shape];
  const drawn = box && outline(shape, box);
  return (
    <div
      data-style={data.base}
      data-shape={shape}
      style={{ width: size?.width, minHeight: size?.height, padding, color: look.textColor }}
      className={`group/card relative flex flex-col justify-center text-center text-[16px] leading-[21px] ${isRound ? 'aspect-square' : 'min-w-28'} ${
        selected ? 'rounded-md outline-2 outline-offset-3 outline-sky-400' : ''
      } ${data.placed ? '' : 'opacity-0'}`}
    >
      {drawn && box && <ShapeOutline paths={drawn.paths} box={box} look={look} />}
      <EdgeAnchors insets={drawn?.insets} isConnectable={isConnectable} />
      <div className={`relative ${size?.width ? '' : 'max-w-44'}`}>
        <Heading {...data} />
      </div>
    </div>
  );
}

/** The title and subtitle as one text, like in the Mermaid label. */
function HeadingField({ title, subtitle, placed, editing }: CardData) {
  const text = subtitle ? `${title}\n${subtitle}` : title;
  return <InlineText label="Card text" multiline isShown={placed} value={text} onFinish={editing!.onFinish} />;
}

function Heading(data: CardData) {
  const { title, subtitle, look, pill, icon } = data;
  if (data.editing?.part === 'text') {
    return (
      <div className="text-[18px] leading-6 font-semibold" style={{ color: look.titleColor }}>
        <HeadingField {...data} />
      </div>
    );
  }
  return (
    <>
      <div data-title className="text-[18px] leading-6 font-semibold break-words" style={{ color: look.titleColor }}>
        {/* A pill has the icon instead. */}
        {icon !== 'none' && !pill && (
          <>
            <Icon name={icon} className="mr-2 inline size-5 align-[-0.2em]" />
            {/* Keeps the icon on the same line as the first word. */}
            {'\u2060'}
          </>
        )}
        {title}
      </div>
      {subtitle && <div className="mt-1 break-words whitespace-pre-line">{subtitle}</div>}
    </>
  );
}

function CacheBody(data: CardData) {
  return (
    <>
      <Heading {...data} />
      {data.pill && (
        <div
          data-part="pill"
          className="mx-auto mt-2 flex w-fit max-w-full items-center gap-2 rounded-full border px-2.5 py-1"
          style={{ backgroundColor: data.look.pillFill, borderColor: data.look.pillBorder, color: data.look.pillText }}
        >
          <Icon name={data.icon} />
          <span className="min-w-0 break-words">
            {data.editing?.part === 'pill' ? (
              <InlineText label="Pill text" value={data.pill} onFinish={data.editing.onFinish} />
            ) : (
              data.pill
            )}
          </span>
        </div>
      )}
    </>
  );
}

function AccentBody(data: CardData) {
  const { title, subtitle, icon, look } = data;
  if (data.editing?.part === 'text') return <Heading {...data} />;
  return (
    <>
      <div className="flex items-center justify-center gap-2.5 font-medium" style={{ color: look.titleColor }}>
        <Icon name={icon} />
        <span data-title className="min-w-0 break-words">
          {title}
        </span>
      </div>
      {subtitle && <div className="text-[15px] break-words whitespace-pre-line">{subtitle}</div>}
    </>
  );
}

function slotLook(state: Slot['state'], look: CardLook) {
  if (state === 'dashed') return { backgroundColor: look.slotFill, border: `1.5px dashed ${look.border}` };
  if (state === 'highlighted') return { backgroundColor: look.slotHighlight, border: `1px solid ${look.border}` };
  return { backgroundColor: look.slotFill, border: `1px solid ${look.slotBorder}` };
}

function SlotBody(data: CardData) {
  const { slots } = data;
  return (
    <>
      <Heading {...data} />
      {slots.length > 0 && (
        <div className="mt-2.5 flex gap-1.5">
          {slots.map((slot, i) => (
            <div
              key={i}
              data-slot={slot.state}
              data-part={i}
              style={{ flex: `${slot.weight} 1 0`, ...slotLook(slot.state, data.look) }}
              className="flex min-h-[43px] min-w-[52px] items-center justify-center rounded-[6px] px-1.5"
            >
              {data.editing?.part === i ? (
                <InlineText label={`Slot ${i + 1}`} value={slot.label} onFinish={data.editing.onFinish} />
              ) : (
                slot.label
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** Only the title reacts to the pointer, so the canvas can still be panned from inside a group. */
function SubgraphContainer({ data }: NodeProps<ContainerNode>) {
  const { onPick, onFinish } = data;
  return (
    <div
      className={`h-full w-full rounded-[14px] border border-[var(--arrow)] bg-[color-mix(in_srgb,var(--arrow)_14%,transparent)] ${
        data.isSelected || data.isTarget ? 'outline-2 outline-offset-2 outline-sky-400' : ''
      } ${data.isTarget ? 'outline-dashed' : ''}`}
      style={{
        backgroundColor: data.look?.fill,
        borderColor: data.look?.stroke,
        borderWidth: data.look?.strokeWidth,
        borderStyle: data.look?.isDashed ? 'dashed' : undefined,
      }}
    >
      <EdgeAnchors />
      <div
        className="pointer-events-auto w-fit max-w-full cursor-grab truncate rounded-[14px] px-4 pt-2.5 pb-1.5 text-xs font-medium text-[var(--label)] focus-visible:outline-2 focus-visible:outline-sky-400"
        style={{ color: data.look?.color }}
        {...(onPick &&
          !onFinish && {
            role: 'button',
            tabIndex: 0,
            'aria-label': `Group ${data.title}`,
            onClick: onPick,
            onKeyDown: (event: KeyboardEvent) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              onPick();
            },
          })}
      >
        {onFinish ? <InlineText label="Group title" value={data.title} onFinish={onFinish} /> : data.title}
      </div>
    </div>
  );
}

export const nodeTypes = { card: Card, container: SubgraphContainer };
