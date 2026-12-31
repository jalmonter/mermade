import { migrate, VERSION } from './migrations';
import { PAGE, THEME_NAMES, type ThemeName } from './themes';
import {
  baseOf,
  BORDER_STYLES,
  isColor,
  isStyle,
  lookFields,
  MAX_BORDER,
  MAX_RADIUS,
  styleNameProblem,
  STYLES,
  type CardStyle,
  PAGE_MODES,
  type DiagramColors,
  type PageColors,
} from './styles';

/** The saved formats and their validation. */

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
export type Rect = Point & Size;
export interface Viewport extends Point {
  zoom: number;
}

export const HANDLES = ['top', 'right', 'bottom', 'left'] as const;
export type HandleSide = (typeof HANDLES)[number];

export interface NodeLayout {
  /** Absolute canvas coordinates. Missing until the node has been placed. */
  position?: Point;
  /** Missing dimensions follow the content. Height is a minimum. */
  size?: Partial<Size>;
  props?: Record<string, unknown>;
}
export interface EdgeLayout {
  type?: string;
  sourceHandle?: HandleSide;
  targetHandle?: HandleSide;
  /** Pixels along the side from its center, rightward or downward. */
  sourceOffset?: number;
  targetOffset?: number;
  /** Pixels that the arrow's middle stretch moves, rightward or downward. Missing means it is chosen automatically. */
  lane?: number;
  labelOffset?: Point;
}
/** Maps rather than objects, so node IDs such as `constructor` are safe. */
export interface Layout {
  diagramId: string;
  viewport?: Viewport;
  /** Snap distance in pixels. Missing means the default, and 1 turns snapping off. */
  grid?: number;
  /** Changes to the default canvas colors. */
  /** The ready-made theme that `colors` and `styles` change. */
  theme?: ThemeName;
  colors?: PageColors;
  /** Changes to built-in card styles, and custom ones, by name. */
  styles?: Map<string, CardStyle>;
  nodes: Map<string, NodeLayout>;
  edges: Map<string, EdgeLayout>;
}
export interface Workspace {
  mermaid: string;
  layout: Layout;
}

export function newLayout(): Layout {
  return { diagramId: crypto.randomUUID(), nodes: new Map(), edges: new Map() };
}

export function serializeWorkspace({ mermaid, layout }: Workspace): string {
  return JSON.stringify({
    version: VERSION,
    mermaid,
    layout: layoutToJson(layout),
  });
}

export function serializeLayout(layout: Layout): string {
  return JSON.stringify(layoutToJson(layout), null, 2);
}

function layoutToJson(layout: Layout) {
  return {
    version: VERSION,
    ...layout,
    styles: layout.styles && Object.fromEntries(layout.styles),
    nodes: Object.fromEntries(layout.nodes),
    edges: Object.fromEntries(layout.edges),
  };
}

/** Throws an Error with a readable message if the data is not a valid workspace. */
export function deserializeWorkspace(json: string): Workspace {
  const root = migrate('workspace', record(JSON.parse(json), 'workspace'));
  if (typeof root.mermaid !== 'string') throw new Error('workspace.mermaid must be text');
  return { mermaid: root.mermaid, layout: deserializeLayout(root.layout) };
}

/** Throws an Error with a readable message if the data is not a valid layout. */
export function deserializeLayout(value: unknown): Layout {
  const raw = migrate('layout', record(value, 'layout'));
  if (typeof raw.diagramId !== 'string' || raw.diagramId === '') {
    throw new Error('layout.diagramId must be text');
  }
  const layout: Layout = { diagramId: raw.diagramId, nodes: new Map(), edges: new Map() };
  if (raw.viewport !== undefined) {
    const zoom = number(record(raw.viewport, 'viewport').zoom, 'viewport.zoom');
    if (zoom <= 0) throw new Error('viewport.zoom must be positive');
    layout.viewport = { ...point(raw.viewport, 'viewport'), zoom };
  }
  if (raw.grid !== undefined) {
    layout.grid = number(raw.grid, 'layout.grid');
    if (layout.grid < 1 || layout.grid > 200) throw new Error('layout.grid must be between 1 and 200');
  }
  if (raw.theme !== undefined) {
    layout.theme = THEME_NAMES.find((name) => name === raw.theme);
    if (!layout.theme) throw new Error(`layout.theme must be one of ${THEME_NAMES.join(', ')}`);
  }
  if (raw.colors !== undefined) layout.colors = readColors(raw.colors);
  if (raw.styles !== undefined) {
    layout.styles = new Map(
      Object.entries(record(raw.styles, 'layout.styles')).map(([name, style]) => [name, readStyle(name, style)]),
    );
  }
  for (const [id, entry] of Object.entries(record(raw.nodes, 'layout.nodes'))) {
    const node = record(entry, `node ${id}`);
    const out: NodeLayout = {};
    if (node.position !== undefined) out.position = point(node.position, `node ${id} position`);
    if (node.size !== undefined) out.size = readSize(node.size, `node ${id} size`);
    if (node.props !== undefined) out.props = record(node.props, `node ${id} props`);
    layout.nodes.set(id, out);
  }
  for (const [id, entry] of Object.entries(record(raw.edges, 'layout.edges'))) {
    const edge = record(entry, `edge ${id}`);
    const out: EdgeLayout = {};
    if (edge.type !== undefined) {
      if (typeof edge.type !== 'string') throw new Error(`edge ${id} type must be text`);
      out.type = edge.type;
    }
    if (edge.sourceHandle !== undefined) out.sourceHandle = handle(edge.sourceHandle, id);
    if (edge.targetHandle !== undefined) out.targetHandle = handle(edge.targetHandle, id);
    if (edge.sourceOffset !== undefined) out.sourceOffset = number(edge.sourceOffset, `edge ${id} sourceOffset`);
    if (edge.targetOffset !== undefined) out.targetOffset = number(edge.targetOffset, `edge ${id} targetOffset`);
    if (edge.lane !== undefined) out.lane = number(edge.lane, `edge ${id} lane`);
    if (edge.labelOffset !== undefined) out.labelOffset = point(edge.labelOffset, `edge ${id} labelOffset`);
    layout.edges.set(id, out);
  }
  return layout;
}

function readColors(value: unknown): PageColors {
  const raw = record(value, 'colors');
  const loose = COLOR_KEYS.find((key) => raw[key] !== undefined);
  if (loose) throw new Error(`colors.${loose} must be inside "light" or "dark"`);
  const out: PageColors = {};
  for (const mode of PAGE_MODES) {
    if (raw[mode] === undefined) continue;
    const set = readColorSet(record(raw[mode], `colors.${mode}`), `colors.${mode}`);
    if (Object.keys(set).length > 0) out[mode] = set;
  }
  return out;
}

const COLOR_KEYS = ['canvas', 'arrow', 'label'] as const;
function readColorSet(raw: Record<string, unknown>, what: string): Partial<DiagramColors> {
  const out: Partial<DiagramColors> = {};
  for (const key of COLOR_KEYS) {
    if (key === 'canvas' && raw[key] === PAGE) out[key] = PAGE;
    else if (raw[key] !== undefined) out[key] = color(raw[key], `${what}.${key}`);
  }
  return out;
}

function readStyle(name: string, value: unknown): CardStyle {
  const what = `style ${name}`;
  const raw = record(value, what);
  const out: CardStyle = {};
  if (isStyle(name)) {
    if (raw.base !== undefined) throw new Error(`${what} is built in, so it can't have a base`);
  } else {
    const problem = styleNameProblem(name);
    if (problem) throw new Error(`${what}: ${problem}`);
    out.base = STYLES.find((s) => s === raw.base);
    if (!out.base) throw new Error(`${what} needs a base, one of ${STYLES.join(', ')}`);
  }
  for (const key of lookFields(out.base ?? baseOf(name))) {
    const field = raw[key];
    if (field === undefined) continue;
    if (key === 'borderStyle') {
      out[key] = BORDER_STYLES.find((s) => s === field);
      if (!out[key]) throw new Error(`${what} borderStyle must be one of ${BORDER_STYLES.join(', ')}`);
    } else if (key === 'borderWidth' || key === 'radius') {
      const max = key === 'radius' ? MAX_RADIUS : MAX_BORDER;
      out[key] = number(field, `${what} ${key}`);
      if (out[key] < 0 || out[key] > max) throw new Error(`${what} ${key} must be between 0 and ${max}`);
    } else out[key] = color(field, `${what} ${key}`);
  }
  return out;
}

function color(value: unknown, what: string): string {
  if (!isColor(value)) throw new Error(`${what} must be a hex color such as #ed7a2f`);
  return value;
}

function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${what} must be an object`);
  }
  return value as Record<string, unknown>;
}
function number(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${what} must be a number`);
  return value;
}
function point(value: unknown, what: string): Point {
  const raw = record(value, what);
  return { x: number(raw.x, `${what}.x`), y: number(raw.y, `${what}.y`) };
}
function readSize(value: unknown, what: string): Partial<Size> {
  const raw = record(value, what);
  const out: Partial<Size> = {};
  for (const key of ['width', 'height'] as const) {
    if (raw[key] === undefined) continue;
    out[key] = number(raw[key], `${what}.${key}`);
    if (out[key] <= 0) throw new Error(`${what}.${key} must be positive`);
  }
  return out;
}
function handle(value: unknown, id: string): HandleSide {
  const side = HANDLES.find((h) => h === value);
  if (!side) throw new Error(`edge ${id} handles must be one of ${HANDLES.join(', ')}`);
  return side;
}
