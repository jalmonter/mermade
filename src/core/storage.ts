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

/** The last diagram opened from a link, and the one that was open before it. */
const LINKED = 'mermade:linked';
const OWN = 'mermade:own';

/** Makes a diagram from a link the current one, and remembers the reader's own. */
export function keepLinked(storage: KeyValue, workspace: Workspace): void {
  const current = storage.getItem(CURRENT);
  if (current !== null && current !== storage.getItem(LINKED)) storage.setItem(OWN, current);
  storage.setItem(LINKED, workspace.layout.diagramId);
  saveWorkspace(storage, workspace);
}

/** The reader's own diagram, while one from a link is open. */
export function ownDiagram(storage: KeyValue, openId: string): Workspace | undefined {
  try {
    const id = storage.getItem(LINKED) === openId ? storage.getItem(OWN) : null;
    const json = id === null ? null : storage.getItem(keyFor(id));
    return json === null ? undefined : deserializeWorkspace(json);
  } catch {
    return undefined;
  }
}
