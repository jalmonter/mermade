import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { readLink } from './core/link';
import { starterWorkspace } from './core/starter';
import { keepLinked, loadWorkspace, ownDiagram } from './core/storage';
import { WorkspaceStore } from './core/store';
import { App } from './ui/App';
import { followPageMode } from './ui/usePageMode';
import './index.css';

followPageMode();

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function open(): Promise<ReturnType<typeof loadWorkspace> & { news?: string }> {
  const { hash } = location;
  // Reloading should show later changes, not the link again.
  if (hash) history.replaceState(history.state, '', location.pathname + location.search);
  let linked;
  try {
    linked = await readLink(hash);
  } catch (error) {
    const problem = `Couldn't open the diagram in this link. ${messageOf(error)}`;
    return { problem, workspace: loadWorkspace(localStorage, starterWorkspace).workspace };
  }
  if (!linked) return loadWorkspace(localStorage, starterWorkspace);
  try {
    keepLinked(localStorage, linked);
  } catch {
    // The editor says so itself when it can't save.
  }
  const hasOwn = ownDiagram(localStorage, linked.layout.diagramId) !== undefined;
  return { workspace: linked, news: hasOwn ? 'Opened from a link. Your own diagram is in the File menu.' : undefined };
}

const { workspace, problem, news } = await open();
const store = new WorkspaceStore(workspace);
// A link pasted into the address bar of an open editor. Leaving the page saves the current diagram first.
window.addEventListener('hashchange', () => location.reload());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App store={store} loadProblem={problem} loadNews={news} findOwnDiagram={(id) => ownDiagram(localStorage, id)} />
  </StrictMode>,
);
