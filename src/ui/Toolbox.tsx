import { Panel, useReactFlow } from '@xyflow/react';
import { useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { outline } from '../core/outline';
import type { Shape } from '../core/shapes';
import type { NewCard } from '../core/store';
import { baseOf, isStyle, pageLook, STYLES, type CardLook, type PageMode, type StyleName, type Styling } from '../core/styles';
import type { Point } from '../core/workspace';
import { GlyphIcon } from './controls';
import { STYLE_NAMES } from './StyleEditor';

const SAVED = 'mermade:toolbox';
/** How far the pointer moves before a click becomes a drag. */
const DRAG_START = 5;

interface Tool extends NewCard {
  name: string;
}
const card = (name: string, style: string, base: StyleName): Tool => {
  const extra = base === 'pillCard' ? '\n[Cache]' : base === 'slotCard' ? '\n[One] [Two]' : '';
  return { name, prefix: 'card', label: `Card${extra}`, style };
};
const SHAPES: Tool[] = (
  [
    ['Step', 'rect'],
    ['Event', 'round'],
    ['Start or end', 'stadium', 'Start', 'terminal'],
    ['Decision', 'diamond', 'Decision?'],
    ['Database', 'cylinder'],
    ['Input or output', 'lean-right', 'Data'],
    ['Process', 'subroutine'],
    ['Hexagon', 'hexagon'],
    ['Circle', 'circle'],
  ] as [string, Shape, string?, string?][]
).map(([name, shape, label = name, prefix = label.toLowerCase().replace('?', '')]) => ({ name, shape, label, prefix }));

export type AddCard = (card: NewCard, center: Point, isFree?: boolean) => void;

/** A card that is being dragged from the toolbox. */
export interface CardPreview {
  card: NewCard;
  center: Point;
}

interface Props {
  styling: Styling;
  mode: PageMode;
  onAdd: AddCard;
  onPreview: (preview: CardPreview | undefined) => void;
}

/** Cards to drag onto the canvas, or to click. */
export function Toolbox({ styling, mode, onAdd, onPreview }: Props) {
  const { screenToFlowPosition } = useReactFlow();
  const [isOpen, setIsOpen] = useState(readOpen);
  /** Only while it isn't over the canvas, which shows the card itself. */
  const [dragged, setDragged] = useState<{ tool: Tool; at: Point }>();
  /** The browser also reports a click at the end of a drag. */
  const wasDragged = useRef(false);
  const custom = [...(styling.styles?.keys() ?? [])].filter((name) => !isStyle(name));
  const cards = [
    ...STYLES.map((style) => card(STYLE_NAMES[style], style, style)),
    ...custom.map((name) => card(name, name, baseOf(name, styling.styles))),
  ];

  const toggle = () => {
    setIsOpen(!isOpen);
    try {
      localStorage.setItem(SAVED, isOpen ? 'closed' : 'open');
    } catch {
      // It still applies until the page closes.
    }
  };
  const addInView = (tool: Tool, button: HTMLElement) => {
    const { left, top, width, height } = button.closest('.react-flow')!.getBoundingClientRect();
    onAdd(tool, screenToFlowPosition({ x: left + width / 2, y: top + height / 2 }, { snapToGrid: false }), true);
  };
  const startDrag = (tool: Tool, event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const { currentTarget: button, pointerId, clientX, clientY } = event;
    const canvas = button.closest('.react-flow')!;
    // Keeps the events coming when the pointer leaves the page, such as VS Code's editor.
    button.setPointerCapture(pointerId);
    let at: Point = { x: clientX, y: clientY };
    wasDragged.current = false;
    const listeners = new AbortController();
    /** Where a card dropped now would go, if it is over the canvas. */
    const spot = () => {
      const target = document.elementFromPoint(at.x, at.y);
      const isOnCanvas = canvas.contains(target) && !target!.closest('[data-toolbox]');
      return isOnCanvas ? screenToFlowPosition(at, { snapToGrid: false }) : undefined;
    };
    const finish = (isDrop: boolean) => {
      listeners.abort();
      setDragged(undefined);
      onPreview(undefined);
      const center = isDrop && wasDragged.current ? spot() : undefined;
      if (center) onAdd(tool, center);
    };
    const listen = <K extends keyof WindowEventMap>(type: K, listener: (event: WindowEventMap[K]) => void) =>
      window.addEventListener(type, listener, { signal: listeners.signal });
    listen('pointermove', (move) => {
      if (move.pointerId !== pointerId) return;
      // The button was let go somewhere that didn't report it.
      if (move.buttons === 0) return finish(true);
      at = { x: move.clientX, y: move.clientY };
      if (!wasDragged.current && Math.hypot(at.x - clientX, at.y - clientY) < DRAG_START) return;
      wasDragged.current = true;
      const center = spot();
      onPreview(center && { card: tool, center });
      setDragged(center ? undefined : { tool, at });
    });
    listen('pointerup', (up) => {
      if (up.pointerId !== pointerId) return;
      at = { x: up.clientX, y: up.clientY };
      finish(true);
    });
    // The system can end a drag in other ways. The card still goes where it was shown.
    for (const type of ['pointercancel', 'lostpointercapture'] as const) {
      listen(type, (end) => end.pointerId === pointerId && finish(true));
    }
    listen('keydown', (key) => key.key === 'Escape' && finish(false));
    // After the click that the browser reports at the end of a drag.
    window.addEventListener('pointerup', () => setTimeout(() => (wasDragged.current = false)), { once: true });
  };
  const section = (title: string, tools: Tool[]) => (
    <div role="group" aria-label={title}>
      <h3 className="px-1 pt-1.5 pb-1 text-[11px] text-muted">{title}</h3>
      <div className="grid grid-cols-3 gap-0.5">
        {tools.map((tool) => (
          <button
            key={tool.name}
            type="button"
            title={tool.name}
            aria-label={`Add ${tool.name}`}
            onPointerDown={(event) => startDrag(tool, event)}
            onDragStart={(event) => event.preventDefault()}
            onClick={(event) => !wasDragged.current && addInView(tool, event.currentTarget)}
            className="flex h-8.5 w-10 cursor-grab touch-none select-none items-center justify-center rounded text-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-link active:cursor-grabbing"
          >
            <Picture tool={tool} styling={styling} mode={mode} />
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <Panel position="top-left">
      <div
        data-toolbox
        role="region"
        aria-label="Toolbox"
        className="flex max-h-[calc(100cqh-9.5rem)] min-h-8 flex-col rounded-lg border border-line bg-raised p-1 shadow-lg"
      >
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={toggle}
          className="flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded px-1.5 text-xs font-medium text-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-link"
        >
          <GlyphIcon name="add" className="size-3.5" />
          <span className="flex-1 text-left">Add</span>
          <GlyphIcon name="chevron" className={`size-3 text-muted ${isOpen ? 'rotate-180' : ''}`} />
        </button>
        {isOpen && (
          <div className="min-h-0 overflow-y-auto">
            {section('Cards', cards)}
            {section('Shapes', SHAPES)}
          </div>
        )}
      </div>
      {dragged &&
        createPortal(
          <div
            aria-hidden
            className="pointer-events-none fixed z-50 -translate-1/2 scale-150 opacity-90"
            style={{ left: dragged.at.x, top: dragged.at.y }}
          >
            <Picture tool={dragged.tool} styling={styling} mode={mode} />
          </div>,
          document.body,
        )}
    </Panel>
  );
}

/** Open to start with, unless it would cover much of a small canvas. */
function readOpen(): boolean {
  try {
    const saved = localStorage.getItem(SAVED);
    if (saved) return saved === 'open';
  } catch {
    // Use the default.
  }
  return window.innerWidth >= 768 && window.innerHeight >= 640;
}

function Picture({ tool: { shape, style }, styling, mode }: { tool: Tool; styling: Styling; mode: PageMode }) {
  const box = shape === 'circle' ? { width: 72, height: 72 } : { width: 104, height: 68 };
  if (shape) {
    const paths =
      shape === 'rect' || shape === 'round'
        ? [roundedRect(box.width, box.height, shape === 'round' ? 20 : 4)]
        : outline(shape, box).paths;
    return (
      <svg viewBox="-4 -4 112 76" className="h-5 w-7.5" fill="none" stroke="currentColor" strokeWidth="6" aria-hidden>
        <g transform={`translate(${(104 - box.width) / 2} ${(68 - box.height) / 2})`}>
          {paths.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
      </svg>
    );
  }
  const look = pageLook(style!, styling, mode);
  return (
    <svg viewBox="-4 -4 112 76" className="h-5 w-7.5" aria-hidden>
      <path
        d={roundedRect(104, 68, Math.min(look.radius * 1.4, 34))}
        fill={look.fill}
        stroke={look.borderStyle === 'none' ? 'none' : look.border}
        strokeWidth="6"
        strokeDasharray={look.borderStyle === 'dashed' ? '14 8' : undefined}
      />
      <CardParts base={baseOf(style!, styling.styles)} look={look} />
    </svg>
  );
}

function CardParts({ base, look }: { base: StyleName; look: CardLook }) {
  const line = (y: number, width: number, color: string) => (
    <path d={`M${52 - width / 2} ${y}h${width}`} stroke={color} strokeWidth="7" strokeLinecap="round" />
  );
  if (base === 'pillCard') {
    return (
      <>
        {line(20, 44, look.titleColor)}
        <rect x="22" y="36" width="60" height="18" rx="9" fill={look.pillFill} stroke={look.pillBorder} strokeWidth="4" />
      </>
    );
  }
  if (base === 'slotCard') {
    return (
      <>
        {line(18, 44, look.titleColor)}
        <rect x="14" y="34" width="34" height="20" rx="4" fill={look.slotFill} stroke={look.slotBorder} strokeWidth="4" />
        <rect x="56" y="34" width="34" height="20" rx="4" fill={look.slotHighlight} stroke={look.border} strokeWidth="4" />
      </>
    );
  }
  return (
    <>
      {line(26, base === 'accentCard' ? 34 : 48, look.titleColor)}
      {line(43, base === 'accentCard' ? 50 : 64, `color-mix(in srgb, ${look.textColor} 45%, transparent)`)}
    </>
  );
}

const roundedRect = (w: number, h: number, r: number) =>
  `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
