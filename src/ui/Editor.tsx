import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap } from '@codemirror/commands';
import { bracketMatching } from '@codemirror/language';
import { setDiagnostics } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Annotation, Compartment, EditorState } from '@codemirror/state';
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { useEffect, useRef } from 'react';
import { highlightFlowchart, highlightJson } from '../core/highlight';
import type { SourceError } from '../core/parse';
import type { PageMode } from '../core/styles';
import { highlighting } from './highlighting';
import { usePageMode } from './usePageMode';

const theme = EditorView.theme({
  '&': { backgroundColor: 'var(--color-surface)', color: 'var(--color-ink)' },
  '.cm-content': { caretColor: 'var(--color-caret)', fontFamily: 'ui-monospace, Menlo, monospace' },
  '.cm-cursor': { borderLeftColor: 'var(--color-caret)' },
  '.cm-gutters': { backgroundColor: 'var(--color-surface)', color: 'var(--color-muted)', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--color-ink) 5%, transparent)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'var(--color-selection)',
  },
});
/** Lets CodeMirror's own parts, such as the search panel, match too. */
const mode = new Compartment();
const modeExtension = (page: PageMode) => mode.of(EditorView.darkTheme.of(page === 'dark'));

/** Marks changes that came from the store, such as undo, so they aren't reported back to it. */
const fromStore = Annotation.define<boolean>();

const LANGUAGES = { mermaid: highlighting(highlightFlowchart), json: highlighting(highlightJson) };

interface Props {
  label: string;
  language: keyof typeof LANGUAGES;
  value: string;
  errors: SourceError[];
  onChange: (value: string) => void;
  onUndo: () => void;
  onRedo: () => void;
}

export function Editor({ label, language, value, errors, onChange, onUndo, onRedo }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const initial = useRef(value);
  const pageMode = usePageMode();
  const initialMode = useRef(pageMode);

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial.current,
        // No history() here: undo is shared with the canvas and lives in the store.
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          drawSelection(),
          dropCursor(),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap]),
          theme,
          LANGUAGES[language],
          modeExtension(initialMode.current),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': label }),
          // The browser's own Edit > Undo arrives here rather than as a key press.
          EditorView.domEventHandlers({
            beforeinput: (event) => {
              if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return false;
              event.preventDefault();
              if (event.inputType === 'historyUndo') onUndo();
              else onRedo();
              return true;
            },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((t) => t.annotation(fromStore))) {
              onChange(update.state.doc.toString());
            }
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      initial.current = editor.state.doc.toString();
      editor.destroy();
    };
  }, [label, language, onChange, onUndo, onRedo]);

  useEffect(() => {
    const editor = view.current!;
    const current = editor.state.doc.toString();
    if (current === value) return;
    // Replace only what differs, so the cursor and scroll position survive.
    let from = 0;
    while (from < current.length && from < value.length && current[from] === value[from]) from++;
    let tail = 0;
    const most = Math.min(current.length, value.length) - from;
    while (tail < most && current[current.length - 1 - tail] === value[value.length - 1 - tail]) tail++;
    const insert = value.slice(from, value.length - tail);
    editor.dispatch({
      changes: { from, to: current.length - tail, insert },
      selection: { anchor: from + insert.length },
      scrollIntoView: true,
      annotations: fromStore.of(true),
    });
  }, [value]);

  useEffect(() => {
    const { state } = view.current!;
    const max = state.doc.length;
    const diagnostics = errors.map((e) => ({
      from: Math.min(e.from, max),
      to: Math.min(e.to, max),
      severity: 'error' as const,
      message: e.message,
    }));
    view.current!.dispatch(setDiagnostics(state, diagnostics));
  }, [errors]);

  useEffect(() => {
    initialMode.current = pageMode;
    view.current!.dispatch({ effects: mode.reconfigure(EditorView.darkTheme.of(pageMode === 'dark')) });
  }, [pageMode]);

  return <div ref={host} className="h-full" />;
}
