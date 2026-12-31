import { DEFAULT_GRID, overlaps } from './geometry';
import { groupsAround } from './groups';
import type { Direction, Graph } from './parse';
import { firstFree, placeNodes } from './place';
import type { EdgeLayout, Layout, NodeLayout, Point, Rect, Size } from './workspace';

type Axis = 'x' | 'y';
const LENGTH = { x: 'width', y: 'height' } as const;
const OTHER = { x: 'y', y: 'x' } as const;
const center = (r: Rect, axis: Axis) => r[axis] + r[LENGTH[axis]] / 2;
const end = (r: Rect, axis: Axis) => r[axis] + r[LENGTH[axis]];

export function boundsOf(rects: Iterable<Rect>): Rect {
  const all = [...rects];
  const [x, y] = [Math.min(...all.map((r) => r.x)), Math.min(...all.map((r) => r.y))];
  return { x, y, width: Math.max(...all.map((r) => end(r, 'x'))) - x, height: Math.max(...all.map((r) => end(r, 'y'))) - y };
}

export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

export function align(rects: ReadonlyMap<string, Rect>, to: Alignment, grid = DEFAULT_GRID): Map<string, Point> {
  const axis: Axis = to === 'left' || to === 'center' || to === 'right' ? 'x' : 'y';
  const around = boundsOf(rects.values());
  // On the grid, so that other cards can line up with these.
  const middle = Math.round(center(around, axis) / grid) * grid;
  return new Map(
    [...rects].map(([id, r]) => {
      const at =
        to === 'left' || to === 'top'
          ? around[axis]
          : to === 'right' || to === 'bottom'
            ? end(around, axis) - r[LENGTH[axis]]
            : middle - r[LENGTH[axis]] / 2;
      return [id, { x: r.x, y: r.y, [axis]: at }];
    }),
  );
}

/** Makes the space between cards equal. The outermost two stay. */
export function distribute(rects: ReadonlyMap<string, Rect>, axis: Axis): Map<string, Point> {
  const sorted = [...rects].sort(([, a], [, b]) => center(a, axis) - center(b, axis));
  const used = sorted.reduce((sum, [, r]) => sum + r[LENGTH[axis]], 0);
  const first = sorted[0][1];
  const last = sorted[sorted.length - 1][1];
  const gap = (end(last, axis) - first[axis] - used) / (sorted.length - 1);
  let at = first[axis];
  return new Map(
    sorted.map(([id, r]) => {
      const position = { x: r.x, y: r.y, [axis]: Math.round(at) };
      at += r[LENGTH[axis]] + gap;
      return [id, r === first || r === last ? { x: r.x, y: r.y } : position];
    }),
  );
}

/** How far to move so that it lines up with something close by. Centers come first, because they keep arrows straight. */
export function pull(moving: Rect, others: readonly Rect[], reach: number): Partial<Point> {
  const nearest = (axis: Axis): number | undefined => {
    const centers = others.map((o) => center(o, axis) - center(moving, axis));
    const sides = others.flatMap((o) => [o[axis] - moving[axis], end(o, axis) - end(moving, axis)]);
    for (const distances of [centers, sides]) {
      const [best] = distances.filter((d) => Math.abs(d) <= reach).sort((a, b) => Math.abs(a) - Math.abs(b));
      if (best !== undefined) return best;
    }
    return undefined;
  };
  return { x: nearest('x'), y: nearest('y') };
}

/** A line at one x or y, running along the other axis. */
export interface Guide {
  axis: Axis;
  at: number;
  from: number;
  to: number;
}

/** Lines through everything that a card is lined up with. */
export function guidesFor(moving: Rect, others: readonly Rect[]): Guide[] {
  const along = (axis: Axis, read: (r: Rect) => number): Guide[] => {
    const same = others.filter((o) => Math.abs(read(o) - read(moving)) < 0.5);
    if (same.length === 0) return [];
    const { [OTHER[axis]]: from, [LENGTH[OTHER[axis]]]: length } = boundsOf([moving, ...same]);
    return [{ axis, at: read(moving), from, to: from + length }];
  };
  return (['x', 'y'] as const).flatMap((axis) => {
    const middle = along(axis, (r) => center(r, axis));
    // Cards of the same size would get three lines.
    return middle.length > 0 ? middle : [...along(axis, (r) => r[axis]), ...along(axis, (r) => end(r, axis))];
  });
}

/** A new arrangement that is only shown so far. */
export interface Arrangement extends Pick<Layout, 'nodes' | 'edges'> {
  /** What it was made from. It means nothing once this has changed. */
  from: Pick<Layout, 'nodes' | 'edges'> & { source: string };
  /** Missing if it stays the same. */
  direction?: Direction;
  /** The cards it is about. Missing for the whole diagram. */
  ids?: ReadonlySet<string>;
}

/**
 * Arranges cards from scratch: all of them, or only `ids`, which stay around where they are. Arrows go back to
 * automatic sides, since the chosen ones were for the old places.
 */
export function tidy(
  graph: Graph,
  layout: Layout,
  sizes: ReadonlyMap<string, Size>,
  ids?: ReadonlySet<string>,
): Pick<Layout, 'nodes' | 'edges'> {
  const moved = ids ?? new Set(graph.nodes.map((n) => n.id));
  const part = ids ? partOf(graph, ids) : graph;
  const placed = placeNodes({ graph: part, sizes: new Map(sizes), fixed: new Map(), remembered: new Map(), grid: layout.grid });
  const shift = ids ? shiftBack(graph, layout, sizes, placed) : { x: 0, y: 0 };

  const nodes = new Map<string, NodeLayout>(layout.nodes);
  for (const [id, { x, y }] of placed) nodes.set(id, { ...nodes.get(id), position: { x: x + shift.x, y: y + shift.y } });

  const edges = new Map<string, EdgeLayout>();
  const ends = new Map(graph.edges.map((e) => [e.id, e]));
  const isMoved = (end: string) =>
    moved.has(end) || graph.nodes.some((n) => moved.has(n.id) && groupsAround(graph, n.id).includes(end));
  for (const [id, entry] of layout.edges) {
    const edge = ends.get(id);
    const [source, target] = edge ? [isMoved(edge.source), isMoved(edge.target)] : [false, false];
    const next = { ...entry };
    if (source) {
      delete next.sourceHandle;
      delete next.sourceOffset;
    }
    if (target) {
      delete next.targetHandle;
      delete next.targetOffset;
    }
    if (source || target) delete next.lane;
    if (source && target) delete next.labelOffset;
    if (Object.keys(next).length > 0) edges.set(id, next);
  }
  return { nodes, edges };
}

function partOf(graph: Graph, ids: ReadonlySet<string>): Graph {
  const nodes = graph.nodes.filter((n) => ids.has(n.id));
  const groups = new Set(nodes.flatMap((n) => groupsAround(graph, n.id)));
  const has = (end: string) => ids.has(end) || groups.has(end);
  return {
    ...graph,
    nodes,
    edges: graph.edges.filter((e) => has(e.source) && has(e.target)),
    subgraphs: graph.subgraphs
      .filter((s) => groups.has(s.id))
      .map((s) => ({ ...s, nodeIds: s.nodeIds.filter((id) => ids.has(id)) })),
  };
}

/** Puts the middle where it was, or beside that if other cards are in the way. */
function shiftBack(graph: Graph, layout: Layout, sizes: ReadonlyMap<string, Size>, placed: ReadonlyMap<string, Point>): Point {
  const grid = layout.grid ?? DEFAULT_GRID;
  const before = (id: string): Rect => ({ ...layout.nodes.get(id)!.position!, ...sizes.get(id)! });
  const old = boundsOf([...placed.keys()].map(before));
  const after = [...placed].map(([id, at]): Rect => ({ ...at, ...sizes.get(id)! }));
  const next = boundsOf(after);
  const by = (axis: Axis) => Math.round((center(old, axis) - center(next, axis)) / grid) * grid;
  const shift = { x: by('x'), y: by('y') };
  const others = graph.nodes.filter((n) => !placed.has(n.id)).map((n) => before(n.id));
  const isBlocked = after.some((r) =>
    others.some((o) => overlaps(o, { ...r, x: r.x + shift.x, y: r.y + shift.y }, DEFAULT_GRID)),
  );
  if (!isBlocked) return shift;
  const isHorizontal = graph.direction === 'LR' || graph.direction === 'RL';
  const start = { x: next.x + shift.x, y: next.y + shift.y };
  const size = { width: next.width, height: next.height };
  const free = firstFree(start, size, others, isHorizontal, grid);
  return { x: free.x - next.x, y: free.y - next.y };
}
