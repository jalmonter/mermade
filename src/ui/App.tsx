import { ReactFlowProvider } from '@xyflow/react';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import type { Arrangement } from '../core/arrange';
import { importFile } from '../core/files';
import { LONG_LINK, makeLink, WEB_EDITOR } from '../core/link';
import { starterWorkspace } from '../core/starter';
import type { Direction, SourceError } from '../core/parse';
import type { WorkspaceState, WorkspaceStore } from '../core/store';
import { newLayout, serializeLayout, serializeWorkspace, type Workspace } from '../core/workspace';
import { Canvas, type Selection } from './Canvas';
import { classicFile } from './classicPicture';
import { ClassicView } from './ClassicView';
import { Editor } from './Editor';
import type { Editing } from './InlineText';
import { Inspector } from './Inspector';
import { captureDiagram, copy, download } from './files';
import { PanelEdge } from './PanelEdge';
import { usePanel } from './usePanel';
import { usePageMode } from './usePageMode';
import type { PageMode } from '../core/styles';
import { Toolbar, type ExportFormat, type RepositoryBar, type ViewMode } from './Toolbar';
import { useAutosave } from './useAutosave';
import { LAYOUT_VIEW, STYLES_VIEW, useLayoutCode } from './useLayoutCode';

type Tab = 'mermaid' | 'layout' | 'styles';
const TABS: [Tab, string][] = [
  ['mermaid', 'Mermaid'],
  ['layout', 'Layout'],
  ['styles', 'Styles'],
];
const NEWS_TIME = 5000;
const NO_ERRORS: SourceError[] = [];
const NOTHING: Selection = { nodes: new Set(), edges: new Set() };
const isFrom = ({ from }: Arrangement, { source, layout }: WorkspaceState) =>
  from.source === source && from.nodes === layout.nodes && from.edges === layout.edges;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

interface AppProps {
  store: WorkspaceStore;
  loadProblem?: string;
  /** Something good to know, shown for a moment. */
  loadNews?: string;
  /** The reader's own diagram, if the open one, with this ID, came from a link. */
  findOwnDiagram?: (openId: string) => Workspace | undefined;
  /** Shown in place of the title when the diagram belongs to a repository, which then does the saving. */
  repositoryBar?: RepositoryBar;
}

export function App({ store, loadProblem, loadNews, findOwnDiagram, repositoryBar }: AppProps) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const saveProblem = useAutosave(store, !repositoryBar);
  const [problem, setProblem] = useState(loadProblem);
  const [news, setNews] = useState(loadNews);
  useEffect(() => {
    if (news === undefined) return;
    const timer = setTimeout(() => setNews(undefined), NEWS_TIME);
    return () => clearTimeout(timer);
  }, [news]);
  const [selection, setSelection] = useState(NOTHING);
  const [editing, setEditing] = useState<Editing>();
  const [arrangement, setArrangement] = useState<Arrangement>();
  const [view, setView] = useState<ViewMode>('interactive');
  const pageMode = usePageMode();
  const [chosenMode, setMode] = useState<PageMode>();
  const mode = chosenMode ?? pageMode;
  const panel = usePanel();
  const [tab, setTab] = useState<Tab>('mermaid');
  const layoutCode = useLayoutCode(store, state, LAYOUT_VIEW);
  const stylesCode = useLayoutCode(store, state, STYLES_VIEW);
  const code = tab === 'styles' ? stylesCode : layoutCode;
  const { discardInvalid } = code;
  // Layout text that couldn't be applied isn't in the history yet, so undo removes it first.
  const undo = useCallback(() => {
    if (tab === 'mermaid' || !discardInvalid()) store.undo();
  }, [store, tab, discardInvalid]);
  const [error] = state.errors;
  const codeErrors = useMemo(() => (code.error ? [code.error] : NO_ERRORS), [code.error]);
  const unapplied = (
    [
      ['Layout', layoutCode.error],
      ['Styles', stylesCode.error],
    ] as const
  ).filter(([, e]) => e);
  const ignored = state.graph?.ignored ?? [];
  const nodes = state.graph?.nodes.filter((n) => selection.nodes.has(n.id)) ?? [];
  const edges = state.graph?.edges.filter((e) => selection.edges.has(e.id)) ?? [];
  const group = state.graph?.subgraphs.find((s) => s.id === selection.group);
  const inspected = group ?? (nodes.length + edges.length === 1 ? (nodes[0] ?? edges[0]) : undefined);
  const kind = group ? 'group' : nodes.length > 0 ? 'card' : 'arrow';

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      // Inspector fields keep the browser's undo while they are being typed in.
      const { target } = event;
      if (
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLInputElement && !['color', 'radio'].includes(target.type))
      )
        return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && !(key === 'y' && event.ctrlKey)) return;
      event.preventDefault();
      event.stopPropagation();
      if (key === 'y' || event.shiftKey) store.redo();
      else undo();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [store, undo]);

  // Any other change to the diagram means that the arrangement no longer fits.
  if (arrangement && !isFrom(arrangement, state)) setArrangement(undefined);
  const shown = useMemo(
    () => (arrangement ? { ...state, layout: { ...state.layout, nodes: arrangement.nodes, edges: arrangement.edges } } : state),
    [state, arrangement],
  );
  const arrange = useCallback(
    (options: { ids?: ReadonlySet<string>; direction?: Direction }) => {
      const result = store.arrange(options);
      setProblem('problem' in result ? result.problem : undefined);
      if ('problem' in result) return;
      setEditing(undefined);
      setArrangement(result);
    },
    [store],
  );
  const finishArranging = useCallback(
    (isKept: boolean) => {
      setArrangement(undefined);
      if (isKept && arrangement) setProblem(store.keepArrangement(arrangement));
    },
    [store, arrangement],
  );

  const onAdded = useCallback((id: string, kind: 'card' | 'group') => {
    // Its title is ready to be typed.
    setEditing({ kind, id, part: 'text' });
    setSelection(kind === 'group' ? { ...NOTHING, group: id } : { ...NOTHING, nodes: new Set([id]) });
  }, []);

  const workspace = { mermaid: state.source, layout: state.layout };

  const onImport = async (file: File) => {
    try {
      const text = await file.text();
      // Read the state again: it may have changed while the file was loading.
      const { source, layout } = store.getState();
      store.replaceContent(importFile(file.name, text, { mermaid: source, layout }));
      setSelection(NOTHING);
      setProblem(undefined);
    } catch (error) {
      setProblem(`Couldn't import ${file.name}, so your diagram is unchanged. ${messageOf(error)}`);
    }
  };

  const capture = (format: 'png' | 'svg') => {
    // Take the selection outline off first, so it isn't part of the image.
    flushSync(() => {
      setSelection(NOTHING);
      setArrangement(undefined);
    });
    return captureDiagram(format);
  };

  const onCopy = async (what: 'link' | 'image') => {
    try {
      let length = 0;
      if (what === 'image') {
        // Large diagrams take a moment.
        setNews('Copying the image…');
        await copy('image/png', view === 'classic' ? classicFile(state.source, 'png') : capture('png'));
      } else {
        const link = makeLink(repositoryBar ? WEB_EDITOR : location.href, workspace);
        const asBlob = async () => new Blob([await link], { type: 'text/plain' });
        await copy('text/plain', asBlob());
        ({ length } = await link);
      }
      setProblem(undefined);
      if (what === 'image') setNews('Image copied.');
      else if (length <= LONG_LINK) setNews('Link copied. Anyone who has it can see this diagram.');
      else setNews(`Link copied. It has ${length.toLocaleString()} characters, which some apps cut off.`);
    } catch (error) {
      setNews(undefined);
      setProblem(`Couldn't copy the ${what}. ${messageOf(error)}`);
    }
  };

  const { diagramId } = state.layout;
  const canGoBack = useMemo(() => findOwnDiagram?.(diagramId) !== undefined, [findOwnDiagram, diagramId]);
  const goBack = () => {
    // Read it again, because it may have changed in another tab.
    const own = findOwnDiagram?.(diagramId);
    if (!own) return;
    setSelection(NOTHING);
    store.replaceContent(own);
  };

  const onExport = async (format: ExportFormat) => {
    try {
      if (format === 'workspace') download('diagram.mermade.json', serializeWorkspace(workspace), 'application/json');
      else if (format === 'layout') download('diagram.layout.json', serializeLayout(state.layout), 'application/json');
      else if (format === 'mermaid') download('diagram.mmd', state.source);
      else if (view === 'classic') download(`diagram.${format}`, await classicFile(state.source, format));
      else download(`diagram.${format}`, await capture(format));
      setProblem(undefined);
    } catch (error) {
      setProblem(`Couldn't export the diagram. ${messageOf(error)}`);
    }
  };

  const messages = (
    <div role="status">
      {unapplied.map(([name, e]) => (
        <p
          key={name}
          data-testid="layout-error"
          className="border-t border-danger-line bg-danger px-4 py-2 text-sm text-danger-ink"
        >
          {name} not applied. {e!.line > 0 && `Line ${e!.line}: `}
          {e!.message}
        </p>
      ))}
      {error && (
        <p data-testid="syntax-error" className="border-t border-danger-line bg-danger px-4 py-2 text-sm text-danger-ink">
          Line {error.line}, column {error.column}: {error.message}
        </p>
      )}
      {!error && view === 'interactive' && ignored.length > 0 && (
        <p data-testid="ignored-syntax" className="border-t border-line-soft px-4 py-2 text-xs text-muted">
          Kept in the source, but not drawn: {ignored.join(', ').replaceAll('`', '')}.
        </p>
      )}
    </div>
  );
  const inspector = inspected && (
    <Inspector
      key={`${kind}:${inspected.id}`}
      store={store}
      state={state}
      node={nodes[0]}
      edge={edges[0]}
      group={group}
      onGroup={(id) => setSelection({ ...NOTHING, group: id })}
      onNewGroup={(id) => onAdded(id, 'group')}
      onRemoved={() => setSelection(NOTHING)}
    />
  );

  return (
    <div className="flex h-full flex-col bg-surface text-ink">
      {saveProblem && (
        <Notice action="Download a copy" onAction={() => onExport('workspace')}>
          Your changes aren't being saved in this browser. {saveProblem}
        </Notice>
      )}
      {problem && (
        <Notice action="Dismiss" onAction={() => setProblem(undefined)}>
          {problem}
        </Notice>
      )}
      <Toolbar
        store={store}
        state={state}
        repositoryBar={repositoryBar}
        panel={panel}
        view={view}
        mode={mode}
        onModeChange={setMode}
        onViewChange={(next) => {
          setSelection(NOTHING);
          setEditing(undefined);
          setArrangement(undefined);
          setView(next);
        }}
        direction={arrangement?.direction ?? state.graph?.direction}
        onArrange={(direction = arrangement?.direction) => {
          // Back to how it is now.
          if (direction && direction === state.graph?.direction) setArrangement(undefined);
          else arrange({ direction });
        }}
        onNew={() => {
          setSelection(NOTHING);
          store.replaceContent({ mermaid: 'flowchart LR\n', layout: newLayout() });
        }}
        onOpenExample={() => store.replaceContent(starterWorkspace())}
        onImport={onImport}
        onExport={onExport}
        onCopy={onCopy}
        onBack={canGoBack ? goBack : undefined}
      />
      <main
        className={`grid min-h-0 flex-1 ${
          panel.isHidden
            ? ''
            : 'grid-rows-[clamp(6rem,var(--panel),100%-6rem)_minmax(0,1fr)] md:grid-cols-[clamp(12rem,var(--panel),100%-12rem)_minmax(0,1fr)] md:grid-rows-1'
        }`}
        style={{ '--panel': `${panel.size}%` } as CSSProperties}
      >
        {!panel.isHidden && (
          <section
            aria-label="Source"
            className="relative flex min-h-0 min-w-0 flex-col border-b border-line-soft md:border-r md:border-b-0"
          >
            <div role="tablist" aria-label="Source" className="flex gap-1 border-b border-line-soft bg-surface px-3 pt-2">
              {TABS.map(([id, name]) => (
                <button
                  key={id}
                  id={`tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  aria-controls="source-panel"
                  onClick={() => setTab(id)}
                  className="cursor-pointer border-b-2 border-transparent px-2.5 pb-1.5 text-xs text-muted hover:text-ink aria-selected:border-accent aria-selected:text-ink"
                >
                  {name}
                </button>
              ))}
            </div>
            <div id="source-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="min-h-0 flex-1">
              {tab === 'mermaid' ? (
                <Editor
                  key="mermaid"
                  label="Mermaid source editor"
                  language="mermaid"
                  value={state.source}
                  errors={state.errors}
                  onChange={store.setSource}
                  onUndo={undo}
                  onRedo={store.redo}
                />
              ) : (
                <Editor
                  key={tab}
                  label={tab === 'styles' ? 'Styles editor' : 'Layout editor'}
                  language="json"
                  value={code.text}
                  errors={codeErrors}
                  onChange={code.onChange}
                  onUndo={undo}
                  onRedo={store.redo}
                />
              )}
            </div>
            {messages}
            {inspector}
            <PanelEdge panel={panel} />
          </section>
        )}
        <section aria-label="Diagram" className="relative min-h-0 min-w-0">
          {/* Stays mounted under the classic view, so new nodes are still measured and placed. */}
          <div className="h-full" inert={view === 'classic'}>
            <ReactFlowProvider>
              <Canvas
                mode={mode}
                store={store}
                state={shown}
                selection={selection}
                arrangement={arrangement}
                onArrange={arrange}
                onArranged={finishArranging}
                onSelect={setSelection}
                editing={editing}
                onEdit={setEditing}
                onAdded={onAdded}
                onProblem={setProblem}
              />
            </ReactFlowProvider>
          </div>
          {view === 'classic' && (
            <ReactFlowProvider>
              <ClassicView state={state} />
            </ReactFlowProvider>
          )}
          <p
            role="status"
            data-testid="news"
            className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-4"
          >
            {news && <span className="rounded-lg border border-line bg-raised px-3 py-2 text-xs text-ink shadow-lg">{news}</span>}
          </p>
          {panel.isHidden && (
            <>
              {/* Over the diagram, so that selecting a card doesn't move it. */}
              {inspector && (
                <div className="absolute inset-x-3 bottom-3 z-10 flex max-h-1/2 flex-col overflow-hidden rounded-lg border border-line shadow-xl [&>aside]:max-h-none [&>aside]:border-0 md:top-3 md:bottom-auto md:left-auto md:max-h-[calc(100%-1.5rem)] md:w-96">
                  {inspector}
                </div>
              )}
              <div className="absolute inset-x-0 top-0 bg-surface">{messages}</div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}

function Notice({ children, action, onAction }: { children: React.ReactNode; action: string; onAction: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-center gap-4 border-b border-warning-line bg-warning px-4 py-2 text-sm text-warning-ink"
    >
      <p className="flex-1">{children}</p>
      <button
        type="button"
        onClick={onAction}
        className="cursor-pointer rounded border border-warning-line px-2 py-1 hover:bg-warning-hover"
      >
        {action}
      </button>
    </div>
  );
}
