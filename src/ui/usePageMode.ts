import { useSyncExternalStore } from 'react';
import type { PageMode } from '../core/styles';
import { PAGE } from '../core/themes';

const systemMode = matchMedia('(prefers-color-scheme: light)');

/** The mode of the page Mermade is shown in: GitHub's or VS Code's own setting, or else the system's. */
function readMode(): PageMode {
  const { classList } = document.body;
  if (classList.contains('vscode-light') || classList.contains('vscode-high-contrast-light')) return 'light';
  if (classList.contains('vscode-dark') || classList.contains('vscode-high-contrast')) return 'dark';
  const mode = document.documentElement.dataset.colorMode;
  if (mode === 'light' || mode === 'dark') return mode;
  return systemMode.matches ? 'light' : 'dark';
}

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ['data-color-mode'] });
  observer.observe(document.body, { attributeFilter: ['class'] });
  systemMode.addEventListener('change', onChange);
  return () => {
    observer.disconnect();
    systemMode.removeEventListener('change', onChange);
  };
}

export const usePageMode = (): PageMode => useSyncExternalStore(subscribe, readMode);

/** For a kind of page that isn't the one being looked at. */
const TYPICAL_PAGE: Record<PageMode, string> = { light: '#ffffff', dark: '#0e1014' };

/** The CSS color of a canvas, which can be `PAGE`: VS Code's, GitHub's, or the app's own background. */
export function useCanvasColor(mode: PageMode): (canvas: string) => string {
  const isThisPage = usePageMode() === mode;
  const typical = TYPICAL_PAGE[mode];
  const page = isThisPage ? `var(--vscode-editor-background, var(--bgColor-default, var(--color-surface, ${typical})))` : typical;
  return (canvas) => (canvas === PAGE ? page : canvas);
}

/** Keeps the editor's own colors in step with the page. Call once, before rendering. */
export function followPageMode(): void {
  const apply = () => {
    document.documentElement.dataset.mode = readMode();
  };
  apply();
  subscribe(apply);
}
