import { describe, expect, it } from 'vitest';
import { importFile } from './files';
import { sampleWorkspace } from './sample';
import { WorkspaceStore } from './store';
import { newLayout, serializeLayout, serializeWorkspace, type Workspace } from './workspace';

const current = (): Workspace => ({ mermaid: 'flowchart LR\n mine', layout: newLayout() });
const withoutId = ({ mermaid, layout }: Workspace) => ({ mermaid, layout: { ...layout, diagramId: '' } });

describe('importFile', () => {
  it('round-trips a workspace, under a new ID', () => {
    const workspace = sampleWorkspace();
    workspace.layout.viewport = { x: 1, y: 2, zoom: 0.5 };
    workspace.layout.grid = 8;
    const imported = importFile('a.mermade.json', serializeWorkspace(workspace), current());
    expect(withoutId(imported)).toEqual(withoutId(workspace));
    expect(imported.layout.diagramId).not.toBe(workspace.layout.diagramId);
  });
  it('round-trips a diagram as separate source and layout files', () => {
    const workspace = sampleWorkspace();
    const source = importFile('a.mmd', workspace.mermaid, current());
    expect(source.layout.nodes.size).toBe(0);
    const both = importFile('a.layout.json', serializeLayout(workspace.layout), source);
    expect(withoutId(both)).toEqual(withoutId(workspace));
    expect(both.layout.diagramId).toBe(source.layout.diagramId);
  });
  it('accepts Windows line endings and a byte order mark', () => {
    expect(importFile('a.MMD', '\uFEFFflowchart LR\r\n a', current()).mermaid).toBe('flowchart LR\n a');
  });
  it('keeps a syntax error that was exported in a workspace', () => {
    const json = serializeWorkspace({ mermaid: 'flowchart LR\n a -->', layout: newLayout() });
    const store = new WorkspaceStore(current());
    store.replaceContent(importFile('a.json', json, current()));
    expect(store.getState().graph).toBeUndefined();
    expect(store.getState().errors).not.toEqual([]);
  });
  it.each([
    ['a.mmd', 'flowchart LR\n a -->', /^Line 2, column 7/],
    ['a.mmd', 'sequenceDiagram\n a->>b: hi', /only supports flowcharts/],
    ['a.json', '{nope', /valid JSON/],
    ['a.json', '[]', /object/],
    ['a.json', 'null', /object/],
    ['a.json', '{"version":1,"mermaid":5,"layout":{}}', /must be text/],
    ['a.json', '{"version":99,"mermaid":"","layout":{}}', /newer version/],
    ['a.json', '{"version":1,"diagramId":"x","edges":{},"nodes":{"a":{"position":{"x":"1","y":0}}}}', /must be a number/],
    ['a.json', '{"version":1,"diagramId":"x","grid":0,"edges":{},"nodes":{}}', /grid/],
  ])('rejects %s containing %j', (name, text, message) => {
    expect(() => importFile(name, text, current())).toThrow(message);
  });
});
