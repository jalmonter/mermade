import { containerRects, overlaps } from './geometry';
import { groupsAround, nodesInGroup } from './groups';
import type { Graph } from './parse';
import type { Point, Rect } from './workspace';

/**
 * Decides which group a dragged card ends up in. A group's box follows its cards, so during a drag
 * the boxes from before it are used. Otherwise a card could never leave.
 */
export interface Drag {
  /** The dragged cards, where they were. */
  from: ReadonlyMap<string, Rect>;
  /** Outer groups first. Leaves out groups that move along, because all their cards are dragged. */
  groups: ReadonlyMap<string, Rect>;
}

export function startOfDrag(graph: Graph, rects: Map<string, Rect>, ids: Iterable<string>): Drag {
  const from = new Map([...ids].flatMap((id) => (rects.has(id) ? [[id, rects.get(id)!]] : [])));
  const groups = containerRects(graph, rects).filter(
    ({ subgraph }) => !nodesInGroup(graph, subgraph.id).every((id) => from.has(id)),
  );
  return { from, groups: new Map(groups.map(({ subgraph, rect }) => [subgraph.id, rect])) };
}

/** The innermost group at a point. */
export function groupAt(groups: ReadonlyMap<string, Rect>, { x, y }: Point): string | undefined {
  return [...groups].findLast(([, r]) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height)?.[0];
}

const centerOf = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** The new group of every card that changes groups, or `undefined` for none. */
export function dropTargets(
  graph: Graph,
  { from, groups }: Drag,
  rects: ReadonlyMap<string, Rect>,
): Map<string, string | undefined> {
  const targets = new Map<string, string | undefined>();
  for (const [id, before] of from) {
    const rect = rects.get(id);
    const around = groupsAround(graph, id);
    if (!rect || (around.length > 0 && !groups.has(around[0]))) continue;
    const over = groupAt(groups, centerOf(rect));
    const isInside = over !== undefined && !around.includes(over);
    // It was already on top of that group without being in it.
    if (isInside && over === groupAt(groups, centerOf(before))) continue;
    // A card only leaves once it is completely outside, so a small move doesn't take it out.
    const to = isInside ? over : around.find((group) => overlaps(groups.get(group)!, rect));
    if (to !== around[0]) targets.set(id, to);
  }
  return targets;
}
