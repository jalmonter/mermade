import {
  Background,
  ConnectionLineType,
  ConnectionMode,
  Controls,
  MarkerType,
  Panel,
  ReactFlow,
  useReactFlow,
  ViewportPortal,
  type FinalConnectionState,
  type OnConnectEnd,
  type OnEdgesChange,
  type OnReconnect,
  type OnNodesChange,
  type Viewport,
} from '@xyflow/react';
import { readCard } from '../core/cardText';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react';
import { align, boundsOf, distribute, guidesFor, pull, type Alignment, type Arrangement, type Guide } from '../core/arrange';
import { previewNode } from '../core/build';
import { dropTargets, groupAt, startOfDrag, type Drag } from '../core/drop';
import { groupsAround, nodesInGroup } from '../core/groups';
import { clampOffset, containerRects, DEFAULT_GRID, overlaps, pickHandles, snapCenter } from '../core/geometry';
import type { Clip } from '../core/copy';
import type { Shape } from '../core/shapes';
import type { NewCard, WorkspaceState, WorkspaceStore } from '../core/store';
import { nodeAppearance, registeredStyle, resolveColors, type PageMode } from '../core/styles';
import { useCanvasColor } from './usePageMode';
import type { GraphNode } from '../core/parse';
import type { HandleSide, Layout, Point, Rect, Size } from '../core/workspace';
import { toLines } from '../core/writeback';
import { ArrangeBar, KeepBar } from './ArrangeBar';
import { edgeTypes, type LabeledEdge } from './edges';
import type { Editing, FinishEdit } from './InlineText';
import { Toolbox, type CardPreview } from './Toolbox';
import { nodeTypes, type CardNode, type ContainerNode } from './nodes';

type CanvasNode = CardNode | ContainerNode;

const MARKER = { type: MarkerType.Arrow, width: 24, height: 24, markerUnits: 'userSpaceOnUse' };
/** Shapes that arrows can only meet at the middle of a side. */
const POINTED: ReadonlySet<Shape> = new Set<Shape>(['diamond', 'circle', 'doublecircle']);
const SELF_LOOP = { source: 'right', target: 'bottom' } as const;
/** Container IDs are prefixed on the canvas, so they can never clash with node IDs. */
const CONTAINER = 'subgraph:';
const PREVIEW = 'preview:';
const PREVIEW_ID = 'mermade_preview';
const containerId = (id: string) => CONTAINER + id;

export interface Selection {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
  /** A group is only ever selected on its own. */
  group?: string;
}
const NOTHING: Selection = { nodes: new Set(), edges: new Set() };

interface Props {
  mode: PageMode;
  store: WorkspaceStore;
  state: WorkspaceState;
  selection: Selection;
  onSelect: Dispatch<SetStateAction<Selection>>;
  /** For canvases that can change the Mermaid text. Called after adding a card or a group. */
  onAdded?: (id: string, kind: 'card' | 'group') => void;
  editing?: Editing;
  onEdit?: (editing: Editing | undefined) => void;
  onProblem?: (message: string | undefined) => void;
  /** Being shown instead of the saved positions, until it is kept or not. `state` already has it. */
  arrangement?: Arrangement;
  onArrange?: (options: { ids: ReadonlySet<string> }) => void;
  onArranged?: (isKept: boolean) => void;
  /** Part of a longer page: scrolling moves the page instead of zooming. */
  embedded?: boolean;
}

export function Canvas({
  mode,
  store,
  state,
  selection,
  onSelect,
  onAdded,
  editing,
  onEdit,
  onProblem,
  arrangement,
  onArrange,
  onArranged,
  embedded = false,
}: Props) {
  const { graph, layout, sizes, fitRequest } = state;
  const { fitView, screenToFlowPosition, setCenter, getZoom, getViewport, setViewport } = useReactFlow();
  const frame = useRef<HTMLDivElement>(null);
  const isArranging = arrangement !== undefined;
  const isEditable = onAdded !== undefined && !isArranging;
  const colors = resolveColors(mode, layout);
  const canvas = useCanvasColor(mode)(colors.canvas);
  const variables = {
    '--canvas': canvas,
    '--arrow': colors.arrow,
    '--label': colors.label,
    '--xy-background-color': canvas,
  } as CSSProperties;
  /** Set while the pointer drags nodes. Each drag has its own key, so it is one undo step. */
  const dragKey = useRef<string>(undefined);
  const [containerSizes, setContainerSizes] = useState<ReadonlyMap<string, Size>>(new Map());

  /** Set while cards are dragged on a canvas where they can change groups. */
  const [drag, setDrag] = useState<Drag>();
  const pickGroup = useMemo(
    () => (isEditable ? (group: string) => onSelect({ ...NOTHING, group }) : undefined),
    [isEditable, onSelect],
  );

  /** What the dragged cards are lined up with. */
  const [guides, setGuides] = useState<Guide[]>([]);

  const [preview, setPreview] = useState<CardPreview>();
  const previewCard = preview?.card;
  const previewed = useMemo(() => previewCard && previewNode({ ...previewCard, id: PREVIEW_ID }), [previewCard]);
  const previewTarget = preview && groupUnder(state, preview.center);

  /** The part of the diagram that is on screen. */
  const viewRect = useCallback((): Rect => {
    const { left, top, right, bottom } = frame.current!.getBoundingClientRect();
    const [from, to] = [
      { x: left, y: top },
      { x: right, y: bottom },
    ].map((p) => screenToFlowPosition(p, { snapToGrid: false }));
    return { ...from, width: to.x - from.x, height: to.y - from.y };
  }, [screenToFlowPosition]);

  /** Adds a card after another one, in the same style and group. */
  const addNext = useCallback(
    (id: string) => {
      const { graph, layout } = store.getState();
      const source = graph?.nodes.find((n) => n.id === id);
      if (!source) return;
      const result = store.addCard(cardAfter(source, layout), undefined, { from: id, to: source.subgraphId });
      onProblem?.('problem' in result ? result.problem : undefined);
      if ('id' in result) onAdded?.(result.id, 'card');
    },
    [store, onAdded, onProblem],
  );

  const finishEdit = useCallback<FinishEdit>(
    (text, isNext) => {
      if (!editing) return;
      onEdit?.(undefined);
      const { id, kind, part } = editing;
      const problem =
        text === undefined ? undefined : writeText(store, editing, text, (group) => onSelect({ ...NOTHING, group }));
      onProblem?.(problem);
      if (isNext && !problem && kind === 'card' && part === 'text') addNext(id);
    },
    [store, editing, onEdit, onSelect, onProblem, addNext],
  );
  const arrows = useMemo(
    () =>
      onEdit && {
        onPick: (id: string) => onSelect({ ...NOTHING, edges: new Set([id]) }),
        onEdit: (id: string) => onEdit({ kind: 'edge', id, part: 'text' }),
      },
    [onEdit, onSelect],
  );

  const { nodes, edges } = useMemo(
    () => buildElements(graph, mode, layout, sizes, containerSizes, selection, colors.arrow, drag, pickGroup, arrows),
    [graph, mode, layout, sizes, containerSizes, selection, colors.arrow, drag, pickGroup, arrows],
  );

  const [shownNodes, shownEdges] = useMemo(
    () => withField(nodes, edges, editing, finishEdit),
    [nodes, edges, editing, finishEdit],
  );
  const shown = useMemo((): CanvasNode[] => {
    if (!preview || !previewed) return shownNodes;
    const id = PREVIEW + PREVIEW_ID;
    const size = containerSizes.get(id);
    const node: CardNode = {
      ...cardNode(previewed, layout, mode, size, preview.center),
      id,
      // Centered on the pointer even before its size is known, and on the grid like the card will be.
      position: snapCenter(preview.center, { width: 0, height: 0 }, layout.grid ?? DEFAULT_GRID),
      origin: [0.5, 0.5],
      draggable: false,
      selectable: false,
      focusable: false,
      connectable: false,
      zIndex: 1000,
      className: 'opacity-80',
      style: { pointerEvents: 'none' },
    };
    const target = previewTarget === undefined ? undefined : containerId(previewTarget);
    const others = shownNodes.map((n) =>
      n.type === 'container' && n.id === target ? { ...n, data: { ...n.data, isTarget: true } } : n,
    );
    return [...others, node];
  }, [shownNodes, preview, previewed, previewTarget, containerSizes, layout, mode]);

  useEffect(() => {
    // Without cards it would wait, and then move the first one that is added.
    if (fitRequest > 0 && store.getState().graph?.nodes.length) void fitView({ padding: '8%', maxZoom: 1 });
  }, [store, fitRequest, fitView]);

  // Show all of a new arrangement, wherever it is, and go back if it isn't kept.
  const viewBefore = useRef<Viewport>(undefined);
  useEffect(() => {
    if (arrangement) {
      const view = viewRect();
      const rects = cardRects({ ...store.getState(), layout: { ...store.getState().layout, nodes: arrangement.nodes } });
      const isInView = [...(arrangement.ids ?? [])].every((id) => isInside(rects.get(id)!, view));
      if (arrangement.ids && isInView) return;
      viewBefore.current ??= getViewport();
      void fitView({ padding: '8%', maxZoom: 1 });
    } else if (viewBefore.current) {
      void setViewport(viewBefore.current);
      viewBefore.current = undefined;
    }
  }, [store, arrangement, viewRect, fitView, getViewport, setViewport]);
  const keep = useCallback(() => {
    viewBefore.current = undefined;
    onArranged?.(true);
  }, [onArranged]);
  useEffect(() => {
    if (!isArranging) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const { target, key, repeat } = event;
      if (!isCanvas(target) || repeat || (key !== 'Escape' && key !== 'Enter')) return;
      if (key === 'Enter' && target instanceof Element && target.closest('button')) return;
      event.preventDefault();
      if (key === 'Enter') keep();
      else onArranged?.(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isArranging, keep, onArranged]);

  // A card that was added out of sight comes into view, so its text can be typed.
  const typedCard = editing?.kind === 'card' ? editing.id : undefined;
  const typedAt = typedCard === undefined ? undefined : layout.nodes.get(typedCard)?.position;
  const isTypedPlaced = typedAt !== undefined && sizes.has(typedCard!);
  useEffect(() => {
    if (!isTypedPlaced) return;
    const { layout, sizes } = store.getState();
    const [at, size, view] = [layout.nodes.get(typedCard!)!.position!, sizes.get(typedCard!)!, viewRect()];
    if (!isInside({ ...at, ...size }, view))
      void setCenter(at.x + size.width / 2, at.y + size.height / 2, { zoom: getZoom(), duration: 200 });
  }, [store, typedCard, isTypedPlaced, viewRect, setCenter, getZoom]);

  const onNodesChange = useCallback<OnNodesChange<CanvasNode>>(
    (changes) => {
      const measured: [string, Size][] = [];
      const moves: [string, Point][] = [];
      const { graph, layout, sizes } = store.getState();
      const grid = layout.grid ?? DEFAULT_GRID;
      // A group moves alone, even if cards elsewhere are selected.
      const group = [...changes].find((c) => c.type === 'position' && c.position && c.id.startsWith(CONTAINER));
      if (graph && group?.type === 'position' && dragKey.current) {
        const id = group.id.slice(CONTAINER.length);
        const rect = containerRects(graph, cardRects(store.getState())).find((c) => c.subgraph.id === id)?.rect;
        if (!rect) return;
        const ids = nodesInGroup(graph, id);
        const others = inView(othersThan(store.getState(), ids, id), viewRect());
        const raw = { ...rect, ...group.position! };
        const near = pull(raw, others, GUIDE_REACH / getZoom());
        const by = (to: number, from: number) => Math.round((to - from) / grid) * grid;
        const dx = near.x === undefined ? by(raw.x, rect.x) : raw.x + near.x - rect.x;
        const dy = near.y === undefined ? by(raw.y, rect.y) : raw.y + near.y - rect.y;
        setGuides(guidesFor({ ...rect, x: rect.x + dx, y: rect.y + dy }, others));
        const members = ids.flatMap((member): [string, Point][] => {
          const at = layout.nodes.get(member)?.position;
          return at ? [[member, { x: at.x + dx, y: at.y + dy }]] : [];
        });
        store.moveNodes(members, dragKey.current);
        return;
      }
      const picked: [string, boolean][] = [];
      for (const change of changes) {
        if (change.type === 'dimensions' && change.dimensions) measured.push([change.id, change.dimensions]);
        else if (change.type === 'position' && change.position) {
          const size = sizes.get(change.id);
          const from = layout.nodes.get(change.id)?.position;
          if (!size || !from) continue;
          // Arrow keys send steps smaller than the grid, so move one full grid step instead.
          const to = dragKey.current
            ? change.position
            : {
                x: from.x + Math.sign(change.position.x - from.x) * grid,
                y: from.y + Math.sign(change.position.y - from.y) * grid,
              };
          moves.push([change.id, to]);
        } else if (change.type === 'select') picked.push([change.id, change.selected]);
      }
      if (measured.length > 0) {
        // The store ignores IDs that aren't graph nodes, and only containers are read from here.
        store.setSizes(measured);
        setContainerSizes((previous) => new Map([...previous, ...measured]));
      }
      if (moves.length > 0) {
        // All by the same distance, so cards that are lined up stay that way.
        const [[first, to]] = moves;
        const snapped = snapCenter(to, sizes.get(first)!, grid);
        const shift = { x: snapped.x - to.x, y: snapped.y - to.y };
        if (dragKey.current) {
          const others = inView(
            othersThan(
              store.getState(),
              moves.map(([id]) => id),
            ),
            viewRect(),
          );
          const moving = boundsOf(moves.map(([id, at]) => ({ ...at, ...sizes.get(id)! })));
          const near = pull(moving, others, GUIDE_REACH / getZoom());
          shift.x = near.x ?? shift.x;
          shift.y = near.y ?? shift.y;
          setGuides(guidesFor({ ...moving, x: moving.x + shift.x, y: moving.y + shift.y }, others));
        } else {
          // A card that is off the grid shouldn't also move sideways.
          const from = layout.nodes.get(first)!.position!;
          if (to.x === from.x) shift.x = 0;
          if (to.y === from.y) shift.y = 0;
        }
        store.moveNodes(
          moves.map(([id, at]) => [id, { x: at.x + shift.x, y: at.y + shift.y }]),
          dragKey.current ?? 'arrow-keys',
        );
      }
      if (picked.length > 0) {
        onSelect(({ nodes, edges }) => ({ nodes: withChanges(nodes, picked), edges }));
      }
    },
    [store, onSelect, viewRect, getZoom],
  );

  const onEdgesChange = useCallback<OnEdgesChange<LabeledEdge>>(
    (changes) => {
      const picked: [string, boolean][] = [];
      for (const change of changes) if (change.type === 'select') picked.push([change.id, change.selected]);
      if (picked.length > 0) onSelect(({ nodes, edges }) => ({ nodes, edges: withChanges(edges, picked) }));
    },
    [onSelect],
  );

  const add = useCallback(
    (card: NewCard, center: Point, options: { from?: string; isFree?: boolean }) => {
      // One that was dropped on a group goes in it.
      const to = options.isFree ? undefined : groupUnder(store.getState(), center);
      const result = store.addCard(card, center, { ...options, to });
      onProblem?.('problem' in result ? result.problem : undefined);
      // After the click that ends a drag, which would clear the selection.
      if ('id' in result) setTimeout(() => onAdded?.(result.id, 'card'));
    },
    [store, onAdded, onProblem],
  );

  /** React Flow reports the end of a moved arrow as the end of a new one too. */
  const isReconnecting = useRef(false);
  const onReconnectEnd = useCallback(
    (
      event: MouseEvent | TouchEvent,
      edge: LabeledEdge,
      fixed: 'source' | 'target',
      { toNode, toHandle }: FinalConnectionState,
    ) => {
      // After the event for a new arrow.
      setTimeout(() => (isReconnecting.current = false));
      const { graph, layout } = store.getState();
      const before = graph?.edges.find((e) => e.id === edge.id);
      const { under, x, y } = whatIsUnder(event);
      const target = toNode?.id ?? under?.closest<HTMLElement>('.react-flow__node')?.dataset.id;
      if (!before || !graph!.nodes.some((n) => n.id === target)) return;
      const end = fixed === 'source' ? 'target' : 'source';
      const side = nearDot(toHandle, x, y) ? (toHandle!.id as HandleSide) : undefined;
      if (before[end] === target) {
        if (side && side !== layout.edges.get(edge.id)?.[`${end}Handle`])
          store.patchEdge(edge.id, { [`${end}Handle`]: side }, 'handles');
        return;
      }
      const result = store.reconnect(edge.id, end, target!, side);
      onProblem?.('problem' in result ? result.problem : undefined);
      if ('id' in result) onSelect({ ...NOTHING, edges: new Set([result.id]) });
    },
    [store, onProblem, onSelect],
  );

  const onConnectEnd = useCallback<OnConnectEnd>(
    (event, { fromNode, fromHandle, toNode, toHandle }) => {
      if (isReconnecting.current) return;
      const { graph, layout, sizes } = store.getState();
      const source = graph?.nodes.find((n) => n.id === fromNode?.id);
      if (!source) return;
      const { under, x, y } = whatIsUnder(event);
      // Anywhere on a card will do, not only its dots.
      const target = toNode?.id ?? under?.closest<HTMLElement>('.react-flow__node')?.dataset.id;
      if (target !== undefined && graph!.nodes.some((n) => n.id === target)) {
        // Letting go where the arrow started means never mind.
        if (target === source.id && (!toHandle || toHandle.id === fromHandle?.id)) return;
        const rect = (id: string): Rect => ({ ...layout.nodes.get(id)!.position!, ...sizes.get(id)! });
        const count = graph!.edges.filter((e) => [e.source, e.target].sort().join() === [source.id, target].sort().join()).length;
        const auto = target === source.id ? SELF_LOOP : pickHandles(rect(source.id), rect(target), count);
        // Sides that would be picked anyway stay automatic, so they follow when a card moves.
        const isAuto = !toHandle || (auto.source === fromHandle?.id && auto.target === toHandle.id);
        const sides = { sourceHandle: fromHandle?.id as HandleSide, targetHandle: toHandle?.id as HandleSide };
        onProblem?.(store.connect(source.id, target, isAuto ? {} : sides));
      } else if (under?.classList.contains('react-flow__pane')) {
        add(cardAfter(source, layout), screenToFlowPosition({ x, y }, { snapToGrid: false }), { from: source.id });
      }
    },
    [store, add, onProblem, screenToFlowPosition],
  );

  useEffect(() => {
    if (!isEditable) return;
    const { nodes, edges, group } = selection;
    const [card] = nodes.size === 1 && edges.size === 0 ? nodes : [];
    const [arrow] = edges.size === 1 && nodes.size === 0 ? edges : [];
    const select = (ids: Iterable<string>) => onSelect({ ...NOTHING, nodes: new Set(ids) });
    const chosen = () => {
      const { graph } = store.getState();
      return graph && group !== undefined ? new Set(nodesInGroup(graph, group)) : nodes;
    };
    const removeChosen = () => {
      const problem = store.removeItems(chosen(), edges);
      onProblem?.(problem);
      if (!problem) onSelect(NOTHING);
    };
    const paste = (clip: Clip | undefined, view?: Rect) => {
      if (!clip) return;
      const result = store.paste(clip, view);
      onProblem?.('problem' in result ? result.problem : undefined);
      if ('ids' in result) select(result.ids);
    };
    const shortcuts: Record<string, (() => void) | undefined | false> = {
      a: () => select(store.getState().graph?.nodes.map((n) => n.id) ?? []),
      d: chosen().size > 0 && (() => paste(store.copy(chosen(), group))),
    };
    const keys: Record<string, (() => void) | undefined | false> = {
      Escape: group !== undefined && (() => onSelect(NOTHING)),
      Delete: nodes.size + edges.size > 0 || group !== undefined ? removeChosen : undefined,
      Enter:
        card !== undefined
          ? () => onEdit?.({ kind: 'card', id: card, part: 'text' })
          : arrow !== undefined
            ? () => onEdit?.({ kind: 'edge', id: arrow, part: 'text' })
            : group !== undefined && (() => onEdit?.({ kind: 'group', id: group, part: 'text' })),
      Tab: card !== undefined && (() => addNext(card)),
    };
    keys.Backspace = keys.Delete;
    const onKeyDown = (event: KeyboardEvent) => {
      const { target, key, repeat } = event;
      if (event.altKey || !isCanvas(target)) return;
      const hasModifier = event.metaKey || event.ctrlKey;
      if (event.shiftKey && (hasModifier || key === 'Tab')) return;
      // Buttons on the canvas keep their own keys.
      if ((key === 'Enter' || key === 'Tab') && (repeat || (target instanceof Element && target.closest('button')))) return;
      const action = hasModifier ? shortcuts[key.toLowerCase()] : keys[key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    // These events go to where the text cursor last was, which can be anywhere, so look at what has the focus.
    const onCopy = (event: ClipboardEvent) => {
      const { activeElement: focused } = document;
      if (!isCanvas(focused) || !event.clipboardData) return;
      // Text that was selected on the page, with nothing chosen on the canvas since.
      if (focused === document.body && !getSelection()?.isCollapsed) return;
      const clip = store.copy(chosen(), group);
      if (!clip) return;
      event.preventDefault();
      event.clipboardData.setData('text/plain', clip.text);
      event.clipboardData.setData(CLIP_TYPE, clip.extra ?? '');
      if (event.type === 'cut') removeChosen();
    };
    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain');
      if (!isCanvas(document.activeElement) || !text) return;
      event.preventDefault();
      paste({ text, extra: event.clipboardData!.getData(CLIP_TYPE) }, viewRect());
    };
    // Before React Flow, so that the Enter that selects a card doesn't also open its text.
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCopy);
    document.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCopy);
      document.removeEventListener('paste', onPaste);
    };
  }, [isEditable, store, selection, onSelect, onProblem, onEdit, addNext, viewRect]);

  const startDrag = useCallback(
    (moved: CanvasNode[]) => {
      dragKey.current = `drag:${crypto.randomUUID()}`;
      const state = store.getState();
      if (!isEditable || !state.graph || moved.some((n) => n.type === 'container')) return;
      const ids = moved.map((n) => n.id);
      setDrag(startOfDrag(state.graph, cardRects(state), ids));
    },
    [store, isEditable],
  );
  const stopDrag = useCallback(() => {
    // React Flow may still report the final position after the drag has stopped.
    setTimeout(() => {
      const key = dragKey.current;
      dragKey.current = undefined;
      setDrag(undefined);
      setGuides([]);
      const state = store.getState();
      if (!drag || !state.graph) return;
      const targets = [...dropTargets(state.graph, drag, cardRects(state))];
      if (targets.length === 0) return;
      const problems = [...new Set(targets.map(([, to]) => to))].map((to) =>
        store.moveToGroup(new Set(targets.filter(([, other]) => other === to).map(([id]) => id)), to, key),
      );
      onProblem?.(problems.find((p) => p !== undefined));
    });
  }, [store, drag, onProblem]);

  // A selected card can be gone, for example after undoing it.
  const chosenIds = new Set(
    graph && selection.group !== undefined
      ? nodesInGroup(graph, selection.group)
      : graph?.nodes.map((n) => n.id).filter((id) => selection.nodes.has(id)),
  );
  const groupSelected = () => {
    const result = store.groupCards(chosenIds);
    onProblem?.('problem' in result ? result.problem : undefined);
    if ('id' in result) onAdded?.(result.id, 'group');
  };

  const rectsOfChosen = () => new Map([...cardRects(store.getState())].filter(([id]) => chosenIds.has(id)));
  const move = (moves: Iterable<[string, Point]>) => store.moveNodes(moves, `arrange:${crypto.randomUUID()}`);

  return (
    <ReactFlow<CanvasNode, LabeledEdge>
      ref={frame}
      // The README credits React Flow, and builds include its license.
      proOptions={{ hideAttribution: true }}
      nodes={shown}
      edges={shownEdges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeDragStart={(_, node, moved) => startDrag(node.type === 'container' ? [node] : moved)}
      onNodeDragStop={stopDrag}
      onSelectionDragStart={(_, moved) => startDrag(moved)}
      onSelectionDragStop={stopDrag}
      onPaneClick={() => selection.group !== undefined && onSelect(NOTHING)}
      onMoveEnd={(_, viewport) => store.setViewport(viewport)}
      defaultViewport={layout.viewport}
      connectionMode={ConnectionMode.Loose}
      nodesConnectable={isEditable}
      nodesDraggable={!isArranging}
      elementsSelectable={!isArranging}
      connectOnClick={false}
      connectionLineType={ConnectionLineType.SmoothStep}
      onConnectEnd={onConnectEnd}
      onReconnect={isEditable ? KEEP : undefined}
      onReconnectStart={() => (isReconnecting.current = true)}
      onReconnectEnd={onReconnectEnd}
      reconnectRadius={8}
      // In front, an arrow would cross out its own label.
      elevateEdgesOnSelect={false}
      onNodeDoubleClick={(event, node) => {
        if (node.type === 'container') return onEdit?.({ kind: 'group', id: node.id.slice(CONTAINER.length), part: 'text' });
        const part = (event.target as Element).closest<HTMLElement>('[data-part]')?.dataset.part;
        onEdit?.({ kind: 'card', id: node.id, part: part === undefined ? 'text' : part === 'pill' ? part : Number(part) });
      }}
      onEdgeDoubleClick={(_, edge) => arrows?.onEdit(edge.id)}
      deleteKeyCode={null}
      minZoom={0.1}
      zoomOnScroll={!embedded}
      preventScrolling={!embedded}
      // The toolbox is sized to fit in this.
      className={`${mode} @container-size`}
      style={variables}
    >
      <Background
        gap={Math.max(layout.grid ?? DEFAULT_GRID, DEFAULT_GRID) * 2}
        color="color-mix(in srgb, var(--arrow) 40%, transparent)"
      />
      <Controls showInteractive={false} />
      {isEditable && (
        <Toolbox
          styling={layout}
          mode={mode}
          onAdd={(card, center, isFree) => add(card, center, { isFree })}
          onPreview={setPreview}
        />
      )}
      {isEditable && chosenIds.size > 1 && !drag && (
        <Panel position="top-center">
          <ArrangeBar
            count={chosenIds.size}
            onGroup={selection.group === undefined ? groupSelected : undefined}
            onAlign={(to: Alignment) => move(align(rectsOfChosen(), to, layout.grid))}
            onDistribute={(axis) => move(distribute(rectsOfChosen(), axis))}
            onTidy={() => onArrange?.({ ids: chosenIds })}
          />
        </Panel>
      )}
      {isArranging && (
        // The Arrange menu covers the top.
        <Panel position="bottom-center">
          <KeepBar onKeep={keep} onCancel={() => onArranged?.(false)} />
        </Panel>
      )}
      {guides.length > 0 && (
        <ViewportPortal>
          <svg data-testid="guides" className="pointer-events-none absolute z-[1002] size-px overflow-visible" aria-hidden>
            {guides.map(({ axis, at, from, to }) => (
              <path
                key={`${axis}${at}`}
                d={axis === 'x' ? `M${at} ${from}V${to}` : `M${from} ${at}H${to}`}
                stroke="#e5348b"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
        </ViewportPortal>
      )}
      {isEditable && graph?.nodes.length === 0 && !preview && (
        <Panel position="top-center" className="pointer-events-none mt-[25vh]! text-sm text-[var(--label)]">
          Drag a card here, or click it to add it.
        </Panel>
      )}
    </ReactFlow>
  );
}

/** Moving an arrow is handled when it ends, because it can end anywhere on a card. */
const KEEP: OnReconnect<LabeledEdge> = () => {};
/** How close cards have to be to line up, on the screen. */
const GUIDE_REACH = 6;
const CLIP_TYPE = 'application/x-mermade';
/** How close to a dot an arrow has to end to stay on that side. */
const DOT_REACH = 16;

/** Whether nothing else could be meant by a key, such as text in a field. */
const isCanvas = (target: EventTarget | null) =>
  target === document.body ||
  (target instanceof Element && target.closest('.react-flow') !== null && !target.closest('input, textarea'));

function whatIsUnder(event: MouseEvent | TouchEvent) {
  const { clientX: x, clientY: y } = 'changedTouches' in event ? event.changedTouches[0] : event;
  return { under: document.elementFromPoint(x, y), x, y };
}

function nearDot(handle: { id?: string | null; nodeId: string } | null, x: number, y: number): boolean {
  if (!handle) return false;
  const dot = document.querySelector(
    `.react-flow__node[data-id="${CSS.escape(handle.nodeId)}"] .react-flow__handle-${handle.id}`,
  );
  if (!dot) return false;
  const { left, top, width, height } = dot.getBoundingClientRect();
  return Math.hypot(left + width / 2 - x, top + height / 2 - y) <= DOT_REACH;
}

/** A new card in the same style as the one before it. */
function cardAfter(source: GraphNode, layout: Layout): NewCard {
  const style = registeredStyle(source, layout.styles);
  return style ? { prefix: 'card', label: 'Card', style } : { prefix: 'step', label: 'Step' };
}

/** Returns a message if the text couldn't be changed. */
function writeText(
  store: WorkspaceStore,
  { kind, id, part }: Editing,
  text: string,
  onRenamed: (group: string) => void,
): string | undefined {
  if (kind === 'edge') return store.setEdgeLabel(id, text);
  const lines = toLines(text);
  if (kind === 'group') {
    if (lines.length === 0) return undefined;
    const result = store.renameGroup(id, lines.join(' '));
    if ('problem' in result) return result.problem;
    if (result.id !== id) onRenamed(result.id);
    return undefined;
  }
  if (part === 'pill') return store.setCardText(id, { pill: text });
  if (part === 'text') {
    return lines.length === 0 ? undefined : store.setCardText(id, { title: lines[0], subtitle: lines.slice(1).join('\n') });
  }
  const { graph, layout } = store.getState();
  const node = graph?.nodes.find((n) => n.id === id);
  if (!node) return undefined;
  const { slots } = readCard(node, layout);
  return store.setCardText(id, { slots: slots.map((slot, i) => (i === part ? { ...slot, label: text } : slot)) });
}

/** Puts a field in place of the text that is being changed. */
function withField(
  nodes: CanvasNode[],
  edges: LabeledEdge[],
  editing: Editing | undefined,
  onFinish: FinishEdit,
): [CanvasNode[], LabeledEdge[]] {
  if (!editing) return [nodes, edges];
  const { kind, id, part } = editing;
  if (kind === 'edge') return [nodes, edges.map((e) => (e.id === id ? { ...e, data: { ...e.data!, onFinish } } : e))];
  const nodeId = kind === 'group' ? containerId(id) : id;
  return [
    nodes.map((n): CanvasNode => {
      if (n.id !== nodeId) return n;
      return n.type === 'container'
        ? { ...n, data: { ...n.data, onFinish } }
        : { ...n, data: { ...n.data, editing: { part, onFinish } } };
    }),
    edges,
  ];
}

function withChanges(previous: ReadonlySet<string>, changes: [string, boolean][]): ReadonlySet<string> {
  const next = new Set(previous);
  for (const [id, on] of changes) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** The group that a card dropped here would go in. */
function groupUnder(state: WorkspaceState, center: Point): string | undefined {
  return state.graph && groupAt(startOfDrag(state.graph, cardRects(state), []).groups, center);
}

function cardNode(n: GraphNode, layout: Layout, mode: PageMode, size: Size | undefined, position: Point | undefined): CardNode {
  return {
    id: n.id,
    type: 'card',
    // Unplaced nodes are rendered invisibly, so they can be measured before placement.
    position: position ?? { x: 0, y: 0 },
    data: {
      ...readCard(n, layout),
      ...nodeAppearance(n, layout, mode),
      box: size,
      size: layout.nodes.get(n.id)?.size,
      placed: position !== undefined,
    },
    measured: size,
  };
}

function cardRects({ graph, layout, sizes }: WorkspaceState): Map<string, Rect> {
  const rects = new Map<string, Rect>();
  for (const { id } of graph?.nodes ?? []) {
    const position = layout.nodes.get(id)?.position;
    const size = sizes.get(id);
    if (position && size) rects.set(id, { ...position, ...size });
  }
  return rects;
}

/** Everything that dragged cards could line up with: other cards, and for a group, other groups. */
function othersThan(state: WorkspaceState, ids: string[], group?: string): Rect[] {
  const moved = new Set(ids);
  const rects = cardRects(state);
  const cards = [...rects].flatMap(([id, rect]) => (moved.has(id) ? [] : [rect]));
  if (group === undefined || !state.graph) return cards;
  const { graph } = state;
  const around = new Set(ids.flatMap((id) => groupsAround(graph, id)));
  return [...cards, ...containerRects(graph, rects).flatMap(({ subgraph, rect }) => (around.has(subgraph.id) ? [] : [rect]))];
}

const isInside = (r: Rect, view: Rect) =>
  r.x >= view.x && r.y >= view.y && r.x + r.width <= view.x + view.width && r.y + r.height <= view.y + view.height;
const inView = (rects: Rect[], view: Rect) => rects.filter((r) => overlaps(r, view));

function buildElements(
  graph: WorkspaceState['graph'],
  mode: PageMode,
  layout: WorkspaceState['layout'],
  sizes: WorkspaceState['sizes'],
  containerSizes: ReadonlyMap<string, Size>,
  selection: Selection,
  arrow: string,
  drag: Drag | undefined,
  pickGroup: ((id: string) => void) | undefined,
  arrows: { onPick: (id: string) => void; onEdit: (id: string) => void } | undefined,
): { nodes: CanvasNode[]; edges: LabeledEdge[] } {
  if (!graph) return { nodes: [], edges: [] };

  const nodeRects = new Map<string, Rect>();
  const pointed = new Set<string>();
  const cards = graph.nodes.map((n): CardNode => {
    const position = layout.nodes.get(n.id)?.position;
    const size = sizes.get(n.id);
    if (position && size) nodeRects.set(n.id, { ...position, ...size });
    const card = cardNode(n, layout, mode, size, position);
    if (POINTED.has(card.data.shape)) pointed.add(n.id);
    return { ...card, selected: selection.nodes.has(n.id) };
  });

  const canvasIds = new Map(graph.nodes.map((n) => [n.id, n.id]));
  const endpointRects = new Map(nodeRects);
  const targets = new Set(drag && dropTargets(graph, drag, nodeRects).values());
  const containers = containerRects(graph, nodeRects).map(({ subgraph, depth, rect: current }): ContainerNode => {
    const rect = drag?.groups.get(subgraph.id) ?? current;
    canvasIds.set(subgraph.id, containerId(subgraph.id));
    endpointRects.set(subgraph.id, rect);
    return {
      id: containerId(subgraph.id),
      type: 'container',
      position: { x: rect.x, y: rect.y },
      width: rect.width,
      height: rect.height,
      // React Flow drops a node's edge anchors unless it gets back the size it reported.
      measured: containerSizes.get(containerId(subgraph.id)),
      data: {
        title: subgraph.title,
        look: subgraph.look,
        isSelected: selection.group === subgraph.id,
        isTarget: targets.has(subgraph.id),
        onPick: pickGroup && (() => pickGroup(subgraph.id)),
      },
      style: { pointerEvents: 'none' },
      selectable: false,
      focusable: false,
      zIndex: depth - 1000,
    };
  });

  const parallel = new Map<string, number>();
  const edges: LabeledEdge[] = [];
  for (const e of graph.edges) {
    const source = endpointRects.get(e.source);
    const target = endpointRects.get(e.target);
    if (!source || !target || e.stroke === 'invisible') continue;
    const pair = JSON.stringify([e.source, e.target].sort());
    const index = parallel.get(pair) ?? 0;
    parallel.set(pair, index + 1);
    const saved = layout.edges.get(e.id);
    const auto = e.source === e.target ? SELF_LOOP : pickHandles(source, target, index);
    const sourceHandle = saved?.sourceHandle ?? auto.source;
    const targetHandle = saved?.targetHandle ?? auto.target;
    const isSelected = selection.edges.has(e.id);
    const color = e.look?.stroke ?? arrow;
    const marker = { ...MARKER, color };
    edges.push({
      id: e.id,
      type: 'smoothstep',
      source: canvasIds.get(e.source)!,
      target: canvasIds.get(e.target)!,
      sourceHandle,
      targetHandle,
      data: {
        label: e.label,
        labelColor: e.look?.color,
        labelOffset: saved?.labelOffset,
        sourceOffset: pointed.has(e.source) ? 0 : clampOffset(saved?.sourceOffset ?? 0, sourceHandle, source),
        targetOffset: pointed.has(e.target) ? 0 : clampOffset(saved?.targetOffset ?? 0, targetHandle, target),
        onPick: arrows && (() => arrows.onPick(e.id)),
        onEdit: arrows && (() => arrows.onEdit(e.id)),
      },
      selected: isSelected,
      reconnectable: arrows !== undefined && isSelected,
      markerStart: e.arrowStart ? marker : undefined,
      markerEnd: e.arrowEnd ? marker : undefined,
      style: {
        stroke: isSelected ? '#38bdf8' : color,
        strokeWidth: e.look?.strokeWidth ?? (e.stroke === 'thick' ? 3 : 1.5),
        strokeDasharray: (e.look?.isDashed ?? e.stroke === 'dotted') ? '4 4' : undefined,
      },
    });
  }
  return { nodes: [...containers, ...cards], edges };
}
