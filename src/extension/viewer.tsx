import { ReactFlowProvider, useReactFlow, useViewportStore } from '@xyflow/react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { containerRects } from '../core/geometry';
import { readRepoLayout } from '../core/repo';
import { WorkspaceStore, type WorkspaceState } from '../core/store';
import type { Rect } from '../core/workspace';
import { usePageMode } from '../ui/usePageMode';
import type { PageMode } from '../core/styles';
import { Canvas, type Selection } from '../ui/Canvas';
import css from './viewer.css?inline';

const NOTHING: Selection = { nodes: new Set(), edges: new Set() };
const MARGIN = 32;
/** Leaves room for the zoom buttons. */
const LEFT_MARGIN = 60;
/** Leaves room for the buttons. */
const TOP_MARGIN = 52;
const MIN_HEIGHT = 160;
const MAX_HEIGHT = 720;
const BUTTON = 'cursor-pointer rounded border px-2 py-1 text-xs';
const BUTTON_COLORS: Record<PageMode, string> = {
  light: 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100',
  dark: 'border-slate-600 bg-[#0b0d12] text-slate-200 hover:bg-slate-800',
};

export interface Options {
  source: string;
  /** Without one, every card is placed automatically. */
  layout?: string;
  styles?: string;
  name: string;
  /** Adds a button for switching to the page's own drawing. */
  onShowOriginal?: (visible: boolean) => void;
  onCrash: (error: unknown) => void;
}

/** Draws a diagram inside `host`, isolated from the page's styles. Throws if the diagram or its files aren't valid. */
export function mount(host: HTMLElement, options: Options): () => void {
  const layout = readRepoLayout(options.name, options.layout, options.styles);
  const open = () => new WorkspaceStore({ mermaid: options.source, layout });
  const [error] = open().getState().errors;
  if (error) throw new Error(`line ${error.line}: ${error.message}`);

  registerProperties();
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = css;
  const container = document.createElement('div');
  shadow.append(style, container);
  const root = createRoot(container, { onUncaughtError: options.onCrash });
  root.render(<Viewer open={open} name={options.name} onShowOriginal={options.onShowOriginal} />);
  return () => root.unmount();
}

/** Browsers ignore `@property` inside a shadow root, and Tailwind's borders and outlines need it. */
function registerProperties() {
  const id = 'mermade-properties';
  if (document.getElementById(id)) return;
  const style = document.createElement('style');
  style.id = id;
  style.textContent = (css.match(/@property\s+--tw-[^{]+\{[^}]*\}/g) ?? []).join('\n');
  document.head.append(style);
}

interface ViewerProps {
  open: () => WorkspaceStore;
  name: string;
  onShowOriginal?: (visible: boolean) => void;
}

function Viewer({ open, name, onShowOriginal }: ViewerProps) {
  // Changes live only in this store, so opening a new one puts everything back.
  const [{ store, version }, setCurrent] = useState(() => ({ store: open(), version: 0 }));
  const mode = usePageMode();
  const button = `${BUTTON} ${BUTTON_COLORS[mode]}`;
  const [original, setOriginal] = useState(false);
  const toggle = () => {
    setOriginal(!original);
    onShowOriginal?.(!original);
  };
  return (
    <div role="group" aria-label={`Diagram ${name}`} className="relative">
      {!original && <Diagram key={version} store={store} mode={mode} />}
      <div className={`flex justify-end gap-1.5 ${original ? 'pb-2' : 'absolute top-2 right-2 z-10'}`}>
        {!original && (
          <button type="button" className={button} onClick={() => setCurrent({ store: open(), version: version + 1 })}>
            Reset
          </button>
        )}
        {onShowOriginal && (
          <button type="button" className={button} onClick={toggle}>
            {original ? 'Show Mermade version' : "Show GitHub's version"}
          </button>
        )}
      </div>
    </div>
  );
}

function Diagram({ store, mode }: { store: WorkspaceStore; mode: PageMode }) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const [selection, setSelection] = useState(NOTHING);
  const frame = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();

  // Sized once, when every card has been measured and placed, so the page doesn't jump during a drag.
  const bounds = height === undefined ? diagramBounds(state) : undefined;
  useEffect(() => {
    if (!bounds) return;
    const scale = Math.min(1, (frame.current!.clientWidth - LEFT_MARGIN - MARGIN) / bounds.width);
    setHeight(Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, bounds.height * scale + TOP_MARGIN + MARGIN))));
  }, [bounds]);

  // The frame's line is an outline, because a border would make the canvas smaller than `height`.
  return (
    <div
      ref={frame}
      className={`overflow-hidden rounded-md ${mode === 'light' ? 'outline -outline-offset-1 outline-slate-200' : ''}`}
      style={{ height: height ?? MIN_HEIGHT }}
    >
      <ReactFlowProvider>
        <Canvas mode={mode} store={store} state={state} selection={selection} onSelect={setSelection} embedded />
        {height !== undefined && <FitToFrame height={height} />}
      </ReactFlowProvider>
    </div>
  );
}

/** Fits the diagram when its frame first gets its size, and whenever the page's width changes. */
function FitToFrame({ height }: { height: number }) {
  const { fitView } = useReactFlow();
  const width = useViewportStore((s) => s.width);
  const ready = useViewportStore((s) => Math.abs(s.height - height) < 1);
  useEffect(() => {
    if (ready && width > 0)
      void fitView({
        padding: { top: `${TOP_MARGIN}px`, left: `${LEFT_MARGIN}px`, right: `${MARGIN}px`, bottom: `${MARGIN}px` },
        maxZoom: 1,
      });
  }, [ready, width, fitView]);
  return null;
}

function diagramBounds({ graph, layout, sizes }: WorkspaceState): Rect | undefined {
  if (!graph || graph.nodes.length === 0) return undefined;
  const rects = new Map<string, Rect>();
  for (const { id } of graph.nodes) {
    const position = layout.nodes.get(id)?.position;
    const size = sizes.get(id);
    if (!position || !size) return undefined;
    rects.set(id, { ...position, ...size });
  }
  const all = [...rects.values(), ...containerRects(graph, rects).map((c) => c.rect)];
  const x = Math.min(...all.map((r) => r.x));
  const y = Math.min(...all.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...all.map((r) => r.x + r.width)) - x,
    height: Math.max(...all.map((r) => r.y + r.height)) - y,
  };
}
