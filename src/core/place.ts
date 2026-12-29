import { Graph as DagreGraph, layout as dagreLayout } from '@dagrejs/dagre';
import { DEFAULT_GRID, overlaps, snapCenter } from './geometry';
import type { Graph, GraphSubgraph } from './parse';
import type { Point, Rect, Size } from './workspace';

const RANK_GAP = 96;
const NODE_GAP = 48;

type Positions = Map<string, Point>;

interface PlaceInput {
  graph: Graph;
  /** Measured size of every node in the graph. */
  sizes: Map<string, Size>;
  /** Nodes that already have a position. These are never moved. */
  fixed: Positions;
  /** Earlier positions of nodes that were deleted and came back. */
  remembered: Positions;
  grid?: number;
}

/** Returns positions for the nodes missing from `fixed`, and only for those. */
export function placeNodes({ graph, sizes, fixed, remembered, grid = DEFAULT_GRID }: PlaceInput): Positions {
  const placed: Positions = new Map();
  const rects = new Map<string, Rect>();
  const rectAt = (id: string, p: Point): Rect => ({ ...p, ...sizes.get(id)! });
  const missing = graph.nodes.map((n) => n.id).filter((id) => !fixed.has(id));
  for (const n of graph.nodes) {
    const p = fixed.get(n.id);
    if (p) rects.set(n.id, rectAt(n.id, p));
  }
  const put = (id: string, p: Point) => {
    placed.set(id, p);
    rects.set(id, rectAt(id, p));
  };

  // Restore remembered positions, unless something else has taken the spot since.
  const occupied = [...rects.values()];
  for (const id of missing) {
    const p = remembered.get(id);
    if (p && !occupied.some((r) => overlaps(r, rectAt(id, p)))) put(id, p);
  }
  if (rects.size === 0) return layoutAll(graph, sizes, grid);

  const links = neighborLinks(graph);
  const siblings = new Map(graph.nodes.map((n) => [n.id, n.subgraphId]));
  const horizontal = graph.direction === 'LR' || graph.direction === 'RL';
  const sign = graph.direction === 'RL' || graph.direction === 'BT' ? -1 : 1;
  const queue = missing.filter((id) => !placed.has(id));

  while (queue.length > 0) {
    // Take a node with a placed neighbor first, so chains of new nodes grow outward in order.
    const linked = queue.findIndex((id) => links.get(id)?.some((l) => rects.has(l.id)));
    const [id] = queue.splice(Math.max(linked, 0), 1);
    const size = sizes.get(id)!;
    const link = links.get(id)?.find((l) => rects.has(l.id));
    const sibling = siblings.get(id) ? [...rects.keys()].find((other) => siblings.get(other) === siblings.get(id)) : undefined;

    let start: Point;
    if (link) {
      start = beside(rects.get(link.id)!, size, horizontal, link.downstream ? sign : -sign);
    } else if (sibling) {
      const r = rects.get(sibling)!;
      start = horizontal ? { x: r.x, y: r.y + r.height + NODE_GAP } : { x: r.x + r.width + NODE_GAP, y: r.y };
    } else {
      const all = [...rects.values()];
      const left = Math.min(...all.map((r) => r.x));
      const top = Math.min(...all.map((r) => r.y));
      start = horizontal
        ? { x: left, y: Math.max(...all.map((r) => r.y + r.height)) + NODE_GAP }
        : { x: Math.max(...all.map((r) => r.x + r.width)) + NODE_GAP, y: top };
    }
    put(id, firstFree(snapCenter(start, size, grid), size, [...rects.values()], horizontal, grid));
  }
  return placed;
}

function beside(r: Rect, size: Size, horizontal: boolean, sign: number): Point {
  return horizontal
    ? { x: sign > 0 ? r.x + r.width + RANK_GAP : r.x - RANK_GAP - size.width, y: r.y + (r.height - size.height) / 2 }
    : { x: r.x + (r.width - size.width) / 2, y: sign > 0 ? r.y + r.height + RANK_GAP : r.y - RANK_GAP - size.height };
}

/** Walks along the cross axis, alternating sides, until the node fits. */
export function firstFree(start: Point, size: Size, taken: Rect[], horizontal: boolean, grid: number): Point {
  // At least the default, so that a fine grid doesn't mean thousands of tiny steps.
  const stride = grid * Math.ceil(DEFAULT_GRID / grid);
  for (let step = 0; ; step++) {
    for (const offset of step === 0 ? [0] : [step * stride, -step * stride]) {
      const p = horizontal ? { x: start.x, y: start.y + offset } : { x: start.x + offset, y: start.y };
      if (!taken.some((r) => overlaps(r, { ...p, ...size }, DEFAULT_GRID))) return p;
    }
  }
}

/** Maps a subgraph used as an edge endpoint to one of the nodes inside it. */
function endpointResolver(graph: Graph): (id: string) => string | undefined {
  const byId = new Map<string, GraphSubgraph>(graph.subgraphs.map((s) => [s.id, s]));
  const firstLeaf = (id: string): string | undefined => {
    const subgraph = byId.get(id);
    if (!subgraph) return id;
    if (subgraph.nodeIds.length > 0) return subgraph.nodeIds[0];
    for (const s of graph.subgraphs) {
      const leaf = s.parentId === id ? firstLeaf(s.id) : undefined;
      if (leaf) return leaf;
    }
    return undefined;
  };
  return firstLeaf;
}

function neighborLinks(graph: Graph) {
  const links = new Map<string, { id: string; downstream: boolean }[]>();
  const add = (id: string, other: string, downstream: boolean) =>
    links.set(id, [...(links.get(id) ?? []), { id: other, downstream }]);
  const resolve = endpointResolver(graph);
  for (const e of graph.edges) {
    const source = resolve(e.source);
    const target = resolve(e.target);
    if (!source || !target || source === target) continue;
    add(target, source, true);
    add(source, target, false);
  }
  return links;
}

function layoutAll(graph: Graph, sizes: Map<string, Size>, grid: number): Positions {
  const g = new DagreGraph({ multigraph: true, compound: true });
  g.setGraph({ rankdir: graph.direction, nodesep: NODE_GAP, ranksep: RANK_GAP });
  // Prefixes keep subgraph IDs and node IDs apart.
  for (const s of graph.subgraphs) g.setNode(`s:${s.id}`, {});
  for (const s of graph.subgraphs) if (s.parentId) g.setParent(`s:${s.id}`, `s:${s.parentId}`);
  for (const n of graph.nodes) {
    g.setNode(`n:${n.id}`, { ...sizes.get(n.id)! });
    if (n.subgraphId) g.setParent(`n:${n.id}`, `s:${n.subgraphId}`);
  }
  // Dagre cannot connect clusters, so such edges use a node inside the subgraph.
  const resolve = endpointResolver(graph);
  for (const e of graph.edges) {
    const source = resolve(e.source);
    const target = resolve(e.target);
    if (!source || !target || source === target) continue;
    const lines = e.label === '' ? [] : e.label.split('\n');
    const width = Math.max(0, ...lines.map((l) => l.length)) * 7;
    g.setEdge(`n:${source}`, `n:${target}`, { width, height: lines.length * 18, labelpos: 'c' }, e.id);
  }
  dagreLayout(g);
  return new Map(
    graph.nodes.map((n) => {
      const { x, y } = g.node(`n:${n.id}`);
      const size = sizes.get(n.id)!;
      return [n.id, snapCenter({ x: x - size.width / 2, y: y - size.height / 2 }, size, grid)];
    }),
  );
}
