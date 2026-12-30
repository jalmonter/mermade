import { append, check, EDIT_IN_SOURCE, fail, isNumbered } from './build';
import { groupsAround, nodesInGroup } from './groups';
import { parseFlowchart, readStatements, type Graph, type GraphNode } from './parse';
import { isStyle } from './styles';
import { deserializeLayout, serializeLayout, type EdgeLayout, type Layout, type NodeLayout } from './workspace';
import { quote, toLines, type EditResult } from './writeback';

/**
 * Copies cards as a small flowchart of their own, so they can be pasted anywhere that takes Mermaid. What
 * Mermaid has no words for, such as positions, goes along separately.
 */
export interface Clip {
  text: string;
  /** From `copyCards`. Without it, every card is placed automatically. */
  extra?: string;
}

/** What to copy, with the subgraphs that go along. */
function groupsToCopy(graph: Graph, nodeIds: ReadonlySet<string>, group?: string): Set<string> {
  const isWhole = (id: string) => nodesInGroup(graph, id).every((n) => nodeIds.has(n));
  // Copies of the cards in one group stay in it, unless the group itself was chosen.
  const isMeant = (id: string) =>
    group === undefined
      ? [...nodeIds].some((n) => !groupsAround(graph, n).includes(id))
      : id === group || groupsAround(graph, id).includes(group);
  return new Set(graph.subgraphs.map((s) => s.id).filter((id) => isWhole(id) && isMeant(id)));
}

export function copyCards(text: string, graph: Graph, layout: Layout, nodeIds: ReadonlySet<string>, group?: string): Clip {
  const groups = groupsToCopy(graph, nodeIds, group);
  const taken = new Set([...graph.nodes, ...graph.subgraphs].map((n) => n.id.toLowerCase()));
  // The rest keep their names.
  const names = newNames([...groups].filter(isNumbered), taken);
  const { lines, edges } = write(text, graph, nodeIds, groups, names);
  const copied = `flowchart ${graph.direction}\n${lines.map((line) => `  ${line}\n`).join('')}`;

  const outcome = parseFlowchart(copied);
  const used = new Set(graph.nodes.filter((n) => nodeIds.has(n.id)).flatMap((n) => n.classNames));
  const parents = new Set([...nodeIds].map((id) => graph.nodes.find((n) => n.id === id)?.subgraphId));
  const own: Layout = {
    diagramId: layout.diagramId,
    nodes: new Map([...layout.nodes].filter(([id]) => nodeIds.has(id))),
    edges: new Map(
      edges.flatMap((id, i): [string, EdgeLayout][] => {
        const entry = layout.edges.get(id);
        const newId = outcome.ok && outcome.graph.edges[i]?.id;
        return entry && newId ? [[newId, entry]] : [];
      }),
    ),
    styles: new Map([...(layout.styles ?? [])].filter(([name]) => used.has(name) && !isStyle(name))),
  };
  const parent = parents.size === 1 && groups.size === 0 ? [...parents][0] : undefined;
  return { text: copied, extra: JSON.stringify({ parent, layout: JSON.parse(serializeLayout(own)) }) };
}

export interface ReadClip {
  text: string;
  graph: Graph;
  layout?: Layout;
  /** The group that all the cards were in, if it wasn't copied itself. */
  parent?: string;
}

/** Undefined if there is no flowchart in it. Takes text from anywhere, also as a Markdown code block. */
export function readClip({ text, extra }: Clip): ReadClip | undefined {
  const [, fenced = text] = /^\s*(?:```|~~~)\s*mermaid[^\n]*\n(.*?)\n\s*(?:```|~~~)\s*$/s.exec(text) ?? [];
  const source = fenced.replace(/\r\n?/g, '\n');
  const outcome = parseFlowchart(source);
  if (!outcome.ok || outcome.graph.nodes.length === 0) return undefined;
  const read: ReadClip = { text: source, graph: outcome.graph };
  if (!extra) return read;
  try {
    const { parent, layout } = JSON.parse(extra) as { parent?: unknown; layout?: unknown };
    return { ...read, layout: deserializeLayout(layout), parent: typeof parent === 'string' ? parent : undefined };
  } catch {
    // The text alone will do.
    return read;
  }
}

/** Adds a copied flowchart at the end. `names` has the new name of every card and group. */
export function addClip(
  text: string,
  graph: Graph,
  clip: ReadClip,
): { ok: false; message: string } | { ok: true; text: string; names: Map<string, string>; edges: Map<string, string> } {
  const taken = new Set([...graph.nodes, ...graph.subgraphs].map((n) => n.id.toLowerCase()));
  const groups = new Set(clip.graph.subgraphs.map((s) => s.id));
  const nodeIds = new Set(clip.graph.nodes.map((n) => n.id));
  const names = newNames([...groups, ...nodeIds], taken);
  const known = new Set(readStatements(text).flatMap((s) => (s.type === 'ClassDef' ? definedNames(text, s.range) : [])));
  const { lines, edges } = write(clip.text, clip.graph, nodeIds, groups, names, known);
  const next = append(text, lines);
  const outcome = parseFlowchart(next);
  const problem = fail(`These cards can't be added safely here. ${EDIT_IN_SOURCE}`);
  if (!outcome.ok) return problem;

  const actual = outcome.graph;
  const name = (id: string) => names.get(id) ?? id;
  const added = new Set(names.values());
  const isRight = clip.graph.nodes.every((n) => {
    const copy = actual.nodes.find((c) => c.id === name(n.id));
    const same: (keyof GraphNode)[] = ['title', 'subtitle', 'shape'];
    return copy && same.every((key) => copy[key] === n[key]) && copy.classNames.join() === n.classNames.join();
  });
  const originals = edges.map((id) => clip.graph.edges.find((e) => e.id === id)!);
  const count = graph.edges.length;
  const result: EditResult = check(next, actual, {
    ...graph,
    // Their colors can come from this diagram's `classDef default`.
    nodes: [
      ...graph.nodes,
      ...clip.graph.nodes.map((n) => ({
        ...n,
        id: name(n.id),
        look: actual.nodes.find((c) => c.id === name(n.id))?.look,
        subgraphId: n.subgraphId && name(n.subgraphId),
      })),
    ],
    edges: [
      ...graph.edges,
      ...originals.map((e, i) => ({
        ...e,
        source: name(e.source),
        target: name(e.target),
        look: actual.edges[count + i]?.look,
      })),
    ],
    subgraphs: [
      ...graph.subgraphs,
      ...clip.graph.subgraphs.map((s) => ({
        ...s,
        id: name(s.id),
        look: actual.subgraphs.find((c) => c.id === name(s.id))?.look,
        parentId: s.parentId && name(s.parentId),
        nodeIds: s.nodeIds.map(name),
      })),
    ],
  });
  if (!isRight || !result.ok || added.size !== names.size) return problem;
  return { ok: true, text: next, names, edges: new Map(edges.map((id, i) => [id, actual.edges[count + i].id])) };
}

/** Keeps names that are free, and numbers the others: `shop` becomes `shop2`. */
function newNames(ids: string[], taken: Set<string>): Map<string, string> {
  const names = new Map<string, string>();
  for (const id of ids) {
    // Mermaid made this one up, for a subgraph that only has a title.
    const isFree = !isNumbered(id) && !taken.has(id.toLowerCase());
    const base = isNumbered(id) ? 'group' : id.replace(/\d+$/, '');
    let name = id;
    for (let i = isNumbered(id) ? 1 : 2; !isFree && (name === id || taken.has(name.toLowerCase())); i++) name = `${base}${i}`;
    taken.add(name.toLowerCase());
    names.set(id, name);
  }
  return names;
}

/** Writes some of a flowchart as statements, with other names. `edges` lists the arrows in it, in order. */
function write(
  text: string,
  graph: Graph,
  nodeIds: ReadonlySet<string>,
  groups: ReadonlySet<string>,
  names: ReadonlyMap<string, string>,
  /** Classes that don't have to be defined again. */
  known: ReadonlySet<string> = new Set(),
): { lines: string[]; edges: string[] } {
  const name = (id: string) => names.get(id) ?? id;
  const has = (id: string) => nodeIds.has(id) || groups.has(id);
  const nodes = graph.nodes.filter((n) => nodeIds.has(n.id));
  const home = (id: string) => groupsAround(graph, id).find((g) => groups.has(g));
  const classes: string[] = [];

  const writeNode = (n: GraphNode): string => {
    const written = n.origin ? text.slice(n.origin.labelAt, n.origin.classAt).trim() : '';
    for (const c of n.classNames) if (!written.includes(`:::${c}`)) classes.push(`class ${name(n.id)} ${c}`);
    const label = /^[[({>@]/.test(written) ? '' : `[${quote(toLines(`${n.title}\n${n.subtitle}`))}]`;
    return name(n.id) + label + written;
  };
  const block = (parent?: string): string[] => [
    ...nodes.filter((n) => home(n.id) === parent).map(writeNode),
    ...graph.subgraphs
      .filter((s) => groups.has(s.id) && home(s.id) === parent)
      .flatMap((s) => [`subgraph ${name(s.id)}[${quote([s.title])}]`, ...block(s.id).map((line) => `  ${line}`), 'end']),
  ];
  const lines = block();

  const edges = graph.edges.filter((e) => e.origin && has(e.source) && has(e.target));
  for (const e of edges) {
    const { start, end } = e.origin!.link;
    // An arrow's own name can only be used once.
    const link = text
      .slice(start, end)
      .trim()
      .replace(/^[^\s@"|]+@(?=\S)/, '');
    lines.push(`${name(e.source)} ${link} ${name(e.target)}`);
  }

  const used = new Set(nodes.flatMap((n) => n.classNames));
  const looks: string[] = [];
  for (const { type, range, refs } of readStatements(text)) {
    const written = text.slice(range.start, range.end).trim();
    if (type === 'Style' && refs.length === 1 && has(refs[0])) {
      looks.push(written.replace(/^style\s+\S+/, () => `style ${name(refs[0])}`));
    } else if (type === 'Class') {
      const className = refs.at(-1)!;
      for (const id of refs.slice(0, -1)) {
        if (!groups.has(id)) continue;
        classes.push(`class ${name(id)} ${className}`);
        used.add(className);
      }
    } else if (type === 'ClassDef' && definedNames(text, range).some((c) => used.has(c) && !known.has(c))) looks.push(written);
  }
  return {
    lines: [
      ...lines,
      ...looks.filter((l) => !l.startsWith('classDef')),
      ...classes,
      ...looks.filter((l) => l.startsWith('classDef')),
    ],
    edges: edges.map((e) => e.id),
  };
}

const definedNames = (text: string, { start, end }: { start: number; end: number }) =>
  /^classDef\s+(\S+)/.exec(text.slice(start, end).trim())?.[1].split(',') ?? [];

/** The saved entries of copied cards, under their new names. */
export const renamed = (entries: ReadonlyMap<string, NodeLayout>, names: ReadonlyMap<string, string>) =>
  [...entries].flatMap(([id, entry]): [string, NodeLayout][] => (names.has(id) ? [[names.get(id)!, entry]] : []));
