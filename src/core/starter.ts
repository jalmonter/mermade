import { newLayout, type EdgeLayout, type NodeLayout, type Workspace } from './workspace';

/** How Mermade works, shown on first launch. The README has the same diagram. */
export const STARTER = `flowchart LR
  author["You<br/>Write or draw"]:::neutral
  editor["Mermade<br/>In VS Code or a browser"]:::orangeCard
  subgraph repo["Your repository"]
    doc["README.md<br/>[Mermaid text]"]:::cacheCard
    saved[".mermade/<br/>[Layout] [Styles]"]:::slotContainer
  end
  plain["Without Mermade<br/>Plain Mermaid"]:::neutral
  arranged["With Mermade<br/>Your layout and style"]:::orangeCard

  author --> editor
  editor -- "Text" --> doc
  editor -- "Layout" --> saved
  doc --> plain
  doc --> arranged
  saved --> arranged
`;

/** The same arrangement as in this repository's `.mermade` folder. */
export function starterWorkspace(): Workspace {
  const nodes: Record<string, NodeLayout> = {
    author: { position: { x: 0, y: 152 }, size: { width: 160, height: 80 }, props: { icon: 'user' } },
    editor: { position: { x: 216, y: 152 }, size: { width: 208, height: 80 }, props: { icon: 'sparkles' } },
    doc: { position: { x: 536, y: 48 }, size: { width: 224, height: 96 }, props: { icon: 'document' } },
    saved: { position: { x: 536, y: 232 }, size: { width: 224, height: 112 }, props: { icon: 'folder' } },
    plain: { position: { x: 856, y: 56 }, size: { width: 224, height: 80 }, props: { icon: 'globe' } },
    arranged: { position: { x: 856, y: 248 }, size: { width: 224, height: 80 }, props: { icon: 'star' } },
  };
  const edges: Record<string, EdgeLayout> = {
    'editor->doc#0': { sourceHandle: 'top', targetHandle: 'left' },
    'editor->saved#0': { sourceHandle: 'bottom', targetHandle: 'left' },
  };
  return {
    mermaid: STARTER,
    layout: { ...newLayout(), nodes: new Map(Object.entries(nodes)), edges: new Map(Object.entries(edges)) },
  };
}
