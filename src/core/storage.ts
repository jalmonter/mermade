import { deserializeWorkspace, serializeWorkspace, type Workspace } from './workspace';

const CURRENT = 'mermade:current';
const keyFor = (diagramId: string) => `mermade:diagram:${diagramId}`;

type KeyValue = Pick<Storage, 'getItem' | 'setItem'>;

/** Loads the last diagram. Unreadable data is left in storage untouched, and a new diagram starts. */
export function loadWorkspace(storage: KeyValue, starter: () => Workspace): { workspace: Workspace; problem?: string } {
  try {
    const id = storage.getItem(CURRENT);
    const json = id === null ? null : storage.getItem(keyFor(id));
    return { workspace: json === null ? starter() : deserializeWorkspace(json) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { workspace: starter(), problem: `Couldn't open your saved diagram, so this is a new one. ${reason}` };
  }
}

/** Throws if the browser refuses, for example because storage is full. */
export function saveWorkspace(storage: KeyValue, workspace: Workspace): void {
  storage.setItem(keyFor(workspace.layout.diagramId), serializeWorkspace(workspace));
  storage.setItem(CURRENT, workspace.layout.diagramId);
}
