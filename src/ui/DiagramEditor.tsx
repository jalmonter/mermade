import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { splitBlock } from '../core/embed';
import { readBlock, readSharedStyles, stylesFile, writeBlock } from '../core/repo';
import { WorkspaceStore, type WorkspaceState } from '../core/store';
import { App } from './App';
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
  /** Opens the Markdown file, where that is possible. */
  onShowSource?: () => void;
}

export function DiagramEditor({ diagram, backend, onDraftChange, onShowSource }: Props) {
  const [opened, setOpened] = useState<{ files: OpenedDiagram; store: WorkspaceStore }>();
  const [problem, setProblem] = useState<string>();
  const { file, index } = diagram;
  const load = useCallback(async () => {
    try {
      const files = await backend.open({ file, index });
      const shared = readSharedStyles(files.styles);
      setOpened({ files, store: new WorkspaceStore(readBlock(files.block, shared), shared) });
      setProblem(undefined);
    } catch (error) {
      setProblem(messageOf(error));
    }
  }, [backend, file, index]);
  useEffect(() => void load(), [load]);

  if (opened) {
    const { files, store } = opened;
    return <Editing key={store.id} files={files} store={store} onReload={load} {...{ backend, onDraftChange, onShowSource }} />;
  }
  return (
    <main className="min-h-full bg-surface px-6 py-10 text-sm text-ink">
      {problem && <p role="alert">Couldn't open this diagram. {problem}</p>}
    </main>
  );
}

/** What a save would write. Shared styles stay exactly as they were if nothing in them changed. */
function writeState({ source, layout, shared = {} }: WorkspaceState, stylesBefore?: string): DiagramFiles {
  const styles = stylesFile(shared);
  const isSame = styles === stylesFile(readSharedStyles(stylesBefore));
  return { block: writeBlock({ mermaid: source, layout }, shared), styles: isSame ? stylesBefore : styles };
}

interface EditingProps extends Omit<Props, 'diagram'> {
  files: OpenedDiagram;
  store: WorkspaceStore;
  onReload: () => void;
}

function Editing({ files, store, onReload, backend, onDraftChange, onShowSource }: EditingProps) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const [{ index, block: baseBlock, styles: baseStyles }, setBase] = useState<DiagramFiles & { index: number }>(files);
  const base = useMemo(() => ({ block: baseBlock, styles: baseStyles }), [baseBlock, baseStyles]);
  const hasLayout = splitBlock(baseBlock).layout !== undefined;
  const [problem, setProblem] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);

  const written = writeState(state, base.styles);
  const content = JSON.stringify(written);
  // Opening a diagram can place new nodes and tidy its text. That isn't a change the reader made.
  const saved = useRef<{ content: string; isFinal: boolean }>(undefined);
  if (!saved.current?.isFinal && !state.canUndo) saved.current = { content, isFinal: false };
  const isDirty = content !== saved.current?.content;
  const draft: SaveRequest = { file: files.file, index, ...written, base };
  const latestDraft = useRef(draft);
  useEffect(() => {
    latestDraft.current = draft;
  });
  useEffect(() => onDraftChange(isDirty ? latestDraft.current : undefined), [isDirty, content, onDraftChange]);

  const save = useCallback(async () => {
    // Fields apply their text when they lose focus.
    const { activeElement: field } = document;
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.blur();
    store.parseNow();
    if (store.getState().errors.length > 0) return setProblem('Fix the syntax error before saving.');
    const output = writeState(store.getState(), base.styles);
    setIsSaving(true);
    try {
      setBase(await backend.save({ file: files.file, index, ...output, base }));
      saved.current = { content: JSON.stringify(output), isFinal: true };
      setProblem(undefined);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setIsSaving(false);
    }
  }, [store, files, backend, index, base]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      if (!isSaving) void save();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [save, isSaving]);

  const status = isSaving ? 'Saving…' : isDirty ? 'Unsaved changes' : hasLayout ? 'Saved' : 'No layout yet';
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
                {files.heading && (
                  <>
                    <span aria-hidden className="text-muted">
                      /
                    </span>
                    <span className="truncate font-semibold" title={files.heading}>
                      {files.heading}
                    </span>
                  </>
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
                disabled={isSaving || (!isDirty && hasLayout)}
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
