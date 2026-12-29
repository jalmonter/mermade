import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { diagramName, layoutFile, NAME_RULE, readRepoLayout, readSharedStyles, stylesFile, withName } from '../core/repo';
import { WorkspaceStore, type WorkspaceState } from '../core/store';
import { App } from './App';
import { GlyphIcon } from './controls';
import type { DiagramFiles, DiagramRef, OpenedDiagram, SavedDiagram, SaveRequest } from '../repository/api';

export interface Backend {
  open: (diagram: DiagramRef) => Promise<OpenedDiagram>;
  save: (request: SaveRequest) => Promise<SavedDiagram>;
  confirm: (question: string) => Promise<boolean>;
}
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

interface Props {
  diagram: DiagramRef;
  backend: Backend;
  /** Called with what a save would write, or nothing when there are no unsaved changes. */
  onDraftChange: (draft?: SaveRequest) => void;
  backHref?: string;
  /** Opens the Markdown file, where that is possible. */
  onShowSource?: () => void;
}

export function DiagramEditor({ diagram, backend, onDraftChange, backHref, onShowSource }: Props) {
  const [opened, setOpened] = useState<{ files: OpenedDiagram; store: WorkspaceStore }>();
  const [problem, setProblem] = useState<string>();
  const { file, index } = diagram;
  const load = useCallback(async () => {
    try {
      const files = await backend.open({ file, index });
      const name = diagramName(files.source) ?? files.suggestedName;
      const layout = readRepoLayout(name, files.layout, files.styles);
      setOpened({ files, store: new WorkspaceStore({ mermaid: files.source, layout }, readSharedStyles(files.styles)) });
      setProblem(undefined);
    } catch (error) {
      setProblem(messageOf(error));
    }
  }, [backend, file, index]);
  useEffect(() => void load(), [load]);

  if (opened) {
    const { files, store } = opened;
    return (
      <Editing
        key={store.id}
        files={files}
        store={store}
        onReload={load}
        {...{ backend, onDraftChange, backHref, onShowSource }}
      />
    );
  }
  return (
    <main className="min-h-full bg-surface px-6 py-10 text-sm text-ink">
      {problem && <p role="alert">Couldn't open this diagram. {problem}</p>}
      {backHref && (
        <a href={backHref} className="mt-4 inline-block text-link hover:underline">
          ← All diagrams
        </a>
      )}
    </main>
  );
}

/** The files a save would write. Shared styles stay exactly as they were if nothing in them changed. */
function writeState({ layout, shared = {} }: WorkspaceState, stylesBefore?: string) {
  const styles = stylesFile(shared);
  const isSame = styles === stylesFile(readSharedStyles(stylesBefore));
  return { layout: layoutFile(layout, shared), styles: isSame ? stylesBefore : styles };
}

interface EditingProps extends Omit<Props, 'diagram'> {
  files: OpenedDiagram;
  store: WorkspaceStore;
  onReload: () => void;
}

function Editing({ files, store, onReload, backend, onDraftChange, backHref, onShowSource }: EditingProps) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const [{ index, source: baseSource, layout: baseLayout, styles: baseStyles }, setBase] = useState<
    DiagramFiles & { index: number }
  >(files);
  const base = useMemo(
    () => ({ source: baseSource, layout: baseLayout, styles: baseStyles }),
    [baseSource, baseLayout, baseStyles],
  );
  const [newName, setNewName] = useState(files.suggestedName);
  const [problem, setProblem] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);

  const name = diagramName(state.source);
  const written = writeState(state, base.styles);
  const content = [state.source, written.layout, written.styles].join('\n');
  // Opening a diagram can place new nodes and tidy its file. That isn't a change the reader made.
  const saved = useRef<{ content: string; isFinal: boolean }>(undefined);
  if (!saved.current?.isFinal && !state.canUndo) saved.current = { content, isFinal: false };
  const isDirty = content !== saved.current?.content;
  const draft: SaveRequest = {
    file: files.file,
    index,
    source: withName(state.source, NAME_RULE.test(newName.trim()) ? newName.trim() : files.suggestedName),
    ...written,
    base,
  };
  const latestDraft = useRef(draft);
  useEffect(() => {
    latestDraft.current = draft;
  });
  useEffect(() => onDraftChange(isDirty ? latestDraft.current : undefined), [isDirty, content, newName, onDraftChange]);

  const save = useCallback(async () => {
    // Fields apply their text when they lose focus.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    store.parseNow();
    const { source: current, errors } = store.getState();
    const chosen = diagramName(current) ?? newName.trim();
    if (errors.length > 0) return setProblem('Fix the syntax error before saving.');
    if (!NAME_RULE.test(chosen)) return setProblem('Use lowercase letters, digits, and - for the name, up to 64 characters.');
    const source = withName(current, chosen).replace(/\s+$/, '');
    if (source !== current) {
      store.setSource(source);
      store.parseNow();
    }
    const output = writeState(store.getState(), base.styles);
    setIsSaving(true);
    try {
      setBase(await backend.save({ file: files.file, index, source, ...output, base }));
      saved.current = { content: [source, output.layout, output.styles].join('\n'), isFinal: true };
      setProblem(undefined);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setIsSaving(false);
    }
  }, [store, files, backend, index, base, newName]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      if (!isSaving) void save();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [save, isSaving]);

  const status = isSaving ? 'Saving…' : isDirty ? 'Unsaved changes' : base.layout === undefined ? 'No layout yet' : 'Saved';
  return (
    <div className="flex h-full flex-col">
      {problem && (
        <div role="alert" className="flex items-center gap-4 bg-warning px-4 py-2 text-sm text-warning-ink">
          <p className="flex-1">Not saved. {problem}</p>
          <button
            type="button"
            className="cursor-pointer underline"
            onClick={async () => {
              if (!isDirty || (await backend.confirm('Reload the diagram? Your unsaved changes will be lost.'))) onReload();
            }}
          >
            Reload
          </button>
          <button type="button" className="cursor-pointer underline" onClick={() => setProblem(undefined)}>
            Dismiss
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1">
        <App
          store={store}
          repositoryBar={{
            title: (
              <div className="flex min-w-0 items-center gap-2 text-xs">
                {backHref && (
                  <a
                    href={backHref}
                    aria-label="All diagrams"
                    title="All diagrams"
                    className="flex h-7 shrink-0 items-center rounded-md px-1.5 text-muted hover:bg-hover hover:text-ink"
                  >
                    <GlyphIcon name="back" />
                  </a>
                )}
                {onShowSource ? (
                  <button
                    type="button"
                    title={`Show ${files.file}`}
                    onClick={onShowSource}
                    className="min-w-16 cursor-pointer truncate text-left text-link hover:underline"
                  >
                    {files.file}
                  </button>
                ) : (
                  <span className="min-w-16 truncate text-muted" title={files.file}>
                    {files.file}
                  </span>
                )}
                <span aria-hidden className="text-muted">
                  /
                </span>
                {name ? (
                  <span className="truncate font-semibold" title={name}>
                    {name}
                  </span>
                ) : (
                  <input
                    aria-label="Diagram name"
                    title="The layout is saved under this name"
                    value={newName}
                    onChange={(event) => setNewName(event.target.value)}
                    className="h-7 w-40 min-w-20 rounded-md border border-line bg-field px-2 hover:border-line-strong focus-visible:border-link focus-visible:outline-none"
                  />
                )}
                <span role="status" className="flex shrink-0 items-center gap-1.5 pl-1 whitespace-nowrap text-muted">
                  {isDirty && !isSaving && <span aria-hidden className="size-1.5 rounded-full bg-accent" />}
                  {status}
                </span>
              </div>
            ),
            save: (
              <button
                type="button"
                className="h-7 cursor-pointer rounded-md bg-accent px-3 text-xs font-medium text-accent-ink hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link disabled:cursor-default disabled:bg-hover disabled:text-muted"
                disabled={isSaving || (!isDirty && base.layout !== undefined)}
                onClick={() => void save()}
              >
                Save
              </button>
            ),
          }}
        />
      </div>
    </div>
  );
}
