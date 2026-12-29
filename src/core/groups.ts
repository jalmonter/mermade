import {
  append,
  applyEdits,
  check,
  EDIT_IN_SOURCE,
  fail,
  freeId,
  indentAt,
  isNumbered,
  lineBefore,
  remove,
  renumbered,
  withoutRefs,
  type Edit,
  type RemoveResult,
} from './build';
import { parseFlowchart, readStatements, type Graph, type GraphSubgraph, type Statement } from './parse';
import { quote, toLines } from './writeback';

/**
 * Changes subgraphs in Mermaid text. A name written anywhere in a subgraph, even as the end of an arrow,
 * puts that node in it, and the first subgraph to end wins. So taking a node out can mean moving a whole
 * statement. As in `build.ts`, the result is only accepted if exactly the requested change happened.
 */
export interface NewGroup {
  id: string;
  title: string;
}

const UNSAFE = `That can't be grouped safely here. ${EDIT_IN_SOURCE}`;

/** The subgraph an item is in, and every one around that. */
export function groupsAround(graph: Graph, id: string): string[] {
  const parents = new Map<string, string | undefined>();
  for (const n of graph.nodes) parents.set(n.id, n.subgraphId);
  for (const s of graph.subgraphs) parents.set(s.id, s.parentId);
  const found: string[] = [];
  // Two subgraphs that name each other are both inside the other.
  for (let at = parents.get(id); at !== undefined && !found.includes(at); at = parents.get(at)) found.push(at);
  return found;
}

/** Every node in a subgraph, including those in the subgraphs inside it. */
export const nodesInGroup = (graph: Graph, id: string): string[] =>
  graph.nodes.filter((n) => groupsAround(graph, n.id).includes(id)).map((n) => n.id);

/**
 * Moves nodes into a subgraph, into a new one, or out of all of them. A new one goes inside the closest
 * subgraph that all the nodes share. Subgraphs left without nodes are removed.
 */
export function regroup(
  text: string,
  graph: Graph,
  nodeIds: ReadonlySet<string>,
  to: string | NewGroup | undefined,
): RemoveResult {
  const isNew = typeof to === 'object';
  const target = isNew ? to.id : to;
  const [first, ...others] = [...nodeIds].map((id) => groupsAround(graph, id));
  if (!first) return fail(UNSAFE);
  /** Where a new subgraph goes. */
  const home = isNew ? first.find((id) => others.every((around) => around.includes(id))) : undefined;
  const parentId = isNew ? home : target === undefined ? undefined : graph.subgraphs.find((s) => s.id === target)?.parentId;
  const added: GraphSubgraph[] = isNew ? [{ ...to, parentId, nodeIds: [] }] : [];
  let subgraphs = [...graph.subgraphs, ...added].map((s) => ({
    ...s,
    nodeIds: [...s.nodeIds.filter((id) => !nodeIds.has(id)), ...(s.id === target ? nodeIds : [])],
  }));
  const emptied = new Set<string>();
  for (let before = -1; before !== emptied.size;) {
    before = emptied.size;
    for (const s of subgraphs) if (s.nodeIds.length === 0 && !subgraphs.some((c) => c.parentId === s.id)) emptied.add(s.id);
    subgraphs = subgraphs.filter((s) => !emptied.has(s.id));
  }
  if (graph.edges.some((e) => emptied.has(e.source) || emptied.has(e.target))) {
    return fail('That would leave a group empty, and it has arrows of its own. Ungroup it instead.');
  }

  const statements = readStatements(text);
  for (const isTidy of [true, false]) {
    const moved = rewrite({ text, graph, statements, nodeIds, to, target, home, emptied, isTidy });
    if (!moved) continue;
    const outcome = parseFlowchart(moved.text);
    if (!outcome.ok) continue;
    const { edges } = outcome.graph;
    const expected: Graph = {
      ...graph,
      nodes: graph.nodes.map((n) => (nodeIds.has(n.id) ? { ...n, subgraphId: target } : n)),
      edges: moved.order.map((i) => graph.edges[i]),
      subgraphs,
    };
    const result = check(moved.text, outcome.graph, expected);
    if (result.ok) return { ...result, edgeIds: new Map(moved.order.map((from, i) => [graph.edges[from].id, edges[i].id])) };
  }
  return fail(UNSAFE);
}

interface Move {
  text: string;
  graph: Graph;
  statements: Statement[];
  nodeIds: ReadonlySet<string>;
  to: string | NewGroup | undefined;
  target?: string;
  home?: string;
  emptied: ReadonlySet<string>;
  /** Also moves names and labels that could stay where they are. */
  isTidy: boolean;
}

/** `order` lists the old numbers of the edges in their new order. */
function rewrite(move: Move): { text: string; order: number[] } | undefined {
  const { text, graph, statements, nodeIds, to, target, home, emptied, isTidy } = move;
  const at = (s: Statement) => text.slice(s.range.start, s.range.end);
  const blocks = new Map(statements.filter((s) => s.type === 'Subgraph').map((s) => [s.refs[0], s]));
  const inner = typeof to === 'object' ? home : target;
  /** Names of the moved nodes can stay here, because the target ends first. */
  const allowed = new Set(inner === undefined ? [] : [inner, ...groupsAround(graph, inner)]);
  const isAllowed = (id?: string) => id === undefined || allowed.has(id);
  /** The subgraph to put something after, to get it out of every one that isn't allowed. */
  const outOf = (within: string[]) => within.find((id) => !allowed.has(id))!;

  const edits: Edit[] = [];
  const after = new Map<string, string[]>();
  const putAfter = (id: string, line: string) => after.set(id, [...(after.get(id) ?? []), line]);
  const hoisted: Statement[] = [];
  const definitions: string[] = [];
  const defined = new Set<string>();
  /** Which names are still written, and in which subgraph. */
  const written: { id: string; parent?: string }[] = [];

  for (const s of statements) {
    const { parent, range } = s;
    const isDropped = s.within.some((id) => emptied.has(id));
    if (s.type === 'Subgraph') {
      if (emptied.has(s.refs[0]) && !isDropped && !after.has(s.refs[0])) after.set(s.refs[0], []);
    } else if (s.type === 'Chain') {
      const mentions = s.groups.flat();
      const hasMoved = mentions.some((n) => nodeIds.has(n.name));
      if (s.links.length > 0) {
        if (isDropped || (hasMoved && !isAllowed(parent))) {
          hoisted.push(s);
          putAfter(outOf(s.within), at(s));
          written.push(...mentions.map((n) => ({ id: n.name, parent: s.within[s.within.indexOf(outOf(s.within)) - 1] })));
        } else written.push(...mentions.map((n) => ({ id: n.name, parent })));
        continue;
      }
      const takes = (name: string) =>
        nodeIds.has(name) && (!isAllowed(parent) || (isTidy && target !== undefined && parent !== target));
      const rest = mentions.filter((n) => !takes(n.name) && !emptied.has(n.name));
      for (const n of mentions) {
        if (!takes(n.name) || n.isBare) continue;
        const definition = text.slice(n.range.start, n.range.end);
        defined.add(n.name);
        if (target === undefined) putAfter(outOf(s.within), definition);
        else definitions.push(definition);
      }
      if (isDropped) {
        for (const n of rest) if (!n.isBare) putAfter(outOf(s.within), text.slice(n.range.start, n.range.end));
        continue;
      }
      written.push(...rest.map((n) => ({ id: n.name, parent })));
      if (rest.length < mentions.length) {
        edits.push({ range, text: rest.map((n) => text.slice(n.range.start, n.range.end)).join(' & ') });
      }
    } else if (!isDropped) edits.push(...withoutRefs(text, s, emptied));
  }

  // The other ends of a moved arrow may have been in the subgraph only because of it.
  for (const s of hoisted) {
    if (s.within.some((id) => emptied.has(id))) continue;
    const left = new Set<string>();
    for (const { name } of s.groups.flat()) {
      const isHere = !nodeIds.has(name) && groupsAround(graph, name)[0] === s.parent && blocks.get(name)?.parent !== s.parent;
      if (isHere && !written.some((w) => w.id === name && w.parent === s.parent)) left.add(name);
    }
    written.push(...[...left].map((id) => ({ id, parent: s.parent })));
    edits.push({ range: s.range, text: [...left].join(`\n${indentAt(text, s.range.start)}`) });
  }

  for (const id of nodeIds) {
    if (defined.has(id)) continue;
    if (target !== undefined) {
      if (!written.some((w) => w.id === id && w.parent === target)) definitions.push(id);
    } else if (!written.some((w) => w.id === id)) {
      const outermost = groupsAround(graph, id).at(-1);
      if (outermost !== undefined) putAfter(outermost, id);
    }
  }

  /** For arrows that moved, just before whatever comes after the subgraph they left. */
  const placeOf = new Map(hoisted.map((s) => [s, blocks.get(outOf(s.within))!.range.end - 0.5]));
  for (const [id, lines] of after) {
    const block = blocks.get(id);
    if (!block) return undefined;
    const { start, end } = block.range;
    const newline = `\n${indentAt(text, start)}`;
    if (emptied.has(id)) edits.push({ range: { start, end }, text: lines.join(newline) });
    else if (lines.length > 0) edits.push({ range: { start: end, end }, text: newline + lines.join(newline) });
  }

  let order = graph.edges.map((_, i) => i);
  if (hoisted.length > 0) {
    const places = graph.edges.map(({ origin }) => {
      const s = origin && hoisted.find(({ range }) => range.start <= origin.link.start && origin.link.start < range.end);
      return s ? placeOf.get(s)! : origin?.link.start;
    });
    if (places.includes(undefined)) return undefined;
    order = order.toSorted((a, b) => places[a]! - places[b]! || a - b);
  }
  for (const s of statements) {
    const isDropped = s.within.some((id) => emptied.has(id));
    if (s.type === 'LinkStyle' && !isDropped) edits.push(...renumbered(text, s, (i) => order.indexOf(i)));
  }

  const lines =
    typeof to === 'object'
      ? [`subgraph ${to.id}[${quote([to.title])}]`, ...definitions.map((line) => `  ${line}`), 'end']
      : definitions;
  if (inner === undefined) {
    // Mermaid ignores a class for a node that it hasn't seen yet, so the nodes must stay above it.
    const user = statements.find(
      (s) => /^(Class|Style|Click)$/.test(s.type) && s.parent === undefined && s.refs.some((id) => nodeIds.has(id)),
    );
    if (typeof to === 'object' && user && /^\s*$/.test(lineBefore(text, user.range.start))) {
      const indent = indentAt(text, user.range.start);
      const start = user.range.start - indent.length;
      edits.push({ range: { start, end: start }, text: lines.map((line) => `${indent}${line}\n`).join('') });
      return { text: applyEdits(text, edits), order };
    }
    const next = applyEdits(text, edits);
    return { text: lines.length > 0 && target !== undefined ? append(next, lines) : next, order };
  }
  const block = blocks.get(inner);
  if (!block) return undefined;
  if (lines.length > 0) edits.push(atTheEndOf(text, statements, block, lines));
  return { text: applyEdits(text, edits), order };
}

/** Adds lines before a subgraph's `end`. */
function atTheEndOf(text: string, statements: Statement[], block: Statement, lines: string[]): Edit {
  const end = block.range.end - 'end'.length;
  const outer = indentAt(text, block.range.start);
  const child = firstLineIn(text, statements, block);
  const indent = child ? indentAt(text, child.range.start) : `${outer}  `;
  const before = lineBefore(text, end);
  const isAlone = /^\s*$/.test(before);
  const start = isAlone ? end - before.length : end;
  const added = lines.map((line) => `${indent}${line}\n`).join('');
  return { range: { start, end: start }, text: isAlone ? added : `\n${added}${outer}` };
}

/** Gives a subgraph another title. One that only had a title gets a name as well, which is returned. */
export function renameGroup(
  text: string,
  graph: Graph,
  id: string,
  title: string,
): { ok: false; message: string } | { ok: true; text: string; id: string } {
  const lines = toLines(title);
  if (lines.length === 0) return fail('A group needs a title.');
  const statement = readStatements(text).find((s) => s.type === 'Subgraph' && s.refs[0] === id);
  const range = statement && headerOf(text, statement);
  if (!range) return fail(`This title can't be changed from the canvas. ${EDIT_IN_SOURCE}`);
  const [, keyword, name = ''] = /^(subgraph\s+)("[^"]*"|[^\s[]+)?/.exec(text.slice(range.start, range.end)) ?? [];
  const isNamed = !isNumbered(id) && name.replace(/^"|"$/g, '') === id;
  const newId = isNamed ? id : freeId(graph, 'group');
  const next = text.slice(0, range.start) + keyword + (isNamed ? name : newId) + `[${quote(lines)}]` + text.slice(range.end);
  const outcome = parseFlowchart(next);
  if (!outcome.ok) return fail(UNSAFE);
  const renamed = <T extends string | undefined>(other: T) => (other === id ? newId : other) as T;
  const result = check(next, outcome.graph, {
    ...graph,
    nodes: graph.nodes.map((n) => ({ ...n, subgraphId: renamed(n.subgraphId) })),
    subgraphs: graph.subgraphs.map((s) => ({
      ...s,
      id: renamed(s.id),
      parentId: renamed(s.parentId),
      title: s.id === id ? lines.join(' ') : s.title,
    })),
  });
  return result.ok ? { ...result, id: newId } : result;
}

/** Removes a subgraph and its own arrows, but keeps what is inside. */
export function ungroup(text: string, graph: Graph, id: string): RemoveResult {
  const own = new Set(graph.edges.filter((e) => e.source === id || e.target === id).map((e) => e.id));
  const without: RemoveResult =
    own.size > 0
      ? remove(text, graph, new Set(), own)
      : { ok: true, text, edgeIds: new Map(graph.edges.map((e) => [e.id, e.id])) };
  if (!without.ok) return without;
  for (const isTidy of [true, false]) {
    const next = unwrapped(without.text, id, isTidy);
    const outcome = next === undefined ? undefined : parseFlowchart(next);
    if (!outcome?.ok) continue;
    const parentId = graph.subgraphs.find((s) => s.id === id)?.parentId;
    const lifted = <T extends string | undefined>(parent: T) => (parent === id ? parentId : parent) as T;
    const nodes = graph.nodes.map((n) => ({ ...n, subgraphId: lifted(n.subgraphId) }));
    const result = check(next!, outcome.graph, {
      ...graph,
      nodes,
      edges: graph.edges.filter((e) => !own.has(e.id)),
      subgraphs: graph.subgraphs
        .filter((s) => s.id !== id)
        .map((s) => ({
          ...s,
          parentId: lifted(s.parentId),
          nodeIds: nodes.filter((n) => n.subgraphId === s.id).map((n) => n.id),
        })),
    });
    if (result.ok) return { ...result, edgeIds: without.edgeIds };
  }
  // When another subgraph names some of the same nodes, it would get them. Moving each one out avoids that.
  const members = graph.nodes.filter((n) => n.subgraphId === id).map((n) => n.id);
  if (own.size === 0 && !graph.subgraphs.some((s) => s.parentId === id)) {
    const parentId = graph.subgraphs.find((s) => s.id === id)?.parentId;
    const result = regroup(text, graph, new Set(members), parentId);
    if (result.ok) return result;
  }
  return fail(`This can't be ungrouped safely here. ${EDIT_IN_SOURCE}`);
}

function unwrapped(original: string, id: string, isTidy: boolean): string | undefined {
  const find = (statements: Statement[]) => statements.find((s) => s.type === 'Subgraph' && s.refs[0] === id);
  let text = original;
  let statements = readStatements(text);
  let block = find(statements);
  if (!block) return undefined;
  if (isTidy) {
    text = outdented(text, statements, block);
    statements = readStatements(text);
    block = find(statements);
    if (!block) return undefined;
  }
  const header = headerOf(text, block);
  if (!header) return undefined;
  const { end } = block.range;
  const edits: Edit[] = [
    { range: header, text: '' },
    { range: { start: end - 'end'.length, end }, text: '' },
  ];
  const gone = new Set([id]);
  for (const s of statements) {
    if (s.type === 'Direction' && s.parent === id) edits.push({ range: s.range, text: '' });
    else if (s.type === 'Chain' && s.groups.flat().some((n) => n.name === id)) {
      const rest = s.groups.flat().filter((n) => n.name !== id);
      edits.push({ range: s.range, text: rest.map((n) => text.slice(n.range.start, n.range.end)).join(' & ') });
    } else edits.push(...withoutRefs(text, s, gone));
  }
  return applyEdits(text, edits);
}

/** The first statement in a subgraph that starts a line. The range of a `direction` includes its indentation. */
const firstLineIn = (text: string, statements: Statement[], block: Statement) =>
  statements.find((s) => s.parent === block.refs[0] && s.type !== 'Direction' && /^\s*$/.test(lineBefore(text, s.range.start)));

/** Moves a subgraph's content to the left, to line up with the subgraph itself. */
function outdented(text: string, statements: Statement[], block: Statement): string {
  const { start, end } = block.range;
  const child = firstLineIn(text, statements, block);
  const extra = child ? indentAt(text, child.range.start).length - indentAt(text, start).length : 0;
  if (extra <= 0) return text;
  const [first, ...lines] = text.slice(start, end).split('\n');
  const last = lines.pop();
  if (last === undefined) return text;
  const moved = lines.map((line) => line.slice(Math.min(extra, /^[ \t]*/.exec(line)![0].length)));
  return text.slice(0, start) + [first, ...moved, last].join('\n') + text.slice(end);
}

/** The `subgraph name [title]` part, without what follows it. */
function headerOf(text: string, { range }: Statement) {
  const header = /^subgraph\b(?:"[^"]*"|[^"\n;])*/.exec(text.slice(range.start, range.end))?.[0].trimEnd();
  return header && { start: range.start, end: range.start + header.length };
}
