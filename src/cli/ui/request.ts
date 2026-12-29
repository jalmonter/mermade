import type { DiagramList, DiagramRef, OpenedDiagram, SavedDiagram, SaveRequest } from '../../repository/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init).catch(() => {
    throw new Error("Mermade isn't running anymore. Start it again in your terminal, and then retry.");
  });
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error);
  return body;
}

export const listDiagrams = () => request<DiagramList>('/api/diagrams');
export const openDiagram = ({ file, index }: DiagramRef) =>
  request<OpenedDiagram>(`/api/diagram?${new URLSearchParams({ file, index: String(index) })}`);
export const saveDiagram = (body: SaveRequest) =>
  request<SavedDiagram>('/api/diagram', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
