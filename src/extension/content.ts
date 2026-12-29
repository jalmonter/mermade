import { diagramName, layoutPath, STYLES_PATH } from '../core/repo';
import { currentCommit, DIAGRAMS, diagramSource, readFile, repository } from './github';

/**
 * Runs on every GitHub page, so it stays small: the viewer loads only when a page has a named diagram.
 * Whatever goes wrong, GitHub's own drawing stays in place.
 */
declare const chrome: { runtime: { getURL: (path: string) => string } };
type Viewer = typeof import('./viewer');

const seen = new WeakSet<Element>();
const mounted = new Map<Element, () => void>();

function scan() {
  for (const [host, unmount] of mounted) {
    if (host.isConnected) continue;
    unmount();
    mounted.delete(host);
  }
  const repo = repository(location.pathname);
  if (!repo) return;
  const found: { section: HTMLElement; source: string; name: string }[] = [];
  for (const section of document.querySelectorAll<HTMLElement>(DIAGRAMS)) {
    if (seen.has(section)) continue;
    const source = diagramSource(section);
    if (source === undefined) continue;
    seen.add(section);
    const name = diagramName(source);
    if (name) found.push({ section, source, name });
  }
  if (found.length === 0) return;

  const commit = currentCommit();
  const styles = commit.then((id) => readFile(repo, id, STYLES_PATH));
  // Each diagram reports this error itself.
  styles.catch(() => {});
  for (const { section, source, name } of found) {
    show(section, source, name, async () => {
      const layout = await readFile(repo, await commit, layoutPath(name));
      if (layout === undefined) throw new Error(`${layoutPath(name)} doesn't exist in this commit`);
      return [layout, await styles];
    }).catch((error: unknown) => addNote(section, error));
  }
}

async function show(section: HTMLElement, source: string, name: string, load: () => Promise<[string, string?]>) {
  const [viewer, [layout, styles]] = await Promise.all([
    import(/* @vite-ignore */ chrome.runtime.getURL('viewer.js')) as Promise<Viewer>,
    load(),
  ]);
  if (!section.isConnected) return;
  const host = document.createElement('div');
  host.dataset.mermade = name;
  host.style.margin = '0 0 16px';
  const setOriginal = (visible: boolean) => {
    // Collapsed rather than removed, so GitHub's frame can still measure and draw itself.
    section.style.cssText = visible ? '' : 'height: 0; margin: 0; overflow: hidden; visibility: hidden;';
  };
  const remove = () => {
    mounted.delete(host);
    host.remove();
    setOriginal(true);
  };
  const unmount = viewer.mount(host, {
    source,
    layout,
    styles,
    name,
    onShowOriginal: setOriginal,
    onCrash: (error) => {
      remove();
      addNote(section, error);
    },
  });
  mounted.set(host, unmount);
  section.before(host);
  setOriginal(false);
}

function addNote(section: Element, error: unknown) {
  console.warn('Mermade:', error);
  const note = document.createElement('p');
  note.dataset.mermadeNote = '';
  note.style.cssText = 'font-size: 12px; opacity: 0.7;';
  note.textContent = `Mermade left this diagram as it is: ${error instanceof Error ? error.message : String(error)}.`;
  section.after(note);
}

let timer: ReturnType<typeof setTimeout> | undefined;
new MutationObserver(() => {
  timer ??= setTimeout(() => {
    timer = undefined;
    scan();
  }, 150);
}).observe(document.documentElement, { childList: true, subtree: true });
scan();
