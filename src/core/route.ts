import { getSmoothStepPath, type Position } from '@xyflow/system';
import { cardRects, clampOffset, containerRects, overlaps, pickHandles, type Container, type Drawn } from './geometry';
import { groupsAround } from './groups';
import type { Graph, GraphEdge } from './parse';
import { nodeAppearance, type Styling } from './styles';
import { outline } from './outline';
import type { Shape } from './shapes';
import { HANDLES, type EdgeLayout, type HandleSide, type Point, type Rect, type Size } from './workspace';

/**
 * Where arrows and their labels go. The canvas and the command line both use this, so what is checked is what is drawn.
 * Anything saved for an arrow is kept. The rest is chosen here: arrows go around cards, arrows between the same two
 * cards stay apart, and labels move along their arrow to where they can be read.
 */

/** Shapes that arrows can only meet at the middle of a side. */
const POINTED: ReadonlySet<Shape> = new Set<Shape>(['diamond', 'circle', 'doublecircle']);
const SELF_LOOP = { source: 'right', target: 'bottom' } as const;
/** How far an arrow runs straight out of a card before it can turn. */
const STUB = 20;
const MIN_STUB = 8;
/** Arrows end this far from the card, where the canvas has its anchors. */
const ANCHOR_GAP = 3;
/** How close to a card counts as behind it. */
const CLEARANCE = 4;
/** How far from a card an arrow that goes around it stays. */
const DETOUR = 16;
/** Between two arrows that would share a line. Leaves room for their labels. */
const LANE_GAP = 28;
/** Shorter stretches on the same line are hard to see. */
export const MIN_SHARED = 24;
const LINE_HEIGHT = 20;
const LABEL_PADDING = 16;

export interface End {
  at: Point;
  side: HandleSide;
}
export interface Line {
  /** An SVG path with rounded corners. */
  path: string;
  /** Its corners, from the start to the end. */
  points: Point[];
  /** Where a label goes unless there is a reason to move it. */
  middle: Point;
  /** The direction in which its lane moves. Missing for arrows with nothing to move. */
  axis?: 'x' | 'y';
}
export interface Route {
  id: string;
  edge: GraphEdge;
  source: End;
  target: End;
  sourceOffset: number;
  targetOffset: number;
  lane: number;
  line: Line;
  /** From the middle of the arrow to its label. */
  labelShift: Point;
  /** About how much room the label takes. Missing without a label. */
  label?: Rect;
}

const outward = (side: HandleSide) => (side === 'right' || side === 'bottom' ? 1 : -1);
const isUpright = (side: HandleSide) => side === 'top' || side === 'bottom';

/** The sides an arrow connects unless there is a reason to use others. `count` is how many arrows the two cards already have. */
export const usualSides = (source: Rect, target: Rect, isLoop: boolean, count: number) =>
  isLoop ? SELF_LOOP : pickHandles(source, target, count);

/** Draws one arrow. `lane` moves its middle stretch to the right or down. */
export const drawLine = (source: End, target: End, lane = 0): Line => pen(source, target)(lane);

/** Draws an arrow between two fixed ends in any lane. Trying many lanes is much quicker than starting over for each. */
function pen(source: End, target: End): (lane: number) => Line {
  const axis = isUpright(source.side) ? 'y' : 'x';
  const isFacing = isUpright(source.side) === isUpright(target.side) && source.side !== target.side;
  const gap = (target.at[axis] - source.at[axis]) * outward(source.side);
  const params = {
    sourceX: source.at.x,
    sourceY: source.at.y,
    sourcePosition: source.side as Position,
    targetX: target.at.x,
    targetY: target.at.y,
    targetPosition: target.side as Position,
    // Between cards that are close together, two full ones would pass each other and the arrow would double back.
    offset: isFacing && gap > 0 ? Math.min(STUB, gap * 0.4) : STUB,
  };
  type Options = { offset?: number; centerX?: number; centerY?: number };
  const finish = (options: Options, axis?: 'x' | 'y'): Line => {
    const [sharp, x, y] = getSmoothStepPath({ ...params, ...options, borderRadius: 0 });
    let path: string | undefined;
    return {
      // Most lines are only tried, and never drawn.
      get path() {
        return (path ??= getSmoothStepPath({ ...params, ...options, borderRadius: 14 })[0]);
      },
      points: corners(sharp),
      middle: { x, y },
      axis,
    };
  };
  if (source.side === target.side) {
    return (lane) => finish({ offset: Math.max(MIN_STUB, STUB + lane * outward(source.side)) }, axis);
  }
  const usual = finish({});
  if (isUpright(source.side) !== isUpright(target.side)) return () => usual;
  // Which of the two moves it depends on where the cards are, so see what makes a difference.
  const { x, y } = usual.middle;
  const isMoved = (options: Options) => JSON.stringify(finish(options).points) !== JSON.stringify(usual.points);
  if (isMoved({ centerX: x + LANE_GAP })) return (lane) => finish({ centerX: x + lane }, 'x');
  if (isMoved({ centerY: y + LANE_GAP })) return (lane) => finish({ centerY: y + lane }, 'y');
  return () => usual;
}

/** The points of a path without rounding, leaving out those in the middle of a straight stretch. */
function corners(path: string): Point[] {
  const numbers = (path.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi) ?? []).map(Number);
  const out: Point[] = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    const point = { x: numbers[i], y: numbers[i + 1] };
    const [a, b] = out.slice(-2);
    if (out.length > 0 && isSame(out.at(-1)!, point)) continue;
    if (b && ((a.x === b.x && b.x === point.x) || (a.y === b.y && b.y === point.y))) out.pop();
    out.push(point);
  }
  return out;
}
const isSame = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

type Segment = [Point, Point];
const segmentsOf = ({ points }: Line): Segment[] => points.slice(1).map((point, i) => [points[i], point]);
const lengthOf = (line: Line) => segmentsOf(line).reduce((sum, [a, b]) => sum + Math.abs(a.x - b.x) + Math.abs(a.y - b.y), 0);
const boxOf = ([a, b]: Segment): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});
export function passesBehind({ points }: Line, { x, y, width, height }: Rect): boolean {
  // Called for every card and every line that is tried, so it makes no objects.
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const isBeside = Math.min(a.x, b.x) >= x + width + CLEARANCE || Math.max(a.x, b.x) <= x - CLEARANCE;
    if (!isBeside && Math.min(a.y, b.y) < y + height + CLEARANCE && Math.max(a.y, b.y) > y - CLEARANCE) return true;
  }
  return false;
}

/** How far two arrows run on the same line, or closer together than `near`. The default is what looks like one line. */
export function sharedLength(a: Line, b: Line, near = 4): number {
  let shared = 0;
  for (const s of segmentsOf(a).map(boxOf)) {
    for (const t of segmentsOf(b).map(boxOf)) {
      const width = Math.min(s.x + s.width, t.x + t.width) - Math.max(s.x, t.x);
      const height = Math.min(s.y + s.height, t.y + t.height) - Math.max(s.y, t.y);
      if (s.height === 0 && t.height === 0 && Math.abs(s.y - t.y) < near) shared += Math.max(width, 0);
      if (s.width === 0 && t.width === 0 && Math.abs(s.x - t.x) < near) shared += Math.max(height, 0);
    }
  }
  return shared;
}

/** How far an arrow runs along the border of a group, where it is hard to tell from it. */
export function borderLength(line: Line, { x, y, width, height }: Rect): number {
  const [right, bottom] = [x + width, y + height];
  const corners = [
    { x, y },
    { x: right, y },
    { x: right, y: bottom },
    { x, y: bottom },
    { x, y },
  ];
  return sharedLength(line, { path: '', points: corners, middle: { x, y } });
}

export function crossings(a: Line, b: Line): number {
  const isCrossed = (h: Rect, v: Rect) =>
    h.height === 0 && v.width === 0 && v.x > h.x && v.x < h.x + h.width && h.y > v.y && h.y < v.y + v.height;
  const [s, t] = [segmentsOf(a).map(boxOf), segmentsOf(b).map(boxOf)];
  return s.reduce((sum, one) => sum + t.filter((other) => isCrossed(one, other) || isCrossed(other, one)).length, 0);
}

/** An estimate, so that labels go to the same place wherever they are drawn. */
export function labelSize(text: string): Size {
  const lines = text.split('\n');
  return { width: Math.max(...lines.map((l) => [...l].length)) * 7.3 + LABEL_PADDING, height: lines.length * LINE_HEIGHT };
}
const labelBox = ({ width, height }: Size, center: Point): Rect => ({
  x: center.x - width / 2,
  y: center.y - height / 2,
  width,
  height,
});

const anchor = (rect: Rect, side: HandleSide, offset: number, shape: Shape = 'rect'): End => {
  const [x, y] = [rect.x + rect.width / 2, rect.y + rect.height / 2];
  const inset = shape === 'rect' || shape === 'round' ? 0 : (outline(shape, rect).insets?.[side] ?? 0);
  const reach = (isUpright(side) ? rect.height : rect.width) / 2 + ANCHOR_GAP - inset;
  const out = reach * outward(side);
  return { side, at: isUpright(side) ? { x: x + offset, y: y + out } : { x: x + out, y: y + offset } };
};

export interface RouteInput {
  graph: Graph;
  edges: ReadonlyMap<string, EdgeLayout>;
  styling?: Styling;
  /** Every card that has been placed and measured. */
  cards: ReadonlyMap<string, Rect>;
  groups: readonly Container[];
}

/** What `routeArrows` needs, from the editor's state. */
export function routeInput(state: Drawn & { graph: Graph }): RouteInput {
  const cards = cardRects(state);
  const { graph, layout } = state;
  return { graph, edges: layout.edges, styling: layout, cards, groups: containerRects(graph, cards) };
}

/** The routes of all the arrows that are drawn, by ID. */
export function routeArrows(input: RouteInput): Map<string, Route> {
  const routes = new Map<string, Route>();
  const pairs = new Map<string, Route[]>();
  const pick = router(input);
  for (const edge of input.graph.edges) {
    const pair = JSON.stringify([edge.source, edge.target].sort());
    const before = pairs.get(pair) ?? [];
    const route = pick(edge, before);
    if (!route) continue;
    pairs.set(pair, [...before, route]);
    routes.set(edge.id, route);
  }
  placeLabels([...routes.values()], input);
  return routes;
}

function router({ graph, edges, styling, cards, groups }: RouteInput) {
  const ends = new Map<string, Rect>([...cards, ...groups.map(({ subgraph, rect }): [string, Rect] => [subgraph.id, rect])]);
  const shapes = new Map(graph.nodes.map((n) => [n.id, nodeAppearance(n, styling).shape]));
  const isPointed = (id: string) => POINTED.has(shapes.get(id) ?? 'rect');
  const around = new Map(graph.nodes.map((n) => [n.id, new Set([n.id, ...groupsAround(graph, n.id)])]));

  return (edge: GraphEdge, parallel: Route[]): Route | undefined => {
    const [source, target] = [ends.get(edge.source), ends.get(edge.target)];
    if (!source || !target || edge.stroke === 'invisible') return undefined;
    const saved = edges.get(edge.id);
    const isLoop = edge.source === edge.target;
    const auto = usualSides(source, target, isLoop, parallel.length);
    /** Prepares an arrow between two sides, to draw it in different lanes. */
    const connect = (from: HandleSide, to: HandleSide, shift = 0) => {
      const sourceOffset = isPointed(edge.source) ? 0 : clampOffset(saved?.sourceOffset ?? shift, from, source);
      const targetOffset = isPointed(edge.target) ? 0 : clampOffset(saved?.targetOffset ?? shift, to, target);
      const a = anchor(source, from, sourceOffset, shapes.get(edge.source));
      const b = anchor(target, to, targetOffset, shapes.get(edge.target));
      const draw = pen(a, b);
      const labelShift = { x: 0, y: 0 };
      return (lane: number): Route => {
        const line = draw(lane);
        return { id: edge.id, edge, source: a, target: b, sourceOffset, targetOffset, lane, line, labelShift };
      };
    };
    const usual = connect(saved?.sourceHandle ?? auto.source, saved?.targetHandle ?? auto.target)(saved?.lane ?? 0);
    if (isLoop || saved?.lane !== undefined) return usual;

    // An arrow that ends at a group may be next to the cards in it.
    const others = [...cards].flatMap(([id, rect]) =>
      around.get(id)?.has(edge.source) || around.get(id)?.has(edge.target) ? [] : [rect],
    );
    /** Stops counting at `most`, since a line that is behind more cards than another has lost already. */
    const hits = (route: Route, most = Infinity) => {
      let count = 0;
      for (const rect of others) if (passesBehind(route.line, rect) && ++count >= most) break;
      return count;
    };
    const onBorders = (one: Route) => groups.filter(({ rect }) => borderLength(one.line, rect) > MIN_SHARED).length;
    const withLanes = (from: HandleSide, to: HandleSide, most: number) => {
      const draw = connect(from, to);
      const route = draw(0);
      return [route, ...lanesAround(route, others, most).map(draw)];
    };
    const best = (options: Route[]) => {
      const found = { route: options[0], hits: Infinity, cost: Infinity };
      for (const route of options) {
        const count = hits(route, found.hits + 1);
        if (count > found.hits) continue;
        const cost = onBorders(route) * 1e4 + lengthOf(route.line) + route.line.points.length * 40;
        if (count < found.hits || cost < found.cost) Object.assign(found, { route, hits: count, cost });
      }
      return found.route;
    };

    let route = usual;
    if (hits(route) > 0) route = best(withLanes(route.source.side, route.target.side, 24));
    if (hits(route) > 0 && !(saved?.sourceHandle && saved.targetHandle)) {
      const from = saved?.sourceHandle ? [saved.sourceHandle] : HANDLES;
      const to = saved?.targetHandle ? [saved.targetHandle] : HANDLES;
      const found = best([route, ...from.flatMap((a) => to.flatMap((b) => withLanes(a, b, 6)))]);
      if (hits(found) < hits(route)) route = found;
    }
    const isShared = (one: Route, near?: number) =>
      parallel.some((other) => sharedLength(one.line, other.line, near) > MIN_SHARED);
    // Someone may have put both arrows close together on purpose.
    const isChosen = saved?.sourceHandle ?? saved?.targetHandle ?? saved?.sourceOffset ?? saved?.targetOffset;
    if (!isShared(route, isChosen === undefined ? LINE_HEIGHT : undefined)) return route;
    // Moving both ends keeps the arrows apart all the way. The middle may have to move too.
    const { source: start, target: end, lane: from } = route;
    const apart = [1, -1, 2, -2, 3, -3].flatMap((n) => {
      const moved = connect(start.side, end.side, n * LANE_GAP);
      const straight = connect(start.side, end.side);
      const lanes = [from, from + n * LANE_GAP, from - n * LANE_GAP].filter((lane) => canMove(route, lane));
      return [...lanes.map(moved), ...lanes.slice(1, 2).map(straight)];
    });
    const usable = apart.filter((one) => !isShared(one) && hits(one) <= hits(route));
    // With room for a label between them, if possible.
    const roomy = usable.filter((one) => !isShared(one, LINE_HEIGHT));
    const free = roomy.length > 0 ? roomy : usable;
    const crossed = (one: Route) => parallel.reduce((sum, other) => sum + crossings(one.line, other.line), onBorders(one));
    return free.length > 0 ? free.reduce((a, b) => (crossed(b) < crossed(a) ? b : a)) : route;
  };
}

/** An arrow that turns around can only move away from its cards, or it would run right along them. */
const canMove = ({ source, target }: Route, lane: number) => source.side !== target.side || lane * outward(source.side) >= 0;

/** Lanes that run just past a card, with the smallest changes first. */
function lanesAround(route: Route, cards: Rect[], most: number): number[] {
  const { axis, middle } = route.line;
  if (!axis) return [];
  const at = middle[axis];
  const lanes = cards.flatMap((r) => [r[axis] - DETOUR, r[axis] + (axis === 'x' ? r.width : r.height) + DETOUR]);
  const nearest = [...new Set(lanes.map((lane) => Math.round(lane - at)))].sort((a, b) => Math.abs(a) - Math.abs(b));
  return nearest.filter((lane) => lane !== 0 && canMove(route, lane)).slice(0, most);
}

/** Saved settings that can't have the effect they were meant to have, in words for the user. */
export function ignoredSettings(route: Route, saved: EdgeLayout = {}): string[] {
  const out: string[] = [];
  for (const end of ['source', 'target'] as const) {
    const asked = saved[`${end}Offset`];
    const used = Math.round(route[`${end}Offset`]);
    if (asked === undefined || Math.abs(asked - used) < 1) continue;
    const name = end === 'source' ? 'start' : 'end';
    out.push(`its ${name} can't shift by ${asked}, because the side is too short, so it shifts by ${used}`);
  }
  if (saved.lane && !route.line.axis) out.push('it has no middle stretch that can move');
  return out;
}

const BORDER = 1;

/** The four sides of a group, as thin boxes. */
const bordersOf = ({ x, y, width, height }: Rect): Rect[] => [
  { x, y, width, height: BORDER },
  { x, y: y + height, width, height: BORDER },
  { x, y, width: BORDER, height },
  { x: x + width, y, width: BORDER, height },
];

/** What is in the way of a label. */
export function labelProblems(
  route: Route,
  box: Rect,
  routes: readonly Route[],
  { cards, groups }: Omit<RouteInput, 'graph' | 'edges'>,
) {
  const others = routes.filter((other) => other !== route);
  return {
    cards: [...cards].filter(([, rect]) => overlaps(box, rect)).map(([id]) => id),
    labels: others.filter((other) => other.label && overlaps(box, other.label)).map((other) => other.id),
    arrows: others.filter((other) => segmentsOf(other.line).some((s) => overlaps(boxOf(s), box))).map((other) => other.id),
    groups: groups.filter(({ rect }) => bordersOf(rect).some((side) => overlaps(side, box))).map(({ subgraph }) => subgraph.id),
  };
}

function placeLabels(routes: Route[], input: RouteInput): void {
  for (const route of routes) {
    if (!route.edge.label) continue;
    const { x, y } = input.edges.get(route.id)?.labelOffset ?? { x: 0, y: 0 };
    const { middle } = route.line;
    route.labelShift = { x, y };
    route.label = labelBox(labelSize(route.edge.label), { x: middle.x + x, y: middle.y + y });
  }
  const cards = [...input.cards.values()].map((box) => ({ box, cost: 20 }));
  const borders = input.groups.flatMap(({ rect }) => bordersOf(rect).map((box) => ({ box, cost: 1 })));
  const lines = routes.map((route) => ({ route, boxes: segmentsOf(route.line).map((s) => ({ box: boxOf(s), cost: 5 })) }));
  for (const route of routes) {
    const { label, line } = route;
    if (!label || input.edges.get(route.id)?.labelOffset) continue;
    const others = lines.filter((other) => other.route !== route);
    const labels = others.flatMap((other) => (other.route.label ? [{ box: other.route.label, cost: 20 }] : []));
    // Everything that a label on this arrow could touch.
    const [xs, ys] = [line.points.map((p) => p.x), line.points.map((p) => p.y)];
    const [left, top] = [Math.min(...xs) - label.width / 2, Math.min(...ys) - label.height / 2];
    const reach = {
      x: left,
      y: top,
      width: Math.max(...xs) + label.width / 2 - left,
      height: Math.max(...ys) + label.height / 2 - top,
    };
    const near = [...cards, ...borders, ...labels, ...others.flatMap((other) => other.boxes)].filter(({ box }) =>
      overlaps(box, reach),
    );
    const costOf = (box: Rect) => near.reduce((sum, other) => (overlaps(box, other.box) ? sum + other.cost : sum), 0);
    let lowest = costOf(label);
    if (lowest === 0) continue;
    for (const at of placesAlong(line)) {
      const box = labelBox(label, at);
      const cost = costOf(box);
      if (cost >= lowest) continue;
      lowest = cost;
      route.label = box;
      route.labelShift = { x: at.x - line.middle.x, y: at.y - line.middle.y };
      if (cost === 0) break;
    }
  }
}

/** Places on an arrow, with those closest to its middle first. */
function placesAlong({ middle, ...line }: Line): Point[] {
  const places = segmentsOf({ ...line, middle }).flatMap(([a, b]) => {
    const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    const steps = Math.min(Math.floor(length / 12), 40);
    return Array.from({ length: Math.max(steps - 1, 0) }, (_, i) => {
      const part = (i + 1) / steps;
      return { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part };
    });
  });
  const far = (p: Point) => Math.abs(p.x - middle.x) + Math.abs(p.y - middle.y);
  return places.sort((a, b) => far(a) - far(b));
}
