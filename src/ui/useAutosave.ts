import { useEffect, useState } from 'react';
import { saveWorkspace } from '../core/storage';
import type { WorkspaceStore } from '../core/store';

const SAVE_DELAY = 300;

/** Saves in the browser shortly after each change, and at once when the page is hidden or closed. */
export function useAutosave(store: WorkspaceStore, isEnabled: boolean): string | undefined {
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    if (!isEnabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let { source, layout } = store.getState();
    const save = () => {
      clearTimeout(timer);
      timer = undefined;
      try {
        saveWorkspace(localStorage, { mermaid: source, layout });
        setProblem(undefined);
      } catch (error) {
        setProblem(error instanceof Error ? error.message : String(error));
      }
    };
    const flush = () => {
      if (timer !== undefined) save();
    };
    const unsubscribe = store.subscribe(() => {
      const next = store.getState();
      if (next.source === source && next.layout === layout) return;
      ({ source, layout } = next);
      clearTimeout(timer);
      timer = setTimeout(save, SAVE_DELAY);
    });
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      flush();
      unsubscribe();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [store, isEnabled]);
  return problem;
}
