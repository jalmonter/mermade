import type { Graph, GraphSubgraph } from './parse';
import type { HandleSide, Layout, Point, Rect, Size } from './workspace';

export const DEFAULT_GRID = 16;

/**
 * Snaps a node so its center lands on the grid. Snapping corners instead would leave small kinks
 * in the edges between nodes of different sizes.
 */
export function snapCenter({ x, y }: Point, { width, height }: Size, grid = DEFAULT_GRID): Point {
  return {
    x: Math.round((x + width / 2) / grid) * grid - width / 2,
    y: Math.round((y + height / 2) / grid) * grid - height / 2,
  };
}

/** Keeps an offset along a side from running past the corners. */
export function clampOffset(offset: number, side: HandleSide, rect: Rect): number {
  const length = side === 'top' || side === 'bottom' ? rect.width : rect.height;
  const limit = Math.max(length / 2 - 12, 0);
  return Math.min(Math.max(offset, -limit), limit);
}

export const CONTAINER_PADDING = 24;
export const CONTAINER_TITLE = 28;

export function overlaps(a: Rect, b: Rect, gap = 0): boolean {
  return a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
}

/** The parts of the editor's state that decide where things are. */
export interface Drawn {
  graph?: Graph;
  layout: Layout;
  sizes: ReadonlyMap<string, Size>;
}

/** Where every card is that has been placed and measured. */
export function cardRects({ graph, layout, sizes }: Drawn): Map<string, Rect> {
  const rects = new Map<string, Rect>();
  for (const { id } of graph?.nodes ?? []) {
    const position = layout.nodes.get(id)?.position;
    const size = sizes.get(id);
    if (position && size) rects.set(id, { ...position, ...size });
  }
  return rects;
}

export interface Container {
  subgraph: GraphSubgraph;
  depth: number;
  rect: Rect;
}

/** Bounds of every subgraph with at least one placed member. Computed, never saved. */
export function containerRects(graph: Graph, nodeRects: Map<string, Rect>): Container[] {
  const children = new Map<string, GraphSubgraph[]>();
  for (const s of graph.subgraphs) {
    if (s.parentId) children.set(s.parentId, [...(children.get(s.parentId) ?? []), s]);
  }
  const out: Container[] = [];
  const visit = (subgraph: GraphSubgraph, depth: number): Rect | undefined => {
    const inner = [
      ...subgraph.nodeIds.map((id) => nodeRects.get(id)),
      ...(children.get(subgraph.id) ?? []).map((child) => visit(child, depth + 1)),
    ].filter((r) => r !== undefined);
    if (inner.length === 0) return undefined;
    const left = Math.min(...inner.map((r) => r.x)) - CONTAINER_PADDING;
    const top = Math.min(...inner.map((r) => r.y)) - CONTAINER_PADDING - CONTAINER_TITLE;
    const right = Math.max(...inner.map((r) => r.x + r.width)) + CONTAINER_PADDING;
    const bottom = Math.max(...inner.map((r) => r.y + r.height)) + CONTAINER_PADDING;
    const rect = { x: left, y: top, width: right - left, height: bottom - top };
    out.push({ subgraph, depth, rect });
    return rect;
  };
  for (const s of graph.subgraphs) if (!s.parentId) visit(s, 0);
  return out.sort((a, b) => a.depth - b.depth);
}

type HandlePair = { source: HandleSide; target: HandleSide };

/**
 * Picks the sides an edge connects. `parallelIndex` counts earlier edges between the same two
 * nodes in either direction, so parallel edges take different routes instead of overlapping.
 */
export function pickHandles(source: Rect, target: Rect, parallelIndex = 0): HandlePair {
  const dx = target.x + target.width / 2 - (source.x + source.width / 2);
  const dy = target.y + target.height / 2 - (source.y + source.height / 2);
  // Compare the free space between the boxes, not the centers: nodes are wider than tall.
  const gapX = Math.abs(dx) - (source.width + target.width) / 2;
  const gapY = Math.abs(dy) - (source.height + target.height) / 2;
  const horizontal = gapX >= gapY;
  const direct: HandlePair = horizontal
    ? dx >= 0
      ? { source: 'right', target: 'left' }
      : { source: 'left', target: 'right' }
    : dy >= 0
      ? { source: 'bottom', target: 'top' }
      : { source: 'top', target: 'bottom' };
  const around: HandlePair[] = horizontal
    ? [
        { source: 'bottom', target: 'bottom' },
        { source: 'top', target: 'top' },
      ]
    : [
        { source: 'right', target: 'right' },
        { source: 'left', target: 'left' },
      ];
  return [direct, ...around][parallelIndex % 3];
}
