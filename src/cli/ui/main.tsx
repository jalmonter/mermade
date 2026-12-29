import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import type { DiagramRef, SaveRequest } from '../../repository/api';
import { DiagramEditor, type Backend } from '../../ui/DiagramEditor';
import { followPageMode } from '../../ui/usePageMode';
import { DiagramListPage } from './DiagramListPage';
import { openDiagram, saveDiagram } from './request';

followPageMode();

const backend: Backend = {
  open: openDiagram,
  save: saveDiagram,
  confirm: (question) => Promise.resolve(confirm(question)),
};

const toHash = ({ file, index }: DiagramRef) => `#${new URLSearchParams({ file, index: String(index) })}`;

function fromHash(): DiagramRef | undefined {
  const params = new URLSearchParams(location.hash.slice(1));
  const file = params.get('file');
  return file ? { file, index: Number(params.get('index')) } : undefined;
}

function Pages() {
  const [current, setCurrent] = useState(fromHash);
  const isDirty = useRef(false);
  const onDraftChange = useCallback((draft?: SaveRequest) => {
    isDirty.current = draft !== undefined;
  }, []);

  useEffect(() => {
    let hash = location.hash;
    const onHashChange = () => {
      if (location.hash === hash) return;
      if (isDirty.current && !confirm('Leave without saving? Your changes to this diagram will be lost.')) {
        history.pushState(null, '', hash || location.pathname);
        return;
      }
      hash = location.hash;
      isDirty.current = false;
      setCurrent(fromHash());
    };
    const onLeave = (event: BeforeUnloadEvent) => {
      if (isDirty.current) event.preventDefault();
    };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, []);

  if (!current) return <DiagramListPage hrefOf={toHash} />;
  return <DiagramEditor key={toHash(current)} diagram={current} backend={backend} onDraftChange={onDraftChange} backHref="#" />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Pages />
  </StrictMode>,
);
