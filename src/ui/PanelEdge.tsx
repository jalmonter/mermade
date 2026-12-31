import type { KeyboardEvent, PointerEvent } from 'react';
import { PANEL_MAX, PANEL_MIN, type Panel } from './usePanel';

const STEP = 2;

/** The edge between the code and the diagram. Has to be inside the code panel. */
export function PanelEdge({ panel }: { panel: Panel }) {
  const { isBeside, size, resize } = panel;

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const page = event.currentTarget.closest('main')!.getBoundingClientRect();
    const share = isBeside ? (event.clientX - page.left) / page.width : (event.clientY - page.top) / page.height;
    resize(share * 100);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const [less, more] = isBeside ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    if (event.key !== less && event.key !== more) return;
    event.preventDefault();
    resize(size + (event.key === more ? STEP : -STEP));
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label="Resize the code panel"
      title="Drag to resize. Double-click to reset."
      aria-orientation={isBeside ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(size)}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={PANEL_MAX}
      onPointerDown={(event) => {
        if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={onPointerMove}
      onDoubleClick={() => resize()}
      onKeyDown={onKeyDown}
      // Otherwise a double-click selects text here, and the next drag moves that instead of the edge.
      className={`absolute z-20 touch-none select-none transition-colors hover:bg-accent/60 focus-visible:bg-accent focus-visible:outline-none active:bg-accent ${
        isBeside ? 'inset-y-0 -right-1 w-1.5 cursor-col-resize' : 'inset-x-0 -bottom-1 h-1.5 cursor-row-resize'
      }`}
    />
  );
}
