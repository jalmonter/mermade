import { VERSION } from './migrations';
import type { Graph } from './parse';
import {
  changedColors,
  inheritedLook,
  isStyle,
  lookFields,
  resolveColors,
  resolveLook,
  STYLES,
  PAGE_MODES,
  type CardStyle,
  type Styling,
} from './styles';
import { deserializeLayout, type Layout } from './workspace';

/** The layout as editable text. Leaves out the version, ID and viewport, which aren't for editing. */
export function layoutToCode({ grid, nodes, edges }: Layout): string {
  return format({ grid, nodes: Object.fromEntries(nodes), edges: Object.fromEntries(edges) });
}

export class LayoutCodeError extends Error {
  /** Position in the text, when it is known. */
  offset?: number;
  constructor(message: string, offset?: number) {
    super(message);
    this.offset = offset;
  }
}

const TOP_KEYS = ['grid', 'nodes', 'edges'];
const NODE_KEYS = ['position', 'size', 'props'];
const EDGE_KEYS = ['type', 'sourceHandle', 'targetHandle', 'sourceOffset', 'targetOffset', 'lane', 'labelOffset'];

/** Reads edited text back, or throws a LayoutCodeError. Strict about names, so typos are reported. */
export function codeToLayout(code: string, current: Layout, graph?: Graph): Layout {
  const raw = parseJson(code);
  const layout = validate(raw, current);

  const top = raw as Record<string, Record<string, object>>;
  checkKeys(code, 'The layout', top, TOP_KEYS);
  const nodeIds = graph && new Set(graph.nodes.map((n) => n.id));
  const edgeIds = graph && new Set(graph.edges.map((e) => e.id));
  for (const [id, entry] of Object.entries(top.nodes)) {
    if (nodeIds && !nodeIds.has(id)) throw unknown(code, id, `The Mermaid source has no node "${id}".`);
    checkKeys(code, `Node "${id}"`, entry, NODE_KEYS, id);
  }
  for (const [id, entry] of Object.entries(top.edges)) {
    if (edgeIds && !edgeIds.has(id)) throw unknown(code, id, `The Mermaid source has no edge "${id}".`);
    checkKeys(code, `Edge "${id}"`, entry, EDGE_KEYS, id);
  }
  return { ...layout, viewport: current.viewport, theme: current.theme, colors: current.colors, styles: current.styles };
}

/** Colors and card styles as editable text. Built-in styles are listed in full, so they can be seen and changed. */
export function stylesToCode(styling: Styling): string {
  const { styles } = styling;
  const custom = [...(styles ?? [])].filter(([name]) => !isStyle(name));
  return format({
    colors: Object.fromEntries(PAGE_MODES.map((mode) => [mode, resolveColors(mode, styling)])),
    styles: Object.fromEntries([...STYLES.map((name) => [name, visibleLook(name, styling)]), ...custom]),
  });
}

/** Reads edited styles back, keeping only what differs from the theme, which is chosen elsewhere. */
export function codeToStyles(code: string, current: Layout): Layout {
  const raw = parseJson(code);
  if (!isObject(raw)) throw new LayoutCodeError('The styles must be an object with "colors" and "styles".');
  checkKeys(code, 'This', raw, ['colors', 'styles']);
  const { theme } = current;
  const { colors, styles } = validate({ nodes: {}, edges: {}, ...raw }, current);
  if (raw.colors) {
    checkKeys(code, '"colors"', raw.colors, PAGE_MODES, 'colors');
    for (const [mode, set] of Object.entries(raw.colors)) {
      checkKeys(code, `The ${mode} colors`, set as object, ['canvas', 'arrow', 'label'], mode);
    }
  }
  for (const [name, entry] of Object.entries((raw.styles ?? {}) as Record<string, object>)) {
    const base = isStyle(name) ? name : styles!.get(name)!.base!;
    checkKeys(code, `Style "${name}"`, entry, isStyle(name) ? lookFields(base) : ['base', ...lookFields(base)], name);
  }

  const changed = new Map<string, CardStyle>();
  for (const [name, style] of styles ?? []) {
    if (!isStyle(name)) changed.set(name, style);
    else {
      const defaults = inheritedLook(name, { theme });
      const kept = Object.entries(style).filter(([key, value]) => value !== defaults[key as keyof typeof defaults]);
      if (kept.length > 0) changed.set(name, Object.fromEntries(kept));
    }
  }
  return { ...current, colors: changedColors({ theme, colors }), styles: changed };
}

function visibleLook(name: string, styling: Styling): CardStyle {
  const look = resolveLook(name, styling);
  return Object.fromEntries(isStyle(name) ? lookFields(name).map((key) => [key, look[key]]) : []);
}

function parseJson(code: string): unknown {
  try {
    return JSON.parse(code);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const position = /at position (\d+)/.exec(message)?.[1];
    const atEnd = /end of JSON input/.test(message) ? code.length : undefined;
    throw new LayoutCodeError(`This isn't valid JSON. ${message}`, position ? Number(position) : atEnd);
  }
}

function validate(raw: unknown, current: Layout): Layout {
  try {
    return deserializeLayout(isObject(raw) ? { ...raw, version: VERSION, diagramId: current.diagramId } : raw);
  } catch (error) {
    throw new LayoutCodeError(error instanceof Error ? error.message : String(error));
  }
}

function checkKeys(code: string, owner: string, value: object, allowed: readonly string[], after = ''): void {
  const wrong = Object.keys(value).find((key) => !allowed.includes(key));
  if (wrong === undefined) return;
  const from = after ? Math.max(code.indexOf(`${JSON.stringify(after)}:`), 0) : 0;
  throw unknown(code, wrong, `${owner} can't have "${wrong}". Use ${allowed.join(', ')}.`, from);
}

function unknown(code: string, key: string, message: string, from = 0): LayoutCodeError {
  const at = code.indexOf(JSON.stringify(key), from);
  return new LayoutCodeError(message, at < 0 ? undefined : at);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** JSON with short values kept on one line, such as `{ "x": 16, "y": 24 }`. */
export function format(value: unknown, indent = ''): string {
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const isArray = Array.isArray(value);
  const [open, close] = isArray ? '[]' : '{}';
  const inner = `${indent}  `;
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return open + close;
  const parts = entries.map(([key, v]) => (isArray ? '' : `${JSON.stringify(key)}: `) + format(v, inner));
  const isLeaf = entries.every(([, v]) => typeof v !== 'object' || v === null);
  const line = isArray ? `[${parts.join(', ')}]` : `{ ${parts.join(', ')} }`;
  if (isLeaf && indent.length + line.length <= 80) return line;
  return `${open}\n${parts.map((part) => inner + part).join(',\n')}\n${indent}${close}`;
}
