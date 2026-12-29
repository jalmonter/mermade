import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { codeToLayout, codeToStyles, LayoutCodeError, layoutToCode, stylesToCode } from '../core/layoutCode';
import type { Graph, SourceError } from '../core/parse';
import type { WorkspaceState, WorkspaceStore } from '../core/store';
import type { Layout } from '../core/workspace';

const APPLY_DELAY = 300;

interface Draft {
  text: string;
  /** The layout this text belongs to. Once another change replaces it, the draft is out of date. */
  base: Layout;
  error?: SourceError;
}

/** One editable view of the layout. `parts` lists what it shows, to notice changes made elsewhere. */
interface CodeView {
  toCode: (layout: Layout) => string;
  fromCode: (code: string, current: Layout, graph?: Graph) => Layout;
  parts: readonly (keyof Layout)[];
}
export const LAYOUT_VIEW: CodeView = { toCode: layoutToCode, fromCode: codeToLayout, parts: ['nodes', 'edges', 'grid'] };
export const STYLES_VIEW: CodeView = { toCode: stylesToCode, fromCode: codeToStyles, parts: ['theme', 'colors', 'styles'] };

const sameContent = (view: CodeView, a: Layout, b: Layout) => view.parts.every((part) => a[part] === b[part]);

/**
 * Two-way link between the layout and its text. While typing, the text stays exactly as typed;
 * any change made elsewhere, such as a drag, rewrites it.
 */
export function useLayoutCode(store: WorkspaceStore, { layout }: WorkspaceState, view: CodeView) {
  const [draft, setDraft] = useState<Draft>();
  const generated = useMemo(() => view.toCode(layout), [view, layout]);
  const active = draft && sameContent(view, draft.base, layout) ? draft : undefined;
  const latest = useRef(active);
  useEffect(() => {
    latest.current = active;
  });

  const onChange = useCallback(
    (text: string) => setDraft((previous) => ({ text, base: store.getState().layout, error: previous?.error })),
    [store],
  );

  const text = active?.text;
  useEffect(() => {
    if (text === undefined) return;
    const timer = setTimeout(() => {
      const { layout: current, graph } = store.getState();
      if (!latest.current || !sameContent(view, latest.current.base, current)) return;
      try {
        const next = view.fromCode(text, current, graph);
        // Formatting alone is not a change.
        if (view.toCode(next) !== view.toCode(current)) store.applyLayout(next);
        setDraft({ text, base: store.getState().layout });
      } catch (error) {
        const offset = error instanceof LayoutCodeError ? error.offset : undefined;
        const before = text.slice(0, offset ?? 0).split('\n');
        setDraft({
          text,
          base: current,
          error: {
            message: error instanceof Error ? error.message : String(error),
            from: offset ?? 0,
            to: offset ?? 0,
            line: offset === undefined ? 0 : before.length,
            column: before[before.length - 1].length + 1,
          },
        });
      }
    }, APPLY_DELAY);
    return () => clearTimeout(timer);
  }, [store, text, view]);

  /** Drops text that couldn't be applied. Returns whether there was any. */
  const discardInvalid = useCallback(() => {
    if (!latest.current?.error) return false;
    setDraft(undefined);
    return true;
  }, []);

  return { text: text ?? generated, error: active?.error, onChange, discardInvalid };
}
