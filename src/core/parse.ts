import { flowchart } from '@mermaid-js/diagram-flowchart';
import { readLook, toShape, type MermaidLook, type Shape } from './shapes';

/**
 * The only module allowed to touch Mermaid's parser. Calling the plugin's `parse()` directly may
 * not be a stable API, so the package is pinned and parse.test.ts guards the behaviour we rely on.
 */

export const DIRECTIONS = ['LR', 'RL', 'TB', 'BT'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const isDirection = (text: string): text is Direction => (DIRECTIONS as readonly string[]).includes(text);

export interface SourceRange {
  start: number;
  end: number;
}

/** Where a node's editable parts sit in the source. Offsets count from the start of the text. */
export interface NodeSource {
  /** The label that takes effect, including any quotes. */
  label?: SourceRange;
  /** Where to insert a label if there is none. */
  labelAt: number;
  /** Every `:::name` on the node, without the colons. */
  inlineClasses: { name: string; range: SourceRange }[];
  /** The end of the node's defining occurrence, where a `:::name` can be inserted. */
  classAt: number;
}

export interface EdgeSource {
  /** The arrow, including any label and edge ID. Edges from `a & b --> c` share one. */
  link: SourceRange;
  label?: SourceRange;
}

export interface GraphNode {
  id: string;
  title: string;
  subtitle: string;
  classNames: string[];
  shape: Shape;
  /** From `classDef` and `style`. */
  look?: MermaidLook;
  subgraphId?: string;
  /** Missing when the node can't be edited from the canvas, as for an empty subgraph. */
  origin?: NodeSource;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  stroke: 'normal' | 'thick' | 'dotted' | 'invisible';
  arrowStart: boolean;
  arrowEnd: boolean;
  /** From `linkStyle` and `classDef`. */
  look?: MermaidLook;
  /** Where the edge's editable parts sit in the source. */
  origin?: EdgeSource;
}

export interface GraphSubgraph {
  id: string;
  title: string;
  parentId?: string;
  look?: MermaidLook;
  /** Direct members only. Nested subgraphs point here through their `parentId`. */
  nodeIds: string[];
}

export interface Graph {
  direction: Direction;
  nodes: GraphNode[];
  edges: GraphEdge[];
  subgraphs: GraphSubgraph[];
  /** Syntax that stays in the source but isn't drawn, in words for the user. */
  ignored: string[];
}

export interface SourceError {
  message: string;
  from: number;
  to: number;
  line: number;
  column: number;
}

export type ParseOutcome = { ok: true; graph: Graph } | { ok: false; errors: SourceError[] };

const OTHER_DIAGRAMS =
  /^(?:sequence|class|state|er|requirement|use[cC]ase)Diagram\b\S*|^(?:gantt|pie|gitGraph|mindmap|timeline|journey|kanban|quadrantChart|zenuml|C4\w+|(?:xychart|sankey|block|packet|architecture|radar|treemap|venn)(?:-beta)?)$/;

type FlowResult = ReturnType<typeof flowchart.parse>;
type ParseContext = Parameters<typeof flowchart.parse>[1];

export function parseFlowchart(text: string): ParseOutcome {
  let result: FlowResult;
  try {
    // The plugin computes `preprocessed` itself when it is absent, though its type requires it.
    result = flowchart.parse(text, { config: {} } as ParseContext);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, errors: [sourceError(text, message, 0, 0)] };
  }
  // On a syntax error the parser returns a partial model instead of throwing. Never use it.
  const errors = result.diagnostics.filter((d) => d.severity === 'error');
  const [first] = errors;
  if (first) {
    const keyword = OTHER_DIAGRAMS.exec(text.slice(first.range.start, first.range.end))?.[0];
    if (keyword) {
      const message = `Mermade only supports flowcharts, and this is a \`${keyword}\` diagram.`;
      return { ok: false, errors: [sourceError(text, message, first.range.start, first.range.end)] };
    }
  }
  if (errors.length > 0) {
    return {
      ok: false,
      errors: errors.map((d) => sourceError(text, d.message, d.range.start, d.range.end)),
    };
  }
  return {
    ok: true,
    graph: {
      ...normalize(result.model, readSources(text, result.ast), defaultLinkStyle(text, result.ast)),
      ignored: findIgnored(result),
    },
  };
}

function sourceError(text: string, message: string, start: number, end: number): SourceError {
  const from = Math.min(Math.max(start, 0), text.length);
  const to = Math.min(Math.max(end, from), text.length);
  const before = text.slice(0, from).split('\n');
  return { message, from, to, line: before.length, column: before[before.length - 1].length + 1 };
}

interface AstPart {
  type: string;
  refs?: string[];
  dataRange?: SourceRange;
  range: SourceRange;
  name?: string;
  nameRange?: SourceRange;
  label?: { range: SourceRange };
  className?: string;
  edgeId?: string;
  linkRange?: SourceRange;
  children?: AstPart[];
}
interface Sources {
  nodes: Map<string, NodeSource>;
  edges: Map<string, EdgeSource>;
}

function readSources(text: string, ast: unknown): Sources {
  const mentions = new Map<string, AstPart[]>();
  const edges = new Map<string, EdgeSource>();
  const visit = (part: AstPart) => {
    if (part.type === 'Node' && part.name && part.nameRange) {
      const list = mentions.get(part.name);
      if (list) list.push(part);
      else mentions.set(part.name, [part]);
    } else if (part.type === 'Edge' && part.edgeId && part.linkRange) {
      edges.set(part.edgeId, { link: part.linkRange, label: part.label?.range });
    }
    part.children?.forEach(visit);
  };
  visit(ast as AstPart);

  const nodes = new Map<string, NodeSource>();
  for (const [id, parts] of mentions) {
    // When a label is given twice, Mermaid uses the last one.
    const main = parts.findLast((p) => p.label) ?? parts[0];
    nodes.set(id, {
      label: main.label?.range,
      labelAt: main.nameRange!.end,
      inlineClasses: parts.flatMap((p) => {
        if (!p.className) return [];
        const at = text.indexOf(`:::${p.className}`, p.label?.range.end ?? p.nameRange!.end);
        if (at < 0 || at >= p.range.end) return [];
        const start = at + 3;
        return [{ name: p.className, range: { start, end: start + p.className.length } }];
      }),
      classAt: main.range.end,
    });
  }
  return { nodes, edges };
}

export interface Statement {
  type: string;
  range: SourceRange;
  /** The names a `class`, `style` or `click` is about, or a subgraph's own name. */
  refs: string[];
  /** The subgraph it is written in, and every one around that. */
  parent?: string;
  within: string[];
  /** For arrows: the nodes before, between and after the links. A statement with only nodes has one group. */
  groups: { name: string; range: SourceRange; isBare: boolean }[][];
  links: SourceRange[];
}

/** Every statement in source order, for edits that add or remove whole statements. */
export function readStatements(text: string): Statement[] {
  const found: Statement[] = [];
  const visit = (part: AstPart, within: string[]) => {
    const isSubgraph = part.type === 'Subgraph';
    if (part.type !== 'Document' && part.type !== 'Header') {
      const children = part.type === 'Chain' ? (part.children ?? []) : [];
      const links = new Map(children.flatMap((c) => (c.linkRange ? [[c.linkRange.start, c.linkRange]] : [])));
      const inOrder = [...links.values()].sort((a, b) => a.start - b.start);
      const groups: Statement['groups'] = [...inOrder, undefined].map(() => []);
      for (const c of children) {
        if (c.type !== 'Node' || !c.name || !c.nameRange) continue;
        const isBare = !c.label && !c.className && !c.dataRange;
        groups[inOrder.filter((l) => l.start < c.range.start).length].push({ name: c.name, range: c.range, isBare });
      }
      const refs = isSubgraph ? [part.name ?? ''] : (part.refs ?? []);
      found.push({ type: part.type, range: part.range, refs, parent: within.at(-1), within, groups, links: inOrder });
    }
    if (part.type === 'Document' || isSubgraph) {
      for (const child of part.children ?? []) visit(child, isSubgraph ? [...within, part.name ?? ''] : within);
    }
  };
  visit(flowchart.parse(text, { config: {} } as ParseContext).ast as unknown as AstPart, []);
  return found;
}

/** The first statement, as in `flowchart LR`. */
export function headerRange(text: string): SourceRange | undefined {
  const { ast } = flowchart.parse(text, { config: {} } as ParseContext);
  return (ast as unknown as AstPart).children?.find((part) => part.type === 'Header')?.range;
}

const IGNORED_STATEMENTS: Record<string, string> = {
  Click: '`click`',
  Direction: 'directions inside subgraphs',
};

function findIgnored({ ast, model }: FlowResult): string[] {
  const found = new Set<string>();
  const visit = (part: AstPart) => {
    if (Object.hasOwn(IGNORED_STATEMENTS, part.type)) found.add(IGNORED_STATEMENTS[part.type]);
    part.children?.forEach(visit);
  };
  visit(ast as AstPart);
  for (const { type } of model.vertices) if (!toShape(type)) found.add(`\`${type}\` shapes`);
  if (model.edges.some((e) => /_(circle|cross)$/.test(e.type))) found.add('circle and cross arrowheads');
  return [...found];
}

/** The parser doesn't report `linkStyle default`, so it is read from the text. */
function defaultLinkStyle(text: string, ast: unknown): string[] {
  const found: string[] = [];
  const visit = (part: AstPart) => {
    if (part.type === 'LinkStyle') {
      const [, styles] = /^linkStyle\s+default\s+(.*)$/s.exec(text.slice(part.range.start, part.range.end)) ?? [];
      if (styles) found.push(...styles.split(','));
    }
    part.children?.forEach(visit);
  };
  visit(ast as AstPart);
  return found;
}

function normalize(model: FlowResult['model'], sources: Sources, linkStyle: string[]): Omit<Graph, 'ignored'> {
  // Mermaid draws a subgraph without members as an ordinary node, and so do we.
  const containers = model.subgraphs.filter((s) => s.nodes.length > 0);
  const containerIds = new Set(containers.map((s) => s.id));
  const parentOf = new Map<string, string>();
  for (const s of containers) {
    for (const member of s.nodes) if (member !== s.id) parentOf.set(member, s.id);
  }

  const classes = new Map(model.classes.map((c) => [c.id, c.styles]));
  const stylesOf = (names: readonly string[]) => names.flatMap((name) => classes.get(name) ?? []);
  // `classDef default` is for nodes without a class of their own.
  const nodeLook = (names: string[], own: string[]) => readLook([...stylesOf(names.length > 0 ? names : ['default']), ...own]);
  const vertexStyles = new Map(model.vertices.map((v) => [v.id, v.styles]));

  const nodes = new Map<string, GraphNode>();
  const subgraphIds = new Set(model.subgraphs.map((s) => s.id));
  const addNode = (id: string, label: string, classNames: string[], type?: string) =>
    nodes.set(id, {
      id,
      ...splitLabel(label),
      classNames,
      shape: toShape(type) ?? 'rect',
      look: nodeLook(classNames, vertexStyles.get(id) ?? []),
      subgraphId: parentOf.get(id),
      origin: subgraphIds.has(id) ? undefined : sources.nodes.get(id),
    });
  for (const v of model.vertices) {
    // An edge that targets a subgraph makes the parser list that subgraph as a vertex too.
    if (!containerIds.has(v.id)) addNode(v.id, v.text, v.classes, v.type);
  }
  for (const s of model.subgraphs) {
    if (!containerIds.has(s.id)) addNode(s.id, s.title, s.classes);
  }

  const pairCounts = new Map<string, number>();
  const edges = model.edges.map((e): GraphEdge => {
    const pair = `${e.start}->${e.end}`;
    const index = pairCounts.get(pair) ?? 0;
    pairCounts.set(pair, index + 1);
    return {
      id: e.isUserDefinedId && e.id ? e.id : `${pair}#${index}`,
      source: e.start,
      target: e.end,
      label: labelLines(e.text).join('\n'),
      stroke: e.stroke === 'thick' || e.stroke === 'dotted' || e.stroke === 'invisible' ? e.stroke : 'normal',
      arrowStart: e.type.startsWith('double_'),
      arrowEnd: e.type !== 'arrow_open',
      look: readLook([...linkStyle, ...stylesOf(e.classes), ...(e.style ?? [])]),
      origin: e.id ? sources.edges.get(e.id) : undefined,
    };
  });

  return {
    direction: toDirection(model.direction),
    nodes: [...nodes.values()],
    edges,
    subgraphs: containers.map((s) => ({
      id: s.id,
      title: labelLines(s.title).join(' '),
      parentId: parentOf.get(s.id),
      look: readLook([...stylesOf(s.classes), ...(vertexStyles.get(s.id) ?? [])]),
      nodeIds: s.nodes.filter((id) => nodes.has(id)),
    })),
  };
}

function toDirection(value: string): Direction {
  return value === 'LR' || value === 'RL' || value === 'BT' ? value : 'TB';
}

function labelLines(raw: string): string[] {
  return raw
    .split(/<br\s*\/?>|\r?\n|\\n/i)
    .map((line) => decodeEntities(line).trim())
    .filter((line) => line !== '');
}

function splitLabel(raw: string): { title: string; subtitle: string } {
  const [title = '', ...rest] = labelLines(raw);
  return { title, subtitle: rest.join('\n') };
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
};

/** Decodes to plain text, which React then escapes. Labels are never rendered as HTML. */
function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (match, dec, hex, name) => {
    if (name) return Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : match;
    const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}
