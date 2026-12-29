import { useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import './ui.css';
import type { OpenedDiagram, SavedDiagram, SaveRequest } from '../repository/api';
import { DiagramEditor, type Backend } from '../ui/DiagramEditor';
import { handleDownloads } from '../ui/files';
import { followPageMode } from '../ui/usePageMode';
import type { PageData, Reply, Request } from './messages';

followPageMode();

declare function acquireVsCodeApi(): { postMessage: (message: Request) => void };
const vscode = acquireVsCodeApi();

let lastId = 0;
const waiting = new Map<number, (reply: Reply) => void>();
window.addEventListener('message', ({ data }: MessageEvent<Reply>) => {
  waiting.get(data.id)?.(data);
  waiting.delete(data.id);
});
function ask<T>(message: (id: number) => Request): Promise<T> {
  const id = ++lastId;
  return new Promise((resolve, reject) => {
    waiting.set(id, (reply) => ('error' in reply ? reject(new Error(reply.error)) : resolve(reply.value as T)));
    vscode.postMessage(message(id));
  });
}

const backend: Backend = {
  open: () => ask<OpenedDiagram>((id) => ({ type: 'open', id })),
  save: (request) => ask<SavedDiagram>((id) => ({ type: 'save', id, request })),
  confirm: (question) => ask<boolean>((id) => ({ type: 'confirm', id, question })),
};
handleDownloads((name, content) => {
  const reader = new FileReader();
  reader.onload = () => vscode.postMessage({ type: 'download', name, base64: String(reader.result).split(',')[1] ?? '' });
  reader.readAsDataURL(content);
});

const root = document.getElementById('root')!;
const diagram = JSON.parse(root.dataset.diagram!) as PageData;

const showSource = () => vscode.postMessage({ type: 'showSource' });

function Page() {
  const onDraftChange = useCallback((draft?: SaveRequest) => vscode.postMessage({ type: 'draft', draft }), []);
  return <DiagramEditor diagram={diagram} backend={backend} onDraftChange={onDraftChange} onShowSource={showSource} />;
}
createRoot(root).render(<Page />);
