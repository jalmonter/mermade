import { addEdge, addNode, freeId, reconnect, remove, type NewNode, type RemoveResult } from './build';
import { labelSubtitle, moveTextToLabels, propsWithoutText, readCard, type CardText } from './cardText';
import { addClip, copyCards, readClip, renamed, type Clip } from './copy';
import { tidy, type Arrangement } from './arrange';
import { splitBlock } from './embed';
import { parseFlowchart, type Direction, type Graph, type SourceError } from './parse';
import { completeStyle, customOnly, readBlock, sharedFor, type SharedStyles } from './repo';
import { DEFAULT_GRID, overlaps, snapCenter } from './geometry';
import { regroup, renameGroup, ungroup, type NewGroup } from './groups';
import { firstFree, placeNodes } from './place';
import type { Shape } from './shapes';
import {
  baseOf,
  inheritedLook,
  isStyle,
  lookFields,
  registeredStyle,
  resolveLook,
  styleNameProblem,
  type CardStyle,
  type CustomStyles,
  changedColors,
  type DiagramColors,
  type PageColors,
  type PageMode,
} from './styles';
import { DEFAULT_THEME, isSameTheme, type ThemeName } from './themes';
import type { EdgeLayout, Layout, NodeLayout, Point, Rect, Size, Viewport, Workspace } from './workspace';
import {
  editDirection,
  editEdgeLabel,
  editEdgeLine,
  editNodeLabel,
  editNodeShape,
  editNodeStyle,
  type ArrowHeads,
  type EditResult,
  type LineStyle,
} from './writeback';

export const PARSE_DELAY = 200;
/** Changes of the same kind closer together than this become one undo step. */
const GROUP_WINDOW = 500;
const HISTORY_LIMIT = 200;

/** `prefix` starts the ID, as in `card1`. */
export type NewCard = Omit<NewNode, 'id'> & { prefix: string };
/** How far copies are from what they were copied from. */
const COPY_OFFSET = 32;
/** For copied cards that haven't been measured here. */
const TYPICAL_SIZE: Size = { width: 160, height: 80 };
const HAS_ERRORS = 'Fix the syntax error in the source first.';

/** One undo step. The graph is included because the source may have a syntax error. */
type Snapshot = Pick<WorkspaceState, 'source' | 'graph' | 'layout' | 'shared'>;

export interface WorkspaceState {
  source: string;
  /** The last valid graph. Stays on the canvas while the source has errors. */
  graph?: Graph;
  errors: SourceError[];
  layout: Layout;
  /** What every diagram in the repository uses, including changes not saved yet. Missing outside a repository. */
  shared?: SharedStyles;
  sizes: ReadonlyMap<string, Size>;
  /** Increases whenever the canvas should zoom to fit the diagram. */
  fitRequest: number;
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * Holds the source and the layout, and keeps them in sync. New nodes are placed only
 * once the canvas has reported their size through `setSizes`.
 */
export class WorkspaceStore {
  /** Different for every store, to use as a React key. */
  readonly id = crypto.randomUUID();
  private state: WorkspaceState;
  private listeners = new Set<() => void>();
  private parseTimer?: ReturnType<typeof setTimeout>;
  /** Layout of deleted nodes and edges, so they come back in place. Not persisted. */
  private deletedNodes = new Map<string, NodeLayout>();
  private deletedEdges = new Map<string, EdgeLayout>();
  /** Where the center of new cards goes, once their size is known. */
  private wanted = new Map<string, { center: Point; isFree: boolean }>();
  /** Zoom to fit once new cards have been placed. */
  private showNew = false;
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private lastChange = { key: '', time: 0 };

  constructor(workspace: Workspace, shared?: SharedStyles) {
    const { mermaid, layout } = moveTextToLabels(workspace);
    this.state = {
      source: mermaid,
      errors: [],
      layout,
      shared,
      sizes: new Map(),
      fitRequest: layout.viewport ? 0 : 1,
      canUndo: false,
      canRedo: false,
    };
    this.parseNow();
  }

  getState = (): WorkspaceState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  setSource = (source: string): void => {
    if (source === this.state.source) return;
    this.record('typing');
    this.update({ source });
    clearTimeout(this.parseTimer);
    this.parseTimer = setTimeout(this.parseNow, PARSE_DELAY);
  };

  parseNow = (): void => {
    clearTimeout(this.parseTimer);
    if (!this.takeLayout()) return;
    const outcome = parseFlowchart(this.state.source);
    if (!outcome.ok) {
      this.update({ errors: outcome.errors });
      return;
    }
    const { graph } = outcome;
    const ids = new Set(graph.nodes.map((n) => n.id));
    this.update({
      graph,
      errors: [],
      layout: this.reconcile(graph, ids),
      sizes: new Map([...this.state.sizes].filter(([id]) => ids.has(id))),
    });
    this.placeMissing();
  };

  /** Text pasted from a file can bring its layout. Returns false if that can't be read. */
  private takeLayout(): boolean {
    const { source: text, layout: current, shared, fitRequest } = this.state;
    const { source, layout: lines } = splitBlock(text);
    if (lines === undefined) return true;
    try {
      const { layout } = readBlock(text, shared);
      const { diagramId, viewport } = current;
      this.deletedNodes.clear();
      this.deletedEdges.clear();
      this.update({ source, layout: { ...layout, diagramId, viewport }, fitRequest: fitRequest + 1 });
      return true;
    } catch (error) {
      const from = text.indexOf(lines.split('\n')[0]);
      const message = error instanceof Error ? error.message : String(error);
      const line = text.slice(0, from).split('\n').length;
      this.update({ errors: [{ message, from, to: from, line, column: 1 }] });
      return false;
    }
  }

  setSizes = (measured: Iterable<[string, Size]>): void => {
    const { graph, sizes } = this.state;
    const next = new Map(sizes);
    for (const [id, size] of measured) {
      if (graph?.nodes.some((n) => n.id === id)) next.set(id, size);
    }
    this.update({ sizes: next });
    this.placeMissing();
  };

  /** Moves sharing a `key` form one undo step: pass a new key for every drag. */
  moveNodes = (moves: Iterable<[string, Point]>, key: string): void => {
    const { layout } = this.state;
    let moved = false;
    const nodes = new Map(layout.nodes);
    for (const [id, position] of moves) {
      const entry = nodes.get(id);
      // Ignore late drag events for a node that was just deleted or is not placed yet.
      if (!entry?.position || (entry.position.x === position.x && entry.position.y === position.y)) continue;
      nodes.set(id, { ...entry, position });
      moved = true;
    }
    if (!moved) return;
    this.record(key, Infinity);
    this.update({ layout: { ...layout, nodes } });
  };

  setViewport = (viewport: Viewport): void => {
    this.update({ layout: { ...this.state.layout, viewport } });
  };

  /** Merges changes into a node's saved entry. Undefined values clear a field. */
  patchNode = (id: string, patch: Pick<NodeLayout, 'size' | 'props'>, field: string): void => {
    const { graph, layout } = this.state;
    if (!graph?.nodes.some((n) => n.id === id)) return;
    this.record(`node:${id}:${field}`);
    const entry = layout.nodes.get(id);
    const next: NodeLayout = { ...entry };
    if (patch.props) next.props = { ...entry?.props, ...patch.props };
    if (patch.size) next.size = withoutUndefined({ ...entry?.size, ...patch.size });
    this.update({ layout: { ...layout, nodes: new Map(layout.nodes).set(id, next) } });
  };

  patchEdge = (id: string, patch: EdgeLayout, field: string): void => {
    const { graph, layout } = this.state;
    if (!graph?.edges.some((e) => e.id === id)) return;
    this.record(`edge:${id}:${field}`);
    const next = withoutUndefined({ ...layout.edges.get(id), ...patch });
    this.update({ layout: { ...layout, edges: new Map(layout.edges).set(id, next) } });
  };

  /** These rewrite the Mermaid text. They return a message if the change was refused. */
  setCardText = (id: string, change: Partial<CardText>): string | undefined => {
    this.parseNow();
    const { graph, layout } = this.state;
    const node = graph?.nodes.find((n) => n.id === id);
    if (!node) return undefined;
    const { brackets, ...current } = readCard(node, layout);
    const next = { ...current, ...change };
    const entry = layout.nodes.get(id);
    const props = brackets && propsWithoutText(entry?.props, brackets, next.slots);
    const subtitle = labelSubtitle(next, brackets);
    if (next.title === node.title && subtitle === node.subtitle) {
      if (!props || JSON.stringify(props) === JSON.stringify(entry?.props ?? {})) return undefined;
      this.record(`node:${id}:slots`);
      this.update({ layout: { ...layout, nodes: new Map(layout.nodes).set(id, { ...entry, props }) } });
      return undefined;
    }
    // Otherwise a pill would become the title.
    if (!next.title.trim() && !next.subtitle.trim()) return 'A node needs a title.';
    const nodes = props ? new Map(layout.nodes).set(id, { ...entry, props }) : layout.nodes;
    return this.editSource((text, graph) => editNodeLabel(text, graph, id, next.title, subtitle), { nodes });
  };
  setNodeStyle = (id: string, style?: string) =>
    this.editSource((text, graph) => editNodeStyle(text, graph, id, style, this.state.layout.styles));

  setNodeShape = (id: string, shape: Shape) => this.editSource((text, graph) => editNodeShape(text, graph, id, shape));

  /** Saves a card's current look as a new style, and applies it to that card. */
  createStyle = (id: string, name: string): string | undefined => {
    const { layout } = this.state;
    const problem = styleNameProblem(name);
    if (problem) return problem;
    if (isStyle(name) || layout.styles?.has(name)) return `There is already a style called "${name}".`;
    const node = this.state.graph?.nodes.find((n) => n.id === id);
    if (!node) return undefined;
    const current = registeredStyle(node, layout.styles) ?? 'plainCard';
    const base = baseOf(current, layout.styles);
    const look = resolveLook(current, layout);
    // Copy every field, so later changes to the original style don't affect the new one.
    const style: CardStyle = { base, ...Object.fromEntries(lookFields(base).map((key) => [key, look[key]])) };
    const styles = new Map(layout.styles).set(name, style);
    return this.editSource((text, graph) => editNodeStyle(text, graph, id, name, styles), { styles });
  };

  /** Changes a style for every card that uses it. Undefined values go back to the default. */
  patchStyle = (name: string, patch: CardStyle, field: string): void => {
    this.record(`style:${name}:${field}`);
    const { layout } = this.state;
    const inherited = inheritedLook(name, layout);
    const kept = Object.entries({ ...layout.styles?.get(name), ...patch }).filter(
      ([key, value]) => value !== undefined && (!isStyle(name) || value !== inherited[key as keyof typeof inherited]),
    );
    const styles = new Map(layout.styles);
    if (kept.length > 0) styles.set(name, Object.fromEntries(kept));
    else styles.delete(name);
    this.update({ layout: { ...layout, styles } });
  };

  /** Restores a built-in style, or deletes a custom one. A shared custom style is deleted for every diagram. */
  removeStyle = (name: string): void => {
    this.record();
    if (!isStyle(name)) this.setShared({ styles: withEntry(this.state.shared?.styles, name) });
    const styles = new Map(this.state.layout.styles);
    styles.delete(name);
    this.update({ layout: { ...this.state.layout, styles } });
  };

  /** Makes this diagram's version of a style the one for the whole repository. */
  shareStyle = (name: string): void => {
    this.record();
    const style = completeStyle(name, this.state.layout);
    this.setShared({ styles: withEntry(this.state.shared?.styles, name, Object.keys(style).length > 0 ? style : undefined) });
  };

  /** This diagram keeps its look, and the others lose it. */
  unshareStyle = (name: string): void => {
    this.record();
    this.setShared({ styles: withEntry(this.state.shared?.styles, name) });
  };

  /** Drops this diagram's own version of a shared style. */
  matchSharedStyle = (name: string): void => {
    this.record();
    const { layout, shared } = this.state;
    this.update({ layout: { ...layout, styles: withEntry(layout.styles, name, shared?.styles?.get(name)) } });
  };

  /** Starts from another theme. Drops changes made to the old one, but keeps custom styles. */
  setTheme = (theme: ThemeName): void => {
    this.record();
    const { layout, shared = {} } = this.state;
    const from = sharedFor(shared, theme);
    const styles = new Map([...(from.styles ?? []), ...customOnly(layout.styles)]);
    this.update({ layout: { ...layout, theme, colors: from.colors, styles } });
  };

  /** The theme and the colors are shared together. */
  shareColors = (): void => {
    this.record();
    const { theme, colors } = this.state.layout;
    this.shareTheme(theme, colors);
  };

  unshareColors = (): void => {
    this.record();
    this.shareTheme();
  };

  matchSharedColors = (): void => {
    const { layout, shared } = this.state;
    if (!isSameTheme(layout.theme, shared?.theme)) return this.setTheme(shared?.theme ?? DEFAULT_THEME);
    this.record();
    this.update({ layout: { ...layout, colors: shared?.colors } });
  };

  private shareTheme(theme?: ThemeName, colors?: PageColors): void {
    // Shared changes to built-in styles were made for the old theme.
    this.setShared({ ...sharedFor(this.state.shared ?? {}, theme), theme, colors });
  }

  private setShared(change: SharedStyles): void {
    if (this.state.shared) this.update({ shared: { ...this.state.shared, ...change } });
  }

  /** Changes the colors for light or dark pages. Undefined values go back to the theme's. */
  patchColors = (mode: PageMode, patch: Partial<DiagramColors>, field: string): void => {
    this.record(`colors:${mode}:${field}`);
    const { layout } = this.state;
    this.update({
      layout: {
        ...layout,
        colors: changedColors({
          theme: layout.theme,
          colors: { ...layout.colors, [mode]: withoutUndefined({ ...layout.colors?.[mode], ...patch }) },
        }),
      },
    });
  };
  setEdgeLabel = (id: string, label: string) => this.editSource((text, graph) => editEdgeLabel(text, graph, id, label));

  setEdgeLine = (id: string, line: LineStyle, heads: ArrowHeads) =>
    this.editSource((text, graph) => editEdgeLine(text, graph, id, line, heads));

  /**
   * Adds a card, with an arrow to it if `from` is given, and in the group `to`. With `isFree`, it moves aside if
   * something is already there. Without a `center`, it goes next to `from`.
   */
  addCard = (
    { prefix, ...card }: NewCard,
    center: Point | undefined,
    { from, to, isFree = false }: { from?: string; to?: string; isFree?: boolean } = {},
  ): { id: string } | { problem: string } => {
    this.parseNow();
    const { graph } = this.state;
    if (!graph) return { problem: HAS_ERRORS };
    const id = freeId(graph, prefix);
    // Nothing remembered about a deleted card with this name applies to the new one.
    this.deletedNodes.delete(id);
    if (from !== undefined) this.deletedEdges.delete(`${from}->${id}#0`);
    if (center) this.wanted.set(id, { center, isFree });
    const problem = this.editSource((text, current) => {
      const added = addNode(text, current, { id, ...card }, from);
      if (!added.ok || to === undefined) return added;
      const outcome = parseFlowchart(added.text);
      const moved = outcome.ok && regroup(added.text, outcome.graph, new Set([id]), to);
      return moved && moved.ok ? moved : added;
    });
    if (problem === undefined) return { id };
    this.wanted.delete(id);
    return { problem };
  };

  connect = (source: string, target: string, handles: Pick<EdgeLayout, 'sourceHandle' | 'targetHandle'> = {}) => {
    this.parseNow();
    const { graph, layout } = this.state;
    const count = graph?.edges.filter((e) => e.source === source && e.target === target).length ?? 0;
    const id = `${source}->${target}#${count}`;
    this.deletedEdges.delete(id);
    return this.editSource((text, current) => addEdge(text, current, source, target), {
      edges: new Map(layout.edges).set(id, handles),
    });
  };

  /** Moves one end of an arrow to another card, and to a side of it if `handle` is given. */
  reconnect = (
    id: string,
    end: 'source' | 'target',
    nodeId: string,
    handle?: EdgeLayout['sourceHandle'],
  ): { id: string } | { problem: string } => {
    let newId = id;
    const problem = this.editEdges(
      (text, graph) => reconnect(text, graph, id, end, nodeId),
      undefined,
      (edges, ids) => {
        newId = ids.get(id)!;
        this.deletedEdges.delete(newId);
        const { sourceHandle, targetHandle, sourceOffset, targetOffset, lane, ...entry } = edges.get(newId) ?? {};
        // The other end stays where it is on its card.
        const kept = end === 'source' ? { targetHandle, targetOffset } : { sourceHandle, sourceOffset };
        edges.set(newId, withoutUndefined({ ...entry, ...kept, [`${end}Handle`]: handle }));
      },
    );
    return problem === undefined ? { id: newId } : { problem };
  };

  /** Cards with the arrows between them, or a whole `group`. */
  copy = (nodeIds: ReadonlySet<string>, group?: string): Clip | undefined => {
    this.parseNow();
    const { graph, source, layout, errors } = this.state;
    if (!graph || errors.length > 0 || nodeIds.size === 0) return undefined;
    return copyCards(source, graph, layout, nodeIds, group);
  };

  /** Adds copied cards next to the originals, or in the middle of `view` if they would be out of sight. */
  paste = (clip: Clip, view?: Rect): { ids: string[] } | { problem: string } => {
    this.parseNow();
    const { graph, layout, errors } = this.state;
    if (!graph || errors.length > 0) return { problem: HAS_ERRORS };
    const read = readClip(clip);
    if (!read) return { problem: "There's no Mermaid flowchart to paste." };
    const copied = [...(read.layout?.nodes ?? [])].flatMap(([id, { position, size }]) =>
      position ? [{ id, position, size }] : [],
    );
    const isPlaced = copied.length === read.graph.nodes.length;
    const { shift, isCentered } = isPlaced ? this.pasteShift(copied, view) : { shift: { x: 0, y: 0 }, isCentered: true };
    // Only here does the group's name mean the same group.
    const isHere = read.layout?.diagramId === layout.diagramId && !isCentered;
    const to = isHere && graph.subgraphs.some((s) => s.id === read.parent) ? read.parent : undefined;

    const alongside: Partial<Layout> = {};
    let ids: string[] = [];
    const problem = this.editSource((text, current) => {
      const added = addClip(text, current, read);
      if (!added.ok) return added;
      const { names } = added;
      ids = read.graph.nodes.map((n) => names.get(n.id)!);
      let result = { text: added.text, edgeIds: new Map([...added.edges.values()].map((id) => [id, id])) };
      const outcome = parseFlowchart(added.text);
      const moved = to !== undefined && outcome.ok && regroup(added.text, outcome.graph, new Set(ids), to);
      if (moved && moved.ok) result = moved;
      const { nodes = [], edges = [], styles = [] } = read.layout ?? {};
      const newNodes = renamed(new Map(nodes), names).map(([id, { position, ...entry }]): [string, NodeLayout] => [
        id,
        isPlaced ? { ...entry, position: { x: position!.x + shift.x, y: position!.y + shift.y } } : entry,
      ]);
      const newEdges = new Map(edges);
      for (const id of names.values()) this.deletedNodes.delete(id);
      for (const id of added.edges.values()) this.deletedEdges.delete(result.edgeIds.get(id)!);
      alongside.nodes = new Map([...layout.nodes, ...newNodes]);
      alongside.edges = new Map([
        ...layout.edges,
        ...[...added.edges].flatMap(([old, id]): [string, EdgeLayout][] =>
          newEdges.has(old) ? [[result.edgeIds.get(id)!, newEdges.get(old)!]] : [],
        ),
      ]);
      // Custom styles from another diagram. This one's own win.
      if (new Map(styles).size > 0) alongside.styles = new Map([...styles, ...(layout.styles ?? [])]);
      this.showNew = !isPlaced;
      return { ok: true, text: result.text };
    }, alongside);
    return problem === undefined ? { ids } : { problem };
  };

  private pasteShift(copied: { position: Point; size?: Partial<Size> }[], view?: Rect): { shift: Point; isCentered: boolean } {
    const { layout } = this.state;
    const taken = new Set([...positionsOf(layout.nodes).values()].map(({ x, y }) => `${x},${y}`));
    let by = 0;
    while (copied.some(({ position: { x, y } }) => taken.has(`${x + by},${y + by}`))) by += COPY_OFFSET;
    const rects = copied.map(({ position, size }) => ({ x: position.x + by, y: position.y + by, ...TYPICAL_SIZE, ...size }));
    if (!view || rects.some((r) => overlaps(r, view))) return { shift: { x: by, y: by }, isCentered: false };
    const [left, top] = [Math.min(...rects.map((r) => r.x)), Math.min(...rects.map((r) => r.y))];
    const [right, bottom] = [Math.max(...rects.map((r) => r.x + r.width)), Math.max(...rects.map((r) => r.y + r.height))];
    const grid = layout.grid ?? DEFAULT_GRID;
    const snap = (value: number) => Math.round(value / grid) * grid;
    return {
      shift: {
        x: by + snap(view.x + view.width / 2 - (left + right) / 2),
        y: by + snap(view.y + view.height / 2 - (top + bottom) / 2),
      },
      isCentered: true,
    };
  }

  /** Deletes cards with their arrows, and single arrows, as one undo step. */
  removeItems = (nodeIds: ReadonlySet<string>, edgeIds: ReadonlySet<string>): string | undefined => {
    return this.editEdges((text, graph) => remove(text, graph, nodeIds, edgeIds));
  };

  /** Puts cards in a new group. */
  groupCards = (nodeIds: ReadonlySet<string>): { id: string } | { problem: string } => {
    this.parseNow();
    const { graph } = this.state;
    if (!graph) return { problem: HAS_ERRORS };
    const group: NewGroup = { id: freeId(graph, 'group'), title: 'Group' };
    const problem = this.editEdges((text, current) => regroup(text, current, nodeIds, group));
    return problem === undefined ? { id: group.id } : { problem };
  };

  /** Moves cards into a group, or out of all groups. With the `key` of a drag, both are one undo step. */
  moveToGroup = (nodeIds: ReadonlySet<string>, to: string | undefined, key?: string): string | undefined =>
    this.editEdges((text, graph) => regroup(text, graph, nodeIds, to), key);

  /** A group without a name of its own gets one, so its ID can change. */
  renameGroup = (id: string, title: string): { id: string } | { problem: string } => {
    let newId = id;
    const problem = this.editSource((text, graph) => {
      const result = renameGroup(text, graph, id, title);
      if (result.ok) newId = result.id;
      return result;
    });
    return problem === undefined ? { id: newId } : { problem };
  };

  /** Removes a group, but keeps its cards. */
  ungroup = (id: string): string | undefined => this.editEdges((text, graph) => ungroup(text, graph, id));

  /** For edits that can change edge IDs, so that edges keep their layout. */
  private editEdges(
    edit: (text: string, graph: Graph) => RemoveResult,
    key?: string,
    adjust?: (edges: Map<string, EdgeLayout>, ids: Map<string, string>) => void,
  ): string | undefined {
    this.parseNow();
    const { graph, source, layout, errors } = this.state;
    if (!graph || errors.length > 0) return HAS_ERRORS;
    const result = edit(source, graph);
    if (!result.ok) return result.message;
    const edges = new Map<string, EdgeLayout>();
    for (const [old, id] of result.edgeIds) {
      const entry = layout.edges.get(old);
      if (entry) edges.set(id, entry);
    }
    adjust?.(edges, result.edgeIds);
    return this.editSource(() => result, { edges }, key);
  }

  private editSource(
    edit: (text: string, graph: Graph) => EditResult,
    alongside: Partial<Layout> = {},
    key?: string,
  ): string | undefined {
    // Source ranges must match the current text, so catch up on any typing first.
    this.parseNow();
    const { source, graph, errors } = this.state;
    if (!graph || errors.length > 0) return HAS_ERRORS;
    const result = edit(source, graph);
    if (!result.ok) return result.message;
    if (result.text === source) return undefined;
    this.record(key, Infinity);
    this.update({ source: result.text, layout: { ...this.state.layout, ...alongside } });
    this.parseNow();
    return undefined;
  }

  /** Replaces the layout's content, as edited as code. Nodes left without a position are placed. */
  applyLayout = ({ nodes, edges, grid, theme, colors, styles }: Layout): void => {
    this.record('layout-code');
    this.update({ layout: { ...this.state.layout, nodes, edges, grid, theme, colors, styles } });
    this.placeMissing();
  };

  setGrid = (grid: number): void => {
    this.record();
    this.update({ layout: { ...this.state.layout, grid } });
  };

  /** Lays out some cards again, or all of them, without changing anything yet. */
  arrange = ({ ids, direction }: { ids?: ReadonlySet<string>; direction?: Direction }): Arrangement | { problem: string } => {
    this.parseNow();
    const { graph, source, layout, sizes, errors } = this.state;
    if (!graph || errors.length > 0) return { problem: HAS_ERRORS };
    if (!graph.nodes.every((n) => sizes.has(n.id) && layout.nodes.get(n.id)?.position)) {
      return { problem: 'Some cards are still being placed. Try again in a moment.' };
    }
    const { nodes, edges } = layout;
    const turned = direction !== graph.direction ? direction : undefined;
    return {
      ...tidy(turned ? { ...graph, direction: turned } : graph, layout, sizes, ids),
      from: { source, nodes, edges },
      direction: turned,
      ids,
    };
  };

  /** Returns a message if it was refused. */
  keepArrangement = ({ nodes, edges, direction, ids }: Arrangement): string | undefined => {
    if (direction) {
      const problem = this.editSource((text, graph) => editDirection(text, graph, direction), { nodes, edges });
      if (problem) return problem;
    } else {
      this.record();
      this.update({ layout: { ...this.state.layout, nodes, edges } });
    }
    if (!ids) {
      // Cards that come back would go to where they were in the old arrangement.
      this.deletedNodes.clear();
      this.deletedEdges.clear();
    }
    return undefined;
  };

  /** Swaps in other content as one undoable step. */
  replaceContent = (workspace: Workspace): void => {
    const { mermaid, layout } = moveTextToLabels(workspace);
    this.record();
    // Nothing remembered about the old diagram applies to the new one.
    this.deletedNodes.clear();
    this.deletedEdges.clear();
    this.update({
      source: mermaid,
      graph: undefined,
      layout,
      sizes: new Map(),
      fitRequest: this.state.fitRequest + 1,
    });
    this.parseNow();
  };

  undo = (): void => this.travel(this.undoStack, this.redoStack);
  redo = (): void => this.travel(this.redoStack, this.undoStack);

  private travel(from: Snapshot[], to: Snapshot[]): void {
    const target = from.pop();
    if (!target) return;
    this.parseNow();
    to.push(this.snapshot());
    this.lastChange = { key: '', time: 0 };
    this.update({
      ...target,
      // Panning and zooming are not undone.
      layout: { ...target.layout, viewport: this.state.layout.viewport },
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
    });
    this.parseNow();
  }

  /** Call before changing anything. Steps with the same key in quick succession are merged. */
  private record(key = '', window = GROUP_WINDOW): void {
    const now = Date.now();
    const merge = key !== '' && key === this.lastChange.key && now - this.lastChange.time < window;
    this.lastChange = { key, time: now };
    if (merge) return;
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack.length = 0;
    this.update({ canUndo: true, canRedo: false });
  }

  private snapshot(): Snapshot {
    const { source, graph, layout, shared } = this.state;
    return { source, graph, layout, shared };
  }

  private reconcile(graph: Graph, ids: Set<string>): Layout {
    const { layout } = this.state;
    const nodes = new Map<string, NodeLayout>();
    for (const [id, entry] of layout.nodes) {
      if (ids.has(id)) nodes.set(id, entry);
      else this.deletedNodes.set(id, { ...this.deletedNodes.get(id), ...entry });
    }
    for (const id of ids) {
      // Props come back at once. The position waits for placeMissing, which checks it is free.
      const props = this.deletedNodes.get(id)?.props;
      if (!nodes.has(id) && props) nodes.set(id, { props });
    }

    const edgeIds = new Set(graph.edges.map((e) => e.id));
    const edges = new Map<string, EdgeLayout>();
    for (const [id, entry] of layout.edges) {
      if (edgeIds.has(id)) edges.set(id, entry);
      else this.deletedEdges.set(id, entry);
    }
    for (const id of edgeIds) {
      const entry = this.deletedEdges.get(id);
      if (!edges.has(id) && entry) edges.set(id, entry);
      this.deletedEdges.delete(id);
    }
    return { ...layout, nodes, edges };
  }

  private placeMissing(): void {
    const { graph, layout, sizes } = this.state;
    if (!graph || !graph.nodes.every((n) => sizes.has(n.id))) return;
    const fixed = positionsOf(layout.nodes);
    const isEmpty = fixed.size === 0;
    const chosen = new Map<string, Point>();
    const grid = layout.grid ?? DEFAULT_GRID;
    for (const [id, { center, isFree }] of this.wanted) {
      const size = sizes.get(id);
      if (!size || fixed.has(id)) continue;
      const position = snapCenter({ x: center.x - size.width / 2, y: center.y - size.height / 2 }, size, grid);
      const taken = [...fixed].map(([other, at]) => ({ ...at, ...sizes.get(other)! }));
      chosen.set(id, isFree ? firstFree(position, size, taken, true, grid) : position);
    }
    for (const [id, position] of chosen) {
      fixed.set(id, position);
      this.wanted.delete(id);
    }
    if (chosen.size === 0 && graph.nodes.every((n) => fixed.has(n.id))) return;

    const placed = placeNodes({
      graph,
      sizes: new Map(sizes),
      fixed,
      remembered: positionsOf(this.deletedNodes),
      grid: layout.grid,
    });
    const nodes = new Map(layout.nodes);
    for (const [id, position] of [...chosen, ...placed]) nodes.set(id, { ...nodes.get(id), position });
    for (const n of graph.nodes) this.deletedNodes.delete(n.id);
    this.update({
      layout: { ...layout, nodes },
      fitRequest: this.state.fitRequest + ((isEmpty && chosen.size === 0) || this.showNew ? 1 : 0),
    });
    this.showNew = false;
  }

  private update(patch: Partial<WorkspaceState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}

function positionsOf(nodes: ReadonlyMap<string, NodeLayout>): Map<string, Point> {
  const out = new Map<string, Point>();
  for (const [id, { position }] of nodes) if (position) out.set(id, position);
  return out;
}

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/** A copy with one entry replaced, or removed if there is no value. */
function withEntry(styles: CustomStyles | undefined, name: string, style?: CardStyle): Map<string, CardStyle> {
  const next = new Map(styles);
  if (style) next.set(name, style);
  else next.delete(name);
  return next;
}
