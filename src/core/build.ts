import {
  parseFlowchart,
  readStatements,
  type Graph,
  type GraphNode,
  type GraphEdge,
  type SourceRange,
  type Statement,
} from './parse';
import { BRACKETS, type Shape } from './shapes';
import type { EditResult } from './writeback';
import { comparable, quote, toLines } from './writeback';

/**
 * Adds and removes whole nodes and edges in Mermaid text. Like all canvas edits, the result
 * is parsed again, and only accepted if exactly the requested change happened.
 */
export const EDIT_IN_SOURCE = 'Edit it in the Mermaid source instead.';
export const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });

export interface NewNode {
  id: string;
  label: string;
  shape?: Shape;
  style?: string;
}

/** The first free name, such as `card1`. */
export function freeId(graph: Graph, prefix: string): string {
  const taken = new Set([...graph.nodes, ...graph.subgraphs].map((n) => n.id.toLowerCase()));
  for (let i = 1; ; i++) if (!taken.has(`${prefix}${i}`.toLowerCase())) return `${prefix}${i}`;
}

/** Adds a node at the end, and an arrow to it if `from` is given. */
export function addNode(text: string, graph: Graph, { id, label, shape = 'rect', style }: NewNode, from?: string): EditResult {
  const [open, close] = BRACKETS[shape];
  const lines = [`${id}${open}${quote(toLines(label))}${close}${style ? `:::${style}` : ''}`];
  if (from !== undefined) lines.push(`${from} --> ${id}`);
  const next = append(text, lines);
  const outcome = parseFlowchart(next);
  const added = outcome.ok && outcome.graph.nodes.find((n) => n.id === id);
  const isRight = added && added.shape === shape && added.subgraphId === undefined && added.classNames.join() === (style ?? '');
  if (!isRight || graph.nodes.some((n) => n.id === id)) return fail(`A card can't be added here. ${EDIT_IN_SOURCE}`);
  const edges = from === undefined ? graph.edges : [...graph.edges, plainEdge(outcome.graph, from, id)];
  return check(next, outcome.graph, { ...graph, nodes: [...graph.nodes, added], edges });
}

export function addEdge(text: string, graph: Graph, source: string, target: string): EditResult {
  const next = append(text, [`${source} --> ${target}`]);
  const outcome = parseFlowchart(next);
  if (!outcome.ok) return fail(`An arrow can't be added here. ${EDIT_IN_SOURCE}`);
  return check(next, outcome.graph, { ...graph, edges: [...graph.edges, plainEdge(outcome.graph, source, target)] });
}

/** The last edge, if it is a new arrow between these two. Its look can come from `linkStyle default`. */
function plainEdge(graph: Graph, source: string, target: string): GraphEdge {
  const last = graph.edges.at(-1);
  const isRight = last?.source === source && last.target === target && last.label === '' && last.arrowEnd && !last.arrowStart;
  return isRight ? last : ({} as GraphEdge);
}

/** What a card would look like, before it is added. */
export function previewNode(node: NewNode): GraphNode | undefined {
  const empty = 'flowchart LR\n';
  const before = parseFlowchart(empty);
  const added = before.ok && addNode(empty, before.graph, node);
  const after = added && added.ok && parseFlowchart(added.text);
  return after && after.ok ? after.graph.nodes[0] : undefined;
}

/** `edgeIds` has the new ID of every edge that is left. */
export type RemoveResult = { ok: false; message: string } | { ok: true; text: string; edgeIds: Map<string, string> };

/**
 * Removes nodes with their arrows, and single arrows. A subgraph that loses all its nodes goes too, because
 * Mermaid would draw it as a card. `edgeIds` has the new ID of every edge that is left, since IDs count
 * the edges between the same two nodes.
 */
export function remove(text: string, graph: Graph, nodeIds: ReadonlySet<string>, edgeIds: ReadonlySet<string>): RemoveResult {
  const nodes = withEmptied(graph, nodeIds);
  const isGone = (e: GraphEdge) => edgeIds.has(e.id) || nodes.has(e.source) || nodes.has(e.target);
  const kept = graph.edges.filter((e) => !isGone(e));
  const expected: Graph = {
    ...graph,
    nodes: graph.nodes.filter((n) => !nodes.has(n.id)),
    edges: kept,
    subgraphs: graph.subgraphs
      .filter((s) => !nodes.has(s.id))
      .map((s) => ({ ...s, nodeIds: s.nodeIds.filter((id) => !nodes.has(id)) })),
  };
  const statements = readStatements(text);
  // Names left over from a removed arrow are dropped when they aren't needed. If that goes wrong, they stay.
  for (const isTidy of [true, false]) {
    const next = withoutItems(text, statements, graph, nodes, isGone, isTidy);
    if (next === undefined) return fail(`Several arrows are written as one here. ${EDIT_IN_SOURCE}`);
    const outcome = parseFlowchart(next);
    if (!outcome.ok) continue;
    const result = check(next, outcome.graph, expected);
    if (result.ok) return { ...result, edgeIds: new Map(kept.map((e, i) => [e.id, outcome.graph.edges[i].id])) };
  }
  return fail(`That can't be deleted safely here. ${EDIT_IN_SOURCE}`);
}

/**
 * Moves one end of an arrow to another node. A longer chain is split around it. An arrow in a subgraph goes
 * after it if its new node isn't in there, because writing the name inside would put the node in it.
 */
export function reconnect(text: string, graph: Graph, id: string, end: 'source' | 'target', nodeId: string): RemoveResult {
  const at = graph.edges.findIndex((e) => e.id === id);
  const edge = graph.edges[at];
  const start = edge?.origin?.link.start;
  if (start === undefined) return fail(`This arrow can't be moved from the canvas. ${EDIT_IN_SOURCE}`);
  if (graph.edges.some((e) => e !== edge && e.origin?.link.start === start)) {
    return fail(`Several arrows are written as one here. ${EDIT_IN_SOURCE}`);
  }
  const statements = readStatements(text);
  const chain = statements.find((s) => s.links.some((l) => l.start === start));
  if (!chain) return fail(`This arrow can't be moved from the canvas. ${EDIT_IN_SOURCE}`);
  const moved = { ...edge, [end]: nodeId };
  const { range, groups, links } = chain;
  const i = links.findIndex((l) => l.start === start);
  const link = text.slice(links[i].start, links[i].end).trim();
  const [before, after] = [text.slice(range.start, links[i].start).trim(), text.slice(links[i].end, range.end).trim()];
  const isBare = (group: Statement['groups'][number]) => group.every((n) => n.isBare);
  const hasMore = { before: i > 0 || !isBare(groups[i]), after: i < links.length - 1 || !isBare(groups[i + 1]) };

  const outer = statements.find((s) => s.type === 'Subgraph' && s.parent === undefined && s.refs[0] === chain.within[0]);

  for (const isInPlace of outer ? [true, false] : [true]) {
    // A name that is left over is dropped if it isn't needed. If that goes wrong, it stays.
    for (const isTidy of [true, false]) {
      const [first, last] = [!isTidy || hasMore.before ? [before] : [], !isTidy || hasMore.after ? [after] : []];
      const pieces = !isInPlace
        ? [...first, ...last]
        : end === 'target'
          ? [`${before} ${link} ${nodeId}`, ...last]
          : [...first, `${nodeId} ${link} ${after}`];
      const edits: Edit[] = [{ range, text: pieces.join(`\n${indentAt(text, range.start)}`) }];
      const order = graph.edges.map((_, index) => index);
      if (outer && !isInPlace) {
        const { start: from, end: to } = outer.range;
        const line = `\n${indentAt(text, from)}${moved.source} ${link} ${moved.target}`;
        edits.push({ range: { start: to, end: to }, text: line });
        order.splice(at, 1);
        const next = order.findIndex((old) => (graph.edges[old].origin?.link.start ?? 0) > to);
        order.splice(next < 0 ? order.length : next, 0, at);
        for (const s of statements) if (s.type === 'LinkStyle') edits.push(...renumbered(text, s, (old) => order.indexOf(old)));
      }
      const next = applyEdits(text, edits);
      const outcome = parseFlowchart(next);
      if (!outcome.ok) continue;
      const result = check(next, outcome.graph, { ...graph, edges: order.map((old) => (old === at ? moved : graph.edges[old])) });
      if (!result.ok) continue;
      return { ...result, edgeIds: new Map(order.map((old, index) => [graph.edges[old].id, outcome.graph.edges[index].id])) };
    }
  }
  return fail(`This arrow can't be moved safely here. ${EDIT_IN_SOURCE}`);
}

/** Also includes the subgraphs that would have nothing left. */
function withEmptied(graph: Graph, nodeIds: ReadonlySet<string>): Set<string> {
  const gone = new Set(nodeIds);
  for (let before = -1; before !== gone.size;) {
    before = gone.size;
    for (const s of graph.subgraphs) {
      const children = [...s.nodeIds, ...graph.subgraphs.filter((c) => c.parentId === s.id).map((c) => c.id)];
      if (children.every((id) => gone.has(id))) gone.add(s.id);
    }
  }
  return gone;
}

interface Segment {
  text: string;
  /** Set if this is only names, which may be written elsewhere too. */
  names?: string[];
}
export interface Edit {
  range: SourceRange;
  text: string;
}

/** Undefined if one arrow stands for several edges, and only some of them should go. */
function withoutItems(
  text: string,
  statements: Statement[],
  graph: Graph,
  nodes: ReadonlySet<string>,
  isGone: (edge: GraphEdge) => boolean,
  isTidy: boolean,
): string | undefined {
  const at = ({ start, end }: SourceRange) => text.slice(start, end);
  const edgeAt = new Map<number, GraphEdge[]>();
  for (const e of graph.edges) if (e.origin) edgeAt.set(e.origin.link.start, [...(edgeAt.get(e.origin.link.start) ?? []), e]);
  const edits: Edit[] = [];
  /** Where each name is still written, to know which leftovers are needed. */
  const written: { id: string; parent?: string }[] = [];
  const leftovers: { statement: Statement; segments: Segment[] }[] = [];

  for (const statement of statements) {
    const { range, parent } = statement;
    if (statement.within.some((id) => nodes.has(id))) continue;
    if (statement.type === 'Subgraph') {
      if (nodes.has(statement.refs[0])) edits.push({ range, text: '' });
    } else if (statement.type === 'Chain') {
      const { groups, links } = statement;
      const left = groups.map((group) => group.filter((n) => !nodes.has(n.name)));
      const keepsLink = (i: number) => {
        const edges = (edgeAt.get(links[i].start) ?? []).filter((e) => !nodes.has(e.source) && !nodes.has(e.target));
        const gone = edges.filter(isGone).length;
        return gone === 0 ? left[i].length > 0 && left[i + 1].length > 0 : gone === edges.length ? false : undefined;
      };
      const isLinkKept = links.map((_, i) => keepsLink(i));
      if (isLinkKept.includes(undefined)) return undefined;
      const isChanged = isLinkKept.includes(false) || left.some((group, i) => group.length < groups[i].length);
      if (!isChanged) {
        for (const n of groups.flat()) written.push({ id: n.name, parent });
        continue;
      }
      const segments: Segment[] = [];
      let isJoined = false;
      left.forEach((group, i) => {
        if (group.length > 0) {
          const names = group.map((n) => at(n.range)).join(' & ');
          const last = segments.at(-1);
          if (isJoined && last) {
            last.text += at(links[i - 1]) + names;
            last.names = undefined;
          } else segments.push({ text: names, names: group.every((n) => n.isBare) ? group.map((n) => n.name) : undefined });
          if (isJoined || isLinkKept[i] || !group.every((n) => n.isBare)) {
            for (const n of group) written.push({ id: n.name, parent });
          }
        }
        isJoined = isLinkKept[i] === true;
      });
      leftovers.push({ statement, segments });
    } else if (statement.type === 'Class') {
      edits.push(...withoutRefs(text, statement, nodes));
    } else if (statement.type === 'LinkStyle') {
      const kept = graph.edges.filter((e) => !isGone(e));
      edits.push(...renumbered(text, statement, (i) => kept.indexOf(graph.edges[i])));
    } else edits.push(...withoutRefs(text, statement, nodes));
  }

  for (const { statement, segments } of leftovers) {
    const { range, parent } = statement;
    const needed = segments.filter(({ names }) => {
      if (!names) return true;
      const isNeeded =
        !isTidy || names.some((id) => !written.some((w) => w.id === id && (parent === undefined || w.parent === parent)));
      if (isNeeded) for (const id of names) written.push({ id, parent });
      return isNeeded;
    });
    edits.push({ range, text: needed.map((s) => s.text.trim()).join(`\n${indentAt(text, range.start)}`) });
  }

  return applyEdits(text, edits);
}

export function applyEdits(text: string, edits: Edit[]): string {
  return edits.toSorted((a, b) => b.range.start - a.range.start).reduce(replace, text);
}

/** Takes names out of a `class`, `style` or `click` statement. */
export function withoutRefs(text: string, { type, range, refs }: Statement, gone: ReadonlySet<string>): Edit[] {
  if (type === 'Class') {
    const [, start, ids, end] = /^(class\s+)(.+?)(\s+[^\s,]+\s*)$/s.exec(text.slice(range.start, range.end)) ?? [];
    const all = ids?.split(',') ?? [];
    const rest = all.filter((id) => !gone.has(id.trim()));
    return rest.length < all.length ? [{ range, text: rest.length > 0 ? start + rest.join(',').trim() + end : '' }] : [];
  }
  return (type === 'Style' || type === 'Click') && refs.every((id) => gone.has(id)) ? [{ range, text: '' }] : [];
}

/** Updates a `linkStyle` statement. `moved` gives an arrow's new number, or -1 if it is gone. */
export function renumbered(text: string, { range }: Statement, moved: (index: number) => number): Edit[] {
  const [, start, list, end] = /^(linkStyle\s+)([\d\s,]*\d)(\s.*)$/s.exec(text.slice(range.start, range.end)) ?? [];
  if (!list) return [];
  const before = list.split(',').map(Number);
  const after = before.map(moved).filter((i) => i >= 0);
  return after.join() === before.join() ? [] : [{ range, text: after.length > 0 ? start + after.join(',') + end : '' }];
}

/** Takes the whole line out if nothing else is on it. */
function replace(text: string, { range: { start, end }, text: replacement }: Edit): string {
  if (replacement === '') {
    const before = text.lastIndexOf('\n', start - 1) + 1;
    const newline = text.indexOf('\n', end);
    const after = newline < 0 ? text.length : newline + 1;
    if (/^[\s;]*$/.test(text.slice(before, start) + text.slice(end, after))) return text.slice(0, before) + text.slice(after);
  }
  return text.slice(0, start) + replacement + text.slice(end);
}

export const indentAt = (text: string, at: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1, at))![0];

/** Adds lines at the end, indented like the last statement that isn't in a subgraph. */
export function append(text: string, lines: string[]): string {
  const last = readStatements(text).findLast((s) => s.parent === undefined && /^\s*$/.test(lineBefore(text, s.range.start)));
  const indent = last ? indentAt(text, last.range.start) : '  ';
  const body = text.trimEnd();
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  return (
    body + lines.map((line) => newline + indent + line).join('') + (text.slice(body.length) || (text === body ? '' : newline))
  );
}
export const lineBefore = (text: string, at: number) => text.slice(text.lastIndexOf('\n', at - 1) + 1, at);

/** Nodes and subgraphs can change order when a name is first written somewhere else. That changes nothing they mean. */
export function check(text: string, actual: Graph, expected: Graph): EditResult {
  const inOrder = (original: Graph) => {
    const graph = withStableIds(original);
    return comparable({
      ...graph,
      nodes: byId(graph.nodes),
      edges: graph.edges.map((e) => ({ ...e, id: '' })),
      subgraphs: byId(graph.subgraphs).map((s) => ({ ...s, nodeIds: [...s.nodeIds].sort() })),
      ignored: [],
    });
  };
  return inOrder(actual) === inOrder(expected)
    ? { ok: true, text }
    : fail(`That change can't be made safely here. ${EDIT_IN_SOURCE}`);
}

/**
 * Mermaid numbers subgraphs that only have a title with spaces, as in `subGraph0`. Those numbers change when
 * another one comes or goes, so they are compared by what they contain.
 */
function withStableIds(graph: Graph): Graph {
  const parts = (id: string): string[] => [
    ...graph.nodes.filter((n) => n.subgraphId === id).map((n) => n.id),
    ...graph.subgraphs.filter((s) => s.parentId === id).flatMap((s) => [`(${s.title}`, ...parts(s.id), ')']),
  ];
  const names = new Map(
    graph.subgraphs.filter((s) => isNumbered(s.id)).map((s) => [s.id, `${s.title}: ${parts(s.id).sort().join()}`]),
  );
  if (names.size === 0) return graph;
  const stable = <T extends string | undefined>(id: T) => (id === undefined ? id : (names.get(id) ?? id)) as T;
  return {
    ...graph,
    nodes: graph.nodes.map((n) => ({ ...n, subgraphId: stable(n.subgraphId) })),
    edges: graph.edges.map((e) => ({ ...e, source: stable(e.source), target: stable(e.target) })),
    subgraphs: graph.subgraphs.map((s) => ({ ...s, id: stable(s.id), parentId: stable(s.parentId) })),
  };
}
export const isNumbered = (id: string) => /^subGraph\d+$/.test(id);

const byId = <T extends { id: string }>(items: T[]) => [...items].sort((a, b) => (a.id < b.id ? -1 : 1));
