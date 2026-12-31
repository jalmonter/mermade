import { containerRects, cardRects } from './geometry';
import type { WorkspaceStore } from './store';
import { HANDLES, type EdgeLayout, type HandleSide, type Point, type Rect } from './workspace';

/** Layout changes that are described instead of dragged, for the command line and for AI models. */

export interface CardEdit {
  card: string;
  /** The top left corner. */
  x?: number;
  y?: number;
  /** Puts the card next to another card or group, with their centers in line. */
  side?: HandleSide;
  of?: string;
  gap?: number;
  /** Null makes the size automatic again. */
  width?: number | null;
  height?: number | null;
}
export interface ArrowEdit {
  arrow: string;
  /** A side with an optional shift along it, such as `right` or `right-26`. Null makes it automatic again. */
  from?: string | null;
  to?: string | null;
  lane?: number | null;
  /** How far the label moves from the middle of the arrow. */
  label?: Point | null;
}
export type Edit = CardEdit | ArrowEdit;

const DEFAULT_GAP = 64;
let lastKey = 0;

/** Checks data from outside. Throws an Error with a readable message, so that a typo never does something else. */
export function readEdit(value: unknown): Edit {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('each edit must be an object');
  const raw = value as Record<string, unknown>;
  const isCard = typeof raw.card === 'string';
  if (isCard === (typeof raw.arrow === 'string')) throw new Error('each edit needs either a "card" or an "arrow"');
  const known = isCard ? ['card', 'x', 'y', 'side', 'of', 'gap', 'width', 'height'] : ['arrow', 'from', 'to', 'lane', 'label'];
  const unknown = Object.keys(raw).find((key) => !known.includes(key));
  if (unknown) throw new Error(`an edit of ${isCard ? 'a card' : 'an arrow'} can't have "${unknown}", only ${known.join(', ')}`);
  const number = (key: string, holder = raw, canBeNull = false) => {
    const found = holder[key];
    if (found === undefined || (canBeNull && found === null)) return;
    if (typeof found !== 'number' || !Number.isFinite(found)) throw new Error(`"${key}" must be a number`);
  };
  if (isCard) {
    for (const key of ['x', 'y', 'gap']) number(key);
    for (const key of ['width', 'height']) {
      number(key, raw, true);
      if (typeof raw[key] === 'number' && raw[key] < 24) throw new Error(`"${key}" must be at least 24`);
    }
    if ((raw.side === undefined) !== (raw.of === undefined)) throw new Error('"side" and "of" go together');
    if (raw.side !== undefined && !HANDLES.includes(raw.side as HandleSide))
      throw new Error(`"side" must be one of ${HANDLES.join(', ')}`);
    if (raw.of !== undefined && typeof raw.of !== 'string') throw new Error('"of" must be the ID of a card or a group');
    if (raw.gap !== undefined && raw.of === undefined) throw new Error('"gap" needs "side" and "of"');
    if (raw.of !== undefined && (raw.x !== undefined || raw.y !== undefined))
      throw new Error('use either "x" and "y", or "side" and "of"');
    return raw as unknown as CardEdit;
  }
  number('lane', raw, true);
  for (const key of ['from', 'to']) if (raw[key] !== undefined && raw[key] !== null) readEnd(raw[key]);
  if (raw.label !== undefined && raw.label !== null) {
    const label = raw.label as Record<string, unknown>;
    number('x', label);
    number('y', label);
    if (label.x === undefined || label.y === undefined) throw new Error('"label" needs an "x" and a "y"');
  }
  return raw as unknown as ArrowEdit;
}

function readEnd(text: unknown): { side: HandleSide; offset?: number } {
  const [, side, offset] = /^(top|right|bottom|left)([+-]\d+(?:\.\d+)?)?$/.exec(String(text)) ?? [];
  if (!side)
    throw new Error(`"${String(text)}" isn't a side. Use one of ${HANDLES.join(', ')}, with a shift if you like: right-26`);
  return { side: side as HandleSide, offset: offset === undefined ? undefined : Number(offset) };
}

/** Changes the size of a card, which moves nothing. The new size has to be measured before anything goes next to it. */
export function applySize(store: WorkspaceStore, edit: Edit): void {
  if (!('card' in edit) || (edit.width === undefined && edit.height === undefined)) return;
  needCard(store, edit.card);
  const size = {
    ...(edit.width !== undefined && { width: edit.width ?? undefined }),
    ...(edit.height !== undefined && { height: edit.height ?? undefined }),
  };
  store.patchNode(edit.card, { size }, `edit:${++lastKey}`);
}

/** Moves a card, or changes an arrow. */
export function applyEdit(store: WorkspaceStore, edit: Edit): void {
  const { graph, layout } = store.getState();
  if ('card' in edit) {
    needCard(store, edit.card);
    const at = target(store, edit);
    if (at) store.moveNodes([[edit.card, at]], `edit:${++lastKey}`);
    return;
  }
  if (!graph?.edges.some((e) => e.id === edit.arrow)) {
    throw new Error(`There is no arrow "${edit.arrow}". There are ${graph?.edges.map((e) => e.id).join(', ') || 'none'}.`);
  }
  const patch: EdgeLayout = {};
  for (const [key, end] of [
    ['from', 'source'],
    ['to', 'target'],
  ] as const) {
    if (edit[key] === undefined) continue;
    const { side, offset } = edit[key] === null ? {} : readEnd(edit[key]);
    patch[`${end}Handle`] = side;
    patch[`${end}Offset`] = offset;
  }
  if (edit.lane !== undefined) patch.lane = edit.lane ?? undefined;
  if (edit.label !== undefined) patch.labelOffset = edit.label ?? undefined;
  // Undefined values clear a field, so an arrow with nothing left goes back to being automatic.
  store.patchEdge(edit.arrow, { ...layout.edges.get(edit.arrow), ...patch }, `edit:${++lastKey}`);
}

function needCard(store: WorkspaceStore, id: string): void {
  const { graph } = store.getState();
  if (!graph?.nodes.some((n) => n.id === id)) {
    throw new Error(`There is no card "${id}". There are ${graph?.nodes.map((n) => n.id).join(', ') || 'none'}.`);
  }
}

function target(store: WorkspaceStore, { card, x, y, side, of, gap = DEFAULT_GAP }: CardEdit): Point | undefined {
  const state = store.getState();
  const rects = cardRects(state);
  const own = rects.get(card);
  if (!own) throw new Error(`Card "${card}" hasn't been placed yet.`);
  if (side === undefined) return x === undefined && y === undefined ? undefined : { x: x ?? own.x, y: y ?? own.y };
  const group = containerRects(state.graph!, rects).find(({ subgraph }) => subgraph.id === of);
  const other = rects.get(of!) ?? group?.rect;
  if (!other) throw new Error(`There is no card or group "${of}".`);
  if (of === card) throw new Error(`Card "${card}" can't go next to itself.`);
  return beside(own, other, side, gap);
}

function beside(own: Rect, other: Rect, side: HandleSide, gap: number): Point {
  const middle = { x: other.x + (other.width - own.width) / 2, y: other.y + (other.height - own.height) / 2 };
  if (side === 'left') return { ...middle, x: other.x - gap - own.width };
  if (side === 'right') return { ...middle, x: other.x + other.width + gap };
  if (side === 'top') return { ...middle, y: other.y - gap - own.height };
  return { ...middle, y: other.y + other.height + gap };
}
