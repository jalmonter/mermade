import { ReactFlowProvider } from '@xyflow/react';
import { useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { applyEdit, applySize } from '../core/edits';
import { inspect } from '../core/inspect';
import { readBlock, readSharedStyles, writeBlock } from '../core/repo';
import { WorkspaceStore, type WorkspaceState } from '../core/store';
import type { PageMode } from '../core/styles';
import type { Layout } from '../core/workspace';
import { Canvas, type Selection } from '../ui/Canvas';
import { captureDiagram } from '../ui/files';
import type { PageApi } from './api';
import css from './page.css?inline';

/** Runs in a browser without a window. It draws a diagram like the editor does, so sizes come from real text. */

const NOTHING: Selection = { nodes: new Set(), edges: new Set() };
const PATIENCE = 10_000;

const style = document.createElement('style');
style.textContent = css;
document.head.append(style);
const host = document.createElement('div');
host.id = 'root';
document.body.append(host);
let crash: unknown;
const root = createRoot(host, { onUncaughtError: (error) => (crash = error) });

let current: { store: WorkspaceStore; saved: Layout } | undefined;

function Diagram({ store, mode }: { store: WorkspaceStore; mode: PageMode }) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const [selection, setSelection] = useState(NOTHING);
  return (
    <ReactFlowProvider>
      <Canvas mode={mode} store={store} state={state} selection={selection} onSelect={setSelection} embedded />
    </ReactFlowProvider>
  );
}

const cardElement = (id: string) => host.querySelector<HTMLElement>(`.react-flow__node[data-id=${CSS.escape(id)}]`);

/** Whether every card has its place, and the size that is known is the size on the page. */
const isSettled = ({ graph, layout, sizes }: WorkspaceState) =>
  graph!.nodes.every(({ id }) => {
    const [size, element] = [sizes.get(id), cardElement(id)];
    if (!size || !element || !layout.nodes.get(id)?.position) return false;
    return Math.abs(size.width - element.offsetWidth) <= 1 && Math.abs(size.height - element.offsetHeight) <= 1;
  });

async function settled(): Promise<WorkspaceStore> {
  if (!current) throw new Error('No diagram is open.');
  const { store } = current;
  const end = performance.now() + PATIENCE;
  // Two frames in a row, since a size is only reported after the page has been drawn.
  for (let calm = 0; calm < 2;) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (crash) throw crash;
    if (performance.now() > end) throw new Error('The diagram took too long to draw.');
    calm = isSettled(store.getState()) ? calm + 1 : 0;
  }
  return store;
}

/** Only titles that wrap have more than one, since a line break in the label starts the subtitle. */
function titleLines({ graph }: WorkspaceState): Map<string, number> {
  const lines = new Map<string, number>();
  for (const { id } of graph!.nodes) {
    const title = cardElement(id)?.querySelector<HTMLElement>('[data-title]');
    if (title) lines.set(id, Math.round(title.offsetHeight / parseFloat(getComputedStyle(title).lineHeight)));
  }
  return lines;
}

const api: PageApi = {
  async open({ block, styles, mode }) {
    const shared = readSharedStyles(styles);
    const store = new WorkspaceStore(readBlock(block, shared), shared);
    const [error] = store.getState().errors;
    if (error) throw new Error(`Line ${error.line}: ${error.message}`);
    current = { store, saved: readBlock(block, shared).layout };
    root.render(<Diagram key={store.id} store={store} mode={mode} />);
    await settled();
  },
  async inspect() {
    const state = (await settled()).getState();
    return inspect(state, { titleLines: titleLines(state), saved: current!.saved });
  },
  async block() {
    const { source, layout, shared } = (await settled()).getState();
    return writeBlock({ mermaid: source, layout }, shared);
  },
  async edit(edits) {
    const store = await settled();
    for (const [i, edit] of edits.entries()) {
      try {
        applySize(store, edit);
        await settled();
        applyEdit(store, edit);
      } catch (error) {
        throw new Error(`Edit ${i + 1}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    }
    current!.saved = store.getState().layout;
  },
  async tidy({ cards, direction }) {
    const store = await settled();
    const known = new Set(store.getState().graph!.nodes.map((n) => n.id));
    const missing = cards?.find((id) => !known.has(id));
    if (missing !== undefined) throw new Error(`There is no card "${missing}". There are ${[...known].join(', ')}.`);
    const result = store.arrange({ ids: cards && new Set(cards), direction });
    const problem = 'problem' in result ? result.problem : store.keepArrangement(result);
    if (problem) throw new Error(problem);
    current!.saved = store.getState().layout;
  },
  async capture(format, { scale = 2, maxSide = Infinity } = {}) {
    const state = (await settled()).getState();
    const { width, height } = inspect(state).size;
    const blob = await captureDiagram(format, Math.min(scale, maxSide / Math.max(width, height, 1)));
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error("The image couldn't be read."));
      reader.readAsDataURL(blob);
    });
  },
};
Object.assign(window, { mermade: api });
