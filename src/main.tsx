import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { starterWorkspace } from './core/starter';
import { loadWorkspace } from './core/storage';
import { WorkspaceStore } from './core/store';
import { App } from './ui/App';
import { followPageMode } from './ui/usePageMode';
import './index.css';

followPageMode();

const { workspace, problem } = loadWorkspace(localStorage, starterWorkspace);
const store = new WorkspaceStore(workspace);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App store={store} loadProblem={problem} />
  </StrictMode>,
);
