import {
  borderLength,
  crossings,
  ignoredSettings,
  labelProblems,
  MIN_SHARED,
  passesBehind,
  routeArrows,
  routeInput,
  sharedLength,
  type Route,
} from './route';
import { overlaps, type Drawn } from './geometry';
import { groupsAround } from './groups';
import type { Graph } from './parse';
import type { HandleSide, Layout, Point, Rect } from './workspace';

/** What a diagram looks like, in words and numbers: for the command line, and for tools that can't see it. */

export const PROBLEM_KINDS = [
  'arrow-behind-card',
  'arrows-overlap',
  'arrow-on-border',
  'label-in-the-way',
  'cards-overlap',
  'text-wraps',
  'setting-ignored',
  'unknown-id',
] as const;
export interface Problem {
  kind: (typeof PROBLEM_KINDS)[number];
  /** The card or arrow to change. */
  id: string;
  message: string;
}

export interface Inspection {
  direction: Graph['direction'];
  size: { width: number; height: number };
  cards: (Rect & { id: string; title: string; group?: string })[];
  groups: (Rect & { id: string; title: string; inside?: string })[];
  arrows: {
    id: string;
    from: { id: string; side: HandleSide; offset: number };
    to: { id: string; side: HandleSide; offset: number };
    /** The corners of the arrow, from its start to its end. */
    points: Point[];
    lane?: number;
    label?: Rect & { text: string };
    /** Other arrows it crosses. Crossings are often fine, so they aren't problems. */
    crosses?: string[];
  }[];
  problems: Problem[];
}

interface Extra {
  /** How many lines the title takes on cards with a fixed width. */
  titleLines?: ReadonlyMap<string, number>;
  /** The layout as it was saved, which can have IDs that the diagram doesn't. */
  saved?: Layout;
}

export function inspect(state: Drawn, { titleLines = new Map(), saved = state.layout }: Extra = {}): Inspection {
  const { graph, layout, sizes } = state;
  if (!graph) throw new Error('The diagram has a syntax error.');
  const input = routeInput({ graph, layout, sizes });
  const { cards, groups } = input;
  const routes = [...routeArrows(input).values()];
  const problems: Problem[] = [];
  const report = (kind: Problem['kind'], id: string, message: string) => problems.push({ kind, id, message });
  const inside = new Map([...cards.keys()].map((id) => [id, groupsAround(graph, id)]));

  const list = [...cards];
  list.forEach(([id, rect], i) => {
    for (const [other, otherRect] of list.slice(i + 1)) {
      if (overlaps(rect, otherRect)) report('cards-overlap', id, `card "${id}" overlaps card "${other}"`);
    }
    for (const { subgraph, rect: groupRect } of groups) {
      if (inside.get(id)!.includes(subgraph.id) || !overlaps(rect, groupRect)) continue;
      report('cards-overlap', id, `card "${id}" overlaps group "${subgraph.id}", which it isn't in`);
    }
    const lines = titleLines.get(id) ?? 1;
    const width = layout.nodes.get(id)?.size?.width;
    if (width !== undefined && lines > 1)
      report('text-wraps', id, `card "${id}" wraps its title to ${lines} lines at width ${width}`);
  });

  routes.forEach((route, i) => {
    const { id, edge, line } = route;
    for (const [card, rect] of cards) {
      const isEnd = [card, ...inside.get(card)!].some((one) => one === edge.source || one === edge.target);
      if (!isEnd && passesBehind(line, rect)) report('arrow-behind-card', id, `${id} passes behind card "${card}"`);
    }
    for (const { subgraph, rect } of groups) {
      const length = Math.round(borderLength(line, rect));
      if (length > MIN_SHARED)
        report('arrow-on-border', id, `${id} runs along the border of group "${subgraph.id}" for ${length} units`);
    }
    for (const other of routes.slice(i + 1)) {
      const length = Math.round(sharedLength(line, other.line));
      if (length > MIN_SHARED && !isBranch(route, other)) {
        report('arrows-overlap', id, `${id} overlaps ${other.id} for ${length} units`);
      }
    }
    for (const text of ignoredSettings(route, layout.edges.get(id))) report('setting-ignored', id, `${id}: ${text}`);
    if (!route.label) return;
    const found = labelProblems(route, route.label, routes, input);
    const things = [
      ...found.cards.map((card) => `card "${card}"`),
      ...found.labels.map((other) => `the label of ${other}`),
      // Its label is reported already.
      ...found.arrows.filter((other) => !found.labels.includes(other)),
      ...found.groups.map((group) => `the border of group "${group}"`),
    ];
    if (things.length > 0) report('label-in-the-way', id, `the label of ${id} is on ${things.join(', ')}`);
  });

  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const edgeIds = new Set(graph.edges.map((e) => e.id));
  for (const id of saved.nodes.keys())
    if (!nodeIds.has(id)) report('unknown-id', id, `the layout has a card "${id}" that isn't in the diagram`);
  for (const id of saved.edges.keys())
    if (!edgeIds.has(id)) report('unknown-id', id, `the layout has an arrow "${id}" that isn't in the diagram`);

  const titles = new Map(graph.nodes.map((n) => [n.id, n]));
  const all = [
    ...cards.values(),
    ...groups.map((g) => g.rect),
    ...routes.flatMap(({ line, label }) => [
      ...(label ? [label] : []),
      ...line.points.map((p) => ({ ...p, width: 0, height: 0 })),
    ]),
  ];
  const span = (at: 'x' | 'y', size: 'width' | 'height') =>
    all.length === 0 ? 0 : Math.round(Math.max(...all.map((r) => r[at] + r[size])) - Math.min(...all.map((r) => r[at])));
  return {
    direction: graph.direction,
    size: { width: span('x', 'width'), height: span('y', 'height') },
    cards: list.map(([id, rect]) => ({ id, title: titles.get(id)!.title, group: titles.get(id)!.subgraphId, ...rounded(rect) })),
    groups: groups.map(({ subgraph: { id, title, parentId }, rect }) => ({ id, title, inside: parentId, ...rounded(rect) })),
    arrows: routes.map((route) => {
      const { id, edge, source, target, line, lane, label } = route;
      const crosses = routes.filter((other) => other !== route && crossings(line, other.line) > 0).map((other) => other.id);
      return {
        id,
        from: { id: edge.source, side: source.side, offset: tenth(route.sourceOffset) },
        to: { id: edge.target, side: target.side, offset: tenth(route.targetOffset) },
        points: line.points.map(({ x, y }) => ({ x: tenth(x), y: tenth(y) })),
        lane: lane ? tenth(lane) : undefined,
        label: label && { text: edge.label, ...rounded(label) },
        crosses: crosses.length > 0 ? crosses : undefined,
      };
    }),
    problems,
  };
}

/** Arrows that leave or reach a card at the same place are often drawn as one line that splits, which is easy to follow. */
function isBranch(a: Route, b: Route): boolean {
  const isPair = [a.edge.source, a.edge.target].sort().join('\n') === [b.edge.source, b.edge.target].sort().join('\n');
  const isSame = (p: Point, q: Point) => p.x === q.x && p.y === q.y;
  return !isPair && (isSame(a.source.at, b.source.at) || isSame(a.target.at, b.target.at));
}

const tenth = (value: number) => Math.round(value * 10) / 10 + 0;
const rounded = ({ x, y, width, height }: Rect): Rect => ({
  x: tenth(x),
  y: tenth(y),
  width: tenth(width),
  height: tenth(height),
});
