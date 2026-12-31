import { ownLayout, readSharedStyles, withShared, type SharedStyles } from './repo';
import { VERSION } from './migrations';
import type { Drawn } from './geometry';
import { parseFlowchart, type Graph } from './parse';
import { deserializeLayout, type EdgeLayout, type Layout } from './workspace';

/** Helpers for the tests, which describe layouts as JSON. */

export const openLayout = (json = `{ "version": ${VERSION}, "nodes": {}, "edges": {} }`, styles?: string): Layout =>
  withShared(deserializeLayout({ ...JSON.parse(json), diagramId: 'x' }), readSharedStyles(styles));

export const saveLayout = (layout: Layout, shared: SharedStyles): string =>
  JSON.stringify({ version: VERSION, ...ownLayout(layout, shared) });

export function graphOf(text: string): Graph {
  const outcome = parseFlowchart(text);
  if (!outcome.ok) throw new Error(outcome.errors[0].message);
  return outcome.graph;
}

/** A diagram with every card at the given place, all of the same size. */
export function stateOf(
  text: string,
  places: Record<string, readonly [number, number]>,
  edges: Record<string, EdgeLayout> = {},
): Drawn {
  const layout = openLayout();
  for (const [id, [x, y]] of Object.entries(places)) layout.nodes.set(id, { position: { x, y } });
  for (const [id, edge] of Object.entries(edges)) layout.edges.set(id, edge);
  const graph = graphOf(text);
  return { graph, layout, sizes: new Map(graph.nodes.map((n) => [n.id, { width: 160, height: 80 }])) };
}
