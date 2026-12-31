import { useMemo, useState } from 'react';
import { partNames, partsAsText, readCard, type CardText } from '../core/cardText';
import { nodesInGroup } from '../core/groups';
import type { GraphEdge, GraphNode, GraphSubgraph } from '../core/parse';
import type { Shape } from '../core/shapes';
import type { WorkspaceState, WorkspaceStore } from '../core/store';
import { baseOf, canHaveShape, registeredStyle, SLOT_STATES, STYLES, type PageMode, type Slot } from '../core/styles';
import { HANDLES, type HandleSide } from '../core/workspace';
import { ignoredSettings, routeArrows, routeInput } from '../core/route';
import { isStyleLocked } from '../core/writeback';
import { NumberField, SelectField, TextField } from './fields';
import { IconPicker } from './IconPicker';
import { STYLE_NAMES, StyleEditor } from './StyleEditor';

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);
const named = <T extends string>(values: readonly T[]) => values.map((v) => [v, capitalize(v)] as const);
const LINES = [
  ['normal', 'Solid'],
  ['dotted', 'Dotted'],
  ['thick', 'Thick'],
] as const;
const HEADS = [
  ['end', 'At the end'],
  ['both', 'At both ends'],
  ['none', 'None'],
] as const;
const SHAPE_NAMES: [Shape, string][] = [
  ['rect', 'Rectangle'],
  ['round', 'Rounded'],
  ['stadium', 'Start or end'],
  ['diamond', 'Decision'],
  ['cylinder', 'Database'],
  ['lean-right', 'Input or output'],
  ['lean-left', 'Input or output, mirrored'],
  ['subroutine', 'Process'],
  ['hexagon', 'Hexagon'],
  ['circle', 'Circle'],
  ['doublecircle', 'Double circle'],
  ['flag', 'Flag'],
  ['trapezoid', 'Trapezoid'],
  ['inv-trapezoid', 'Trapezoid, upside down'],
];
const NO_GROUP = 'none';
const NEW_GROUP = 'new';
const BUTTON =
  'cursor-pointer rounded-md border border-line px-2 py-1 text-xs text-ink hover:bg-hover disabled:cursor-default disabled:opacity-50';

interface Props {
  mode: PageMode;
  store: WorkspaceStore;
  state: WorkspaceState;
  node?: GraphNode;
  edge?: GraphEdge;
  group?: GraphSubgraph;
  onRemoved: () => void;
  /** Selects a group. */
  onGroup: (id: string) => void;
  onNewGroup: (id: string) => void;
}

export function Inspector({ mode, store, state, node, edge, group, onRemoved, onGroup, onNewGroup }: Props) {
  const [refusal, setRefusal] = useState<string>();
  const hasErrors = state.errors.length > 0;
  const done = (problem: string | undefined) => {
    setRefusal(problem);
    if (!problem) onRemoved();
  };
  return (
    <aside
      aria-label="Inspector"
      className="grid max-h-[60%] auto-rows-max grid-cols-2 items-start gap-3 overflow-y-auto border-t border-line bg-raised p-4"
    >
      <div className="col-span-2 flex items-center gap-3">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
          {group ? group.title : node ? node.id : edge && `${edge.source} → ${edge.target}`}
        </h2>
        {group && (
          <button type="button" className={BUTTON} disabled={hasErrors} onClick={() => done(store.ungroup(group.id))}>
            Ungroup
          </button>
        )}
        <button
          type="button"
          className={BUTTON}
          disabled={hasErrors}
          onClick={() => {
            const nodes = group ? nodesInGroup(state.graph!, group.id) : node && [node.id];
            done(store.removeItems(new Set(nodes), new Set(group ? [] : edge && [edge.id])));
          }}
        >
          Delete {group ? 'with cards' : node ? 'card' : 'arrow'}
        </button>
      </div>
      {hasErrors && <p className="col-span-2 text-xs text-warning-ink">Fix the syntax error to edit labels and styles.</p>}
      <div role="alert" className="col-span-2 text-xs text-danger-ink empty:hidden">
        {refusal}
      </div>
      {group && (
        <TextField
          label="Title"
          value={group.title}
          disabled={hasErrors}
          onCommit={(title) => {
            const result = store.renameGroup(group.id, title);
            setRefusal('problem' in result ? result.problem : undefined);
            if ('id' in result && result.id !== group.id) onGroup(result.id);
          }}
        />
      )}
      {!group && node && <NodeFields {...{ mode, store, state, node, hasErrors, setRefusal, onNewGroup }} />}
      {!group && edge && <EdgeFields {...{ store, state, edge, hasErrors, setRefusal }} />}
    </aside>
  );
}

interface FieldProps {
  store: WorkspaceStore;
  state: WorkspaceState;
  hasErrors: boolean;
  setRefusal: (message: string | undefined) => void;
}

function NodeFields({
  mode,
  store,
  state,
  node,
  hasErrors,
  setRefusal,
  onNewGroup,
}: FieldProps & { mode: PageMode; node: GraphNode; onNewGroup: (id: string) => void }) {
  const saved = state.layout.nodes.get(node.id);
  const { styles } = state.layout;
  const { shared } = state;
  const style = registeredStyle(node, styles) ?? '';
  const card = readCard(node, state.layout);
  const custom = [...(styles?.keys() ?? [])].filter((name) => !Object.hasOwn(STYLE_NAMES, name));
  const locked = isStyleLocked(state.graph!, node.id, styles);
  const readOnly = hasErrors || !node.origin;
  const setText = (change: Partial<CardText>) => setRefusal(store.setCardText(node.id, change));
  const parts = partNames(card);
  /** The source right after a new style turned text into a pill or slots, which may not be what was wanted. */
  const [turnedIn, setTurnedIn] = useState<string>();
  const setStyle = (next: string) => {
    const problem = store.setNodeStyle(node.id, next || undefined);
    setRefusal(problem);
    const now = store.getState();
    const changed = now.graph?.nodes.find((n) => n.id === node.id);
    const hasTurned = !problem && parts.length === 0 && changed && partNames(readCard(changed, now.layout)).length > 0;
    setTurnedIn(hasTurned ? now.source : undefined);
  };
  return (
    <>
      <SelectField
        label="Style"
        value={style}
        options={[
          ['', 'From Mermaid'] as const,
          ...STYLES.map((s) => [s, STYLE_NAMES[s]] as const),
          ...custom.map((name) => [name, name] as const),
        ]}
        disabled={hasErrors || locked}
        onChange={setStyle}
      />
      <SelectField
        label="Group"
        value={node.subgraphId === undefined ? NO_GROUP : `in:${node.subgraphId}`}
        options={[
          [NO_GROUP, 'None'] as const,
          ...state.graph!.subgraphs.map((s) => [`in:${s.id}`, s.title || s.id] as const),
          [NEW_GROUP, 'New group'] as const,
        ]}
        disabled={hasErrors}
        onChange={(next) => {
          const ids = new Set([node.id]);
          if (next === NEW_GROUP) {
            const result = store.groupCards(ids);
            setRefusal('problem' in result ? result.problem : undefined);
            if ('id' in result) onNewGroup(result.id);
          } else setRefusal(store.moveToGroup(ids, next === NO_GROUP ? undefined : next.slice('in:'.length)));
        }}
      />
      {turnedIn === state.source && parts.length > 0 && (
        <div role="status" className="col-span-2 flex items-center gap-3 text-xs text-muted">
          <p className="min-w-0 flex-1 wrap-break-word">
            {parts.map((name) => `[${name}]`).join(' ')}{' '}
            {card.brackets === 'pill' ? 'is now a pill' : parts.length === 1 ? 'is now a slot' : 'are now slots'}.
          </p>
          <button type="button" className={BUTTON} disabled={readOnly} onClick={() => setText(partsAsText(card))}>
            Keep as text
          </button>
        </div>
      )}
      {(!style || canHaveShape(baseOf(style, styles))) && (
        <SelectField
          label="Shape"
          value={node.shape}
          options={SHAPE_NAMES}
          disabled={readOnly}
          onChange={(shape) => setRefusal(store.setNodeShape(node.id, shape))}
        />
      )}
      {locked && (
        <p className="col-span-2 text-xs text-muted">This is set by a separate statement. Edit it in the Mermaid source.</p>
      )}
      <TextField label="Title" value={card.title} disabled={readOnly} onCommit={(title) => setText({ title })} />
      <TextField
        label="Subtitle"
        multiline
        value={card.subtitle}
        disabled={readOnly}
        onCommit={(subtitle) => setText({ subtitle })}
      />
      {card.brackets === 'pill' && (
        <TextField label="Pill text" value={card.pill} disabled={readOnly} onCommit={(pill) => setText({ pill })} />
      )}
      <IconPicker value={card.icon} onChange={(icon) => store.patchNode(node.id, { props: { icon } }, 'icon')} />
      {card.brackets === 'slots' && (
        <SlotFields slots={card.slots} readOnly={readOnly} onChange={(slots) => setText({ slots })} />
      )}
      <div className="col-span-2 flex gap-3">
        <NumberField
          label="Width"
          placeholder="Auto"
          min={40}
          value={saved?.size?.width}
          onCommit={(width) => store.patchNode(node.id, { size: { width } }, 'size')}
        />
        <NumberField
          label="Minimum height"
          placeholder="Auto"
          min={24}
          value={saved?.size?.height}
          onCommit={(height) => store.patchNode(node.id, { size: { height } }, 'size')}
        />
      </div>
      {style ? (
        <StyleEditor
          mode={mode}
          key={style}
          store={store}
          layout={state.layout}
          shared={shared}
          name={style}
          nodeId={node.id}
          canCreate={!hasErrors && !locked}
        />
      ) : (
        <p className="col-span-2 border-t border-line pt-3 text-xs text-muted">
          The colors come from the Mermaid code. Choose a style above to change them here.
        </p>
      )}
      <p className="col-span-2 text-xs text-muted">
        On the canvas, press Enter or double-click to type, and Tab to add a connected card.
      </p>
    </>
  );
}

function SlotFields({ slots, readOnly, onChange }: { slots: Slot[]; readOnly: boolean; onChange: (slots: Slot[]) => void }) {
  const patch = (index: number, change: Partial<Slot>) => onChange(slots.map((s, i) => (i === index ? { ...s, ...change } : s)));
  return (
    <fieldset className="col-span-2 flex flex-col gap-2">
      <legend className="mb-1 text-xs text-muted">Slots</legend>
      {slots.map((slot, i) => (
        <div key={i} role="group" aria-label={`Slot ${i + 1}`} className="flex items-end gap-2">
          <TextField label="Label" value={slot.label} disabled={readOnly} onCommit={(label) => patch(i, { label })} />
          <SelectField label="Look" value={slot.state} options={named(SLOT_STATES)} onChange={(state) => patch(i, { state })} />
          <NumberField
            label="Relative width"
            min={0.1}
            max={20}
            step={0.1}
            value={slot.weight}
            onCommit={(weight) => patch(i, { weight: weight ?? 1 })}
          />
          <button
            type="button"
            className={`${BUTTON} py-1.5`}
            disabled={readOnly}
            aria-label={`Remove slot ${i + 1}`}
            onClick={() => onChange(slots.filter((_, j) => j !== i))}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className={`${BUTTON} self-start`}
        disabled={readOnly}
        onClick={() => onChange([...slots, { label: 'Text', state: 'solid', weight: 1 }])}
      >
        Add slot
      </button>
    </fieldset>
  );
}

function EdgeFields({ store, state, edge, hasErrors, setRefusal }: FieldProps & { edge: GraphEdge }) {
  const saved = state.layout.edges.get(edge.id);
  const sides = [['auto', 'Automatic'], ...named(HANDLES)] as const;
  const side = (value: HandleSide | 'auto') => (value === 'auto' ? undefined : value);
  const line = edge.stroke === 'invisible' ? 'normal' : edge.stroke;
  const heads = edge.arrowStart ? 'both' : edge.arrowEnd ? 'end' : 'none';
  const offset = saved?.labelOffset ?? { x: 0, y: 0 };
  const route = useMemo(() => {
    const { graph, layout, sizes } = state;
    return graph && routeArrows(routeInput({ graph, layout, sizes })).get(edge.id);
  }, [state, edge.id]);
  const ignored = route ? ignoredSettings(route, saved) : [];
  return (
    <>
      <TextField
        label="Label"
        multiline
        value={edge.label}
        disabled={hasErrors || !edge.origin}
        onCommit={(label) => setRefusal(store.setEdgeLabel(edge.id, label))}
      />
      <div className="col-span-2 flex gap-3">
        <SelectField
          label="Line"
          value={line}
          options={LINES}
          disabled={hasErrors || !edge.origin}
          onChange={(next) => setRefusal(store.setEdgeLine(edge.id, next, heads))}
        />
        <SelectField
          label="Arrowheads"
          value={heads}
          options={HEADS}
          disabled={hasErrors || !edge.origin}
          onChange={(next) => setRefusal(store.setEdgeLine(edge.id, line, next))}
        />
      </div>
      <div className="col-span-2 flex gap-3">
        <SelectField
          label="Starts at"
          value={saved?.sourceHandle ?? 'auto'}
          options={sides}
          onChange={(v) => store.patchEdge(edge.id, { sourceHandle: side(v) }, 'handles')}
        />
        <NumberField
          label="Shift along side"
          placeholder="0"
          value={saved?.sourceOffset}
          onCommit={(sourceOffset) => store.patchEdge(edge.id, { sourceOffset }, 'sourceOffset')}
        />
      </div>
      <div className="col-span-2 flex gap-3">
        <SelectField
          label="Ends at"
          value={saved?.targetHandle ?? 'auto'}
          options={sides}
          onChange={(v) => store.patchEdge(edge.id, { targetHandle: side(v) }, 'handles')}
        />
        <NumberField
          label="Shift along side"
          placeholder="0"
          value={saved?.targetOffset}
          onCommit={(targetOffset) => store.patchEdge(edge.id, { targetOffset }, 'targetOffset')}
        />
      </div>
      <NumberField
        label={route?.line.axis === 'y' ? 'Move middle down' : 'Move middle right'}
        placeholder="Automatic"
        value={saved?.lane}
        onCommit={(lane) => store.patchEdge(edge.id, { lane }, 'lane')}
      />
      {ignored.length > 0 && (
        <p role="status" className="col-span-2 text-xs text-warning-ink">
          {ignored.map((text) => `${text[0].toUpperCase()}${text.slice(1)}.`).join(' ')}
        </p>
      )}
      {edge.label && (
        <div className="col-span-2 flex gap-3">
          <NumberField
            label="Move label right"
            value={offset.x}
            onCommit={(x) => store.patchEdge(edge.id, { labelOffset: { ...offset, x: x ?? 0 } }, 'labelOffset')}
          />
          <NumberField
            label="Move label down"
            value={offset.y}
            onCommit={(y) => store.patchEdge(edge.id, { labelOffset: { ...offset, y: y ?? 0 } }, 'labelOffset')}
          />
        </div>
      )}
    </>
  );
}
