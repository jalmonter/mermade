import { parseFlowchart, type GraphNode } from './parse';
import { nodeAppearance, readIcon, readSlotLooks, type IconName, type Slot, type Styling } from './styles';
import type { Layout, NodeLayout, Workspace } from './workspace';
import { editNodeLabel } from './writeback';

/**
 * The text on a card. A pill or slots are the last line of the Mermaid label, in square brackets,
 * so they can be read without Mermade too: `Title<br/>Subtitle<br/>[One] [Two]`.
 */
export type CardText = {
  title: string;
  subtitle: string;
  /** Empty if there is none. */
  pill: string;
  slots: Slot[];
};
export type CardContent = CardText & {
  /** What the brackets mean on this card. Without it they are ordinary text. */
  brackets?: Brackets;
  icon: IconName;
};
type Brackets = 'pill' | 'slots';

const PARTS_LINE = /^(?:\[[^[\]]*\]\s*)+$/;

export function readCard(node: GraphNode, layout: Styling & Pick<Layout, 'nodes'>): CardContent {
  const { base } = nodeAppearance(node, layout);
  const props = layout.nodes.get(node.id)?.props;
  const brackets = base === 'pillCard' ? 'pill' : base === 'slotCard' ? 'slots' : undefined;
  const { subtitle, parts } = splitParts(node.subtitle, brackets);
  const names = parts ?? oldParts(props, brackets) ?? [];
  const looks = readSlotLooks(props);
  const pill = brackets === 'pill' ? (names[0] ?? '') : '';
  return {
    title: node.title,
    subtitle,
    brackets,
    pill,
    slots: brackets === 'slots' ? names.map((label, i) => ({ ...(looks[i] ?? { state: 'solid', weight: 1 }), label })) : [],
    icon: readIcon(props, base === 'accentCard' || pill ? 'database' : 'none'),
  };
}

/** The text in the card's pill or slots. */
export const partNames = ({ pill, slots }: CardText): string[] => (pill ? [pill] : slots.map((slot) => slot.label));

/** The same card with its pill or slots as ordinary text. In round brackets, because square ones would turn it back. */
export function partsAsText(card: CardText): CardText {
  const text = partNames(card)
    .map((name) => `(${name})`)
    .join(' ');
  return { title: card.title, subtitle: [card.subtitle, text].filter(Boolean).join('\n'), pill: '', slots: [] };
}

/** Everything after the title, as written in the label. */
export function labelSubtitle({ subtitle, pill, slots }: CardText, brackets?: Brackets): string {
  const parts = brackets === 'slots' ? slots.map((s) => s.label) : brackets === 'pill' && pill.trim() ? [pill] : [];
  return [subtitle, parts.map(inBrackets).join(' ')].filter((line) => line !== '').join('\n');
}

/** A node's props without any text, which belongs in the label. */
export function propsWithoutText(props: NodeLayout['props'], brackets: Brackets, slots: Slot[]): NodeLayout['props'] {
  const { badge, slots: old, ...rest } = props ?? {};
  // Text of the other kind stays, in case the card gets its earlier style back.
  if (brackets === 'pill') return old === undefined ? rest : { ...rest, slots: old };
  const looks = slots.map(({ state, weight }) => ({ state, weight }));
  return { ...rest, ...(badge !== undefined && { badge }), ...(looks.length > 0 && { slots: looks }) };
}

/** Before version 3, this text was in the layout. Moves it into the labels, except where a label can't be changed. */
export function moveTextToLabels(workspace: Workspace): Workspace {
  let { mermaid, layout } = workspace;
  const hasText = ({ props }: NodeLayout) => oldParts(props, 'pill') ?? oldParts(props, 'slots');
  for (const id of [...layout.nodes].filter(([, entry]) => hasText(entry)).map(([id]) => id)) {
    const outcome = parseFlowchart(mermaid);
    if (!outcome.ok) break;
    const node = outcome.graph.nodes.find((n) => n.id === id);
    const card = node && readCard(node, layout);
    const entry = layout.nodes.get(id)!;
    const names = oldParts(entry.props, card?.brackets);
    if (!node || !card?.brackets || !names) continue;
    const slots = card.brackets === 'slots' ? names.map((label, i) => ({ ...readSlotLooks(entry.props)[i], label })) : [];
    const text = labelSubtitle({ ...card, pill: names[0], slots }, card.brackets);
    // The label may already end with the same text, or with other text in brackets that has to stay.
    const { parts } = splitParts(node.subtitle, card.brackets);
    const subtitle = !parts || text === node.subtitle ? text : `${node.subtitle}\n${names.map(inBrackets).join(' ')}`;
    const result = editNodeLabel(mermaid, outcome.graph, id, node.title, subtitle);
    if (!result.ok) continue;
    mermaid = result.text;
    const props = propsWithoutText(entry.props, card.brackets, slots);
    layout = { ...layout, nodes: new Map(layout.nodes).set(id, { ...entry, props }) };
  }
  return { mermaid, layout };
}

function splitParts(subtitle: string, brackets?: Brackets): { subtitle: string; parts?: string[] } {
  const lines = subtitle.split('\n');
  const last = lines.at(-1)!;
  if (!brackets || !PARTS_LINE.test(last)) return { subtitle };
  const parts = [...last.matchAll(/\[([^[\]]*)\]/g)].map(([, text]) => text.trim());
  if (brackets === 'pill' && parts.length > 1) return { subtitle };
  return { subtitle: lines.slice(0, -1).join('\n'), parts };
}

/** Text saved in the layout before version 3. */
function oldParts(props: NodeLayout['props'], brackets?: Brackets): string[] | undefined {
  if (brackets === 'pill') return typeof props?.badge === 'string' && props.badge.trim() ? [props.badge] : undefined;
  if (brackets !== 'slots' || !Array.isArray(props?.slots)) return undefined;
  const labels = props.slots.map((slot: { label?: unknown } | null) => slot?.label);
  return labels.some((label) => typeof label === 'string')
    ? labels.map((label) => (typeof label === 'string' ? label : ''))
    : undefined;
}

/** Brackets inside the text would end it early. */
const inBrackets = (text: string) => `[${text.replace(/\[/g, '(').replace(/\]/g, ')').replace(/\s+/g, ' ').trim()}]`;
