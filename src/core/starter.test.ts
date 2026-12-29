import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseFlowchart } from './parse';
import { readRepoLayout } from './repo';
import { STARTER, starterWorkspace } from './starter';

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

it('is the diagram in the README, with its saved layout', () => {
  expect(read('README.md')).toContain(`\`\`\`mermaid\n%% mermade: how-it-works\n${STARTER}\`\`\``);
  const { nodes, edges } = readRepoLayout('how-it-works', read('.mermade/layouts/how-it-works.json'));
  const { layout } = starterWorkspace();
  expect({ nodes, edges }).toEqual({ nodes: layout.nodes, edges: layout.edges });
});

it('has a place for every card', () => {
  const outcome = parseFlowchart(STARTER);
  const ids = outcome.ok ? outcome.graph.nodes.map((n) => n.id) : [];
  expect([...starterWorkspace().layout.nodes.keys()].sort()).toEqual(ids.sort());
});
