import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseFlowchart } from './parse';
import { findBlocks } from '../repository/markdown';
import { readBlock, writeBlock } from './repo';
import { STARTER, starterWorkspace } from './starter';
import { WorkspaceStore } from './store';

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

it('is the diagram in the README, with its layout', () => {
  expect(read('README.md')).toContain(`\`\`\`mermaid\n${writeBlock(starterWorkspace())}\n\`\`\``);
});

it("keeps CONTRIBUTING.md's diagram the way Mermade saves it", () => {
  const [{ source }] = findBlocks(read('CONTRIBUTING.md'));
  const store = new WorkspaceStore(readBlock(source));
  const { errors, graph, layout } = store.getState();
  expect(errors).toEqual([]);
  expect([...layout.nodes.keys()].sort()).toEqual(graph!.nodes.map((n) => n.id).sort());
  expect(writeBlock({ mermaid: store.getState().source, layout })).toBe(source);
});

it('has a place for every card', () => {
  const outcome = parseFlowchart(STARTER);
  const ids = outcome.ok ? outcome.graph.nodes.map((n) => n.id) : [];
  expect([...starterWorkspace().layout.nodes.keys()].sort()).toEqual(ids.sort());
});
