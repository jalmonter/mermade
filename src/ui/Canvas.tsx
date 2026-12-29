import {
  Background,
  ConnectionLineType,
  ConnectionMode,
  Controls,
  MarkerType,
  Panel,
  ReactFlow,
  useReactFlow,
  type OnConnectEnd,
  type OnEdgesChange,
  type OnNodesChange,
} from '@xyflow/react';
import { readCard } from '../core/cardText';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react';
import { previewNode } from '../core/build';
import { dropTargets, groupAt, startOfDrag, type Drag } from '../core/drop';
import { nodesInGroup } from '../core/groups';
import { clampOffset, containerRects, DEFAULT_GRID, pickHandles, snapCenter } from '../core/geometry';
import type { Shape } from '../core/shapes';
import type { NewCard, WorkspaceState, WorkspaceStore } from '../core/store';
import { nodeAppearance, registeredStyle, resolveColors, type PageMode } from '../core/styles';
import { useCanvasColor } from './usePageMode';
import type { GraphNode } from '../core/parse';
import type { HandleSide, Layout, Point, Rect, Size } from '../core/workspace';
import { edgeTypes, type LabeledEdge } from './edges';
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
  onProblem?: (message: string | undefined) => void;
  /** Part of a longer page: scrolling moves the page instead of zooming. */
  embedded?: boolean;
}

export function Canvas({ mode, store, state, selection, onSelect, onAdded, onProblem, embedded = false }: Props) {
  const { graph, layout, sizes, fitRequest } = state;
  const { fitView, screenToFlowPosition } = useReactFlow();
  const isEditable = onAdded !== undefined;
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

  const [preview, setPreview] = useState<CardPreview>();
  const previewCard = preview?.card;
  const previewed = useMemo(() => previewCard && previewNode({ ...previewCard, id: PREVIEW_ID }), [previewCard]);
  const previewTarget = preview && groupUnder(state, preview.center);

  const { nodes, edges } = useMemo(
    () => buildElements(graph, layout, sizes, containerSizes, selection, colors.arrow, drag, pickGroup),
    [graph, layout, sizes, containerSizes, selection, colors.arrow, drag, pickGroup],
  );

  const shown = useMemo((): CanvasNode[] => {
    if (!preview || !previewed) return nodes;
    const id = PREVIEW + PREVIEW_ID;
    const size = containerSizes.get(id);
    const node: CardNode = {
      ...cardNode(previewed, layout, size, preview.center),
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
    const others = nodes.map((n) =>
      n.type === 'container' && n.id === target ? { ...n, data: { ...n.data, isTarget: true } } : n,
    );
    return [...others, node];
  }, [nodes, preview, previewed, previewTarget, containerSizes, layout]);

  useEffect(() => {
    // Without cards it would wait, and then move the first one that is added.
    if (fitRequest > 0 && store.getState().graph?.nodes.length) void fitView({ padding: '8%', maxZoom: 1 });
  }, [store, fitRequest, fitView]);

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
        const by = (to: number, from: number) => Math.round((to - from) / grid) * grid;
        const [dx, dy] = [by(group.position!.x, rect.x), by(group.position!.y, rect.y)];
        const members = nodesInGroup(graph, id).flatMap((member): [string, Point][] => {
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
          moves.push([change.id, snapCenter(to, size, grid)]);
        } else if (change.type === 'select') picked.push([change.id, change.selected]);
      }
      if (measured.length > 0) {
        // The store ignores IDs that aren't graph nodes, and only containers are read from here.
        store.setSizes(measured);
        setContainerSizes((previous) => new Map([...previous, ...measured]));
      }
      if (moves.length > 0) store.moveNodes(moves, dragKey.current ?? 'arrow-keys');
      if (picked.length > 0) {
        onSelect(({ nodes, edges }) => ({ nodes: withChanges(nodes, picked), edges }));
      }
    },
    [store, onSelect],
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

  const onConnectEnd = useCallback<OnConnectEnd>(
    (event, { fromNode, fromHandle, toNode, toHandle }) => {
      const { graph, layout, sizes } = store.getState();
      const source = graph?.nodes.find((n) => n.id === fromNode?.id);
      if (!source) return;
      const { clientX: x, clientY: y } = 'changedTouches' in event ? event.changedTouches[0] : event;
      const under = document.elementFromPoint(x, y);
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
        const style = registeredStyle(source, layout.styles);
        const card = style ? { prefix: 'card', label: 'Card', style } : { prefix: 'step', label: 'Step' };
        add(card, screenToFlowPosition({ x, y }, { snapToGrid: false }), { from: source.id });
      }
    },
    [store, add, onProblem, screenToFlowPosition],
  );

  useEffect(() => {
    const { group } = selection;
    if (!isEditable || (selection.nodes.size + selection.edges.size === 0 && group === undefined)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const isEscape = event.key === 'Escape' && group !== undefined;
      if (!isEscape && event.key !== 'Delete' && event.key !== 'Backspace') return;
      // Only when nothing else could be meant, such as text in a field.
      const { target } = event;
      if (target !== document.body && !(target instanceof Element && target.closest('.react-flow'))) return;
      event.preventDefault();
      if (isEscape) return onSelect(NOTHING);
      const { graph } = store.getState();
      const nodes = graph && group !== undefined ? new Set(nodesInGroup(graph, group)) : selection.nodes;
      const problem = store.removeItems(nodes, selection.edges);
      onProblem?.(problem);
      if (!problem) onSelect(NOTHING);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEditable, store, selection, onSelect, onProblem]);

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

  const groupSelected = () => {
    const result = store.groupCards(selection.nodes);
    onProblem?.('problem' in result ? result.problem : undefined);
    if ('id' in result) onAdded?.(result.id, 'group');
  };

  return (
    <ReactFlow<CanvasNode, LabeledEdge>
      // The README credits React Flow, and builds include its license.
      proOptions={{ hideAttribution: true }}
      nodes={shown}
      edges={edges}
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
      connectOnClick={false}
      connectionLineType={ConnectionLineType.SmoothStep}
      onConnectEnd={onConnectEnd}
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
        <Toolbox styling={layout} onAdd={(card, center, isFree) => add(card, center, { isFree })} onPreview={setPreview} />
      )}
      {isEditable && selection.nodes.size > 1 && !drag && (
        <Panel position="top-center">
          <button
            type="button"
            onClick={groupSelected}
            className="cursor-pointer rounded-lg border border-line bg-raised px-3 py-1.5 text-sm text-ink shadow-lg hover:bg-hover"
          >
            Group {selection.nodes.size} cards
          </button>
        </Panel>
      )}
      {isEditable && graph?.nodes.length === 0 && !preview && (
        <Panel position="top-center" className="pointer-events-none mt-[25vh]! text-sm text-[var(--label)]">
          Drag a card here, or click it to add it.
        </Panel>
      )}
    </ReactFlow>
  );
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

function cardNode(n: GraphNode, layout: Layout, size: Size | undefined, position: Point | undefined): CardNode {
  return {
    id: n.id,
    type: 'card',
    // Unplaced nodes are rendered invisibly, so they can be measured before placement.
    position: position ?? { x: 0, y: 0 },
    data: {
      ...readCard(n, layout),
      ...nodeAppearance(n, layout),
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

function buildElements(
  graph: WorkspaceState['graph'],
  layout: WorkspaceState['layout'],
  sizes: WorkspaceState['sizes'],
  containerSizes: ReadonlyMap<string, Size>,
  selection: Selection,
  arrow: string,
  drag: Drag | undefined,
  pickGroup: ((id: string) => void) | undefined,
): { nodes: CanvasNode[]; edges: LabeledEdge[] } {
  if (!graph) return { nodes: [], edges: [] };

  const nodeRects = new Map<string, Rect>();
  const pointed = new Set<string>();
  const cards = graph.nodes.map((n): CardNode => {
    const position = layout.nodes.get(n.id)?.position;
    const size = sizes.get(n.id);
    if (position && size) nodeRects.set(n.id, { ...position, ...size });
    const card = cardNode(n, layout, size, position);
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
      },
      selected: isSelected,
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
