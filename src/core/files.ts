import { parseFlowchart } from './parse';
import { readBlock } from './repo';
import { deserializeLayout, deserializeWorkspace, newLayout, type Layout, type Workspace } from './workspace';

export const IMPORT_TYPES = '.mmd,.mermaid,.json';
const MAX_FILE_SIZE = 5_000_000;

/**
 * Reads an imported file into a workspace, or throws an Error with a readable message. Nothing
 * is changed until the whole file has been checked.
 */
export function importFile(name: string, text: string, current: Workspace): Workspace {
  if (text.length > MAX_FILE_SIZE) throw new Error('This file is too large to be a diagram.');
  const content = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!name.toLowerCase().endsWith('.json')) {
    const workspace = readBlock(content);
    const outcome = parseFlowchart(workspace.mermaid);
    if (!outcome.ok) {
      const [{ line, column, message }] = outcome.errors;
      throw new Error(`Line ${line}, column ${column}: ${message}`);
    }
    return workspace;
  }

  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    throw new Error("This file isn't valid JSON.");
  }
  if (typeof json === 'object' && json !== null && 'nodes' in json && !('mermaid' in json)) {
    // A layout on its own applies to the diagram that is already open.
    return {
      mermaid: current.mermaid,
      layout: { ...deserializeLayout(json), diagramId: current.layout.diagramId },
    };
  }
  // A new ID, so an old export never overwrites a newer autosave of the same diagram.
  const workspace = deserializeWorkspace(content);
  const layout: Layout = { ...workspace.layout, diagramId: newLayout().diagramId };
  return { mermaid: workspace.mermaid, layout };
}
