import { headerRange, parseFlowchart, type Direction, type Graph, type SourceRange } from './parse';
import { BRACKETS, type Shape } from './shapes';
import { registeredStyle, type CustomStyles } from './styles';

/**
 * Canvas edits that change Mermaid text. Each edit replaces one small range, and is
 * accepted only if re-parsing shows exactly the requested change and nothing else.
 */
export type EditResult = { ok: true; text: string } | { ok: false; message: string };

const fail = (message: string): EditResult => ({ ok: false, message });
const EDIT_IN_SOURCE = 'Edit it in the Mermaid source instead.';

export function editNodeLabel(text: string, graph: Graph, id: string, title: string, subtitle: string): EditResult {
  const node = graph.nodes.find((n) => n.id === id);
  if (!node?.origin) return fail(`This label can't be changed from the canvas. ${EDIT_IN_SOURCE}`);
  const lines = toLines(`${title}\n${subtitle}`);
  if (lines.length === 0) return fail('A node needs a title.');
  const label = quote(lines);
  const { label: range, labelAt } = node.origin;
  const next = range ? splice(text, range, label) : splice(text, { start: labelAt, end: labelAt }, `[${label}]`);
  return verify(next, graph, (expected) => {
    const target = expected.nodes.find((n) => n.id === id)!;
    target.title = lines[0];
    target.subtitle = lines.slice(1).join('\n');
  });
}

export function editEdgeLabel(text: string, graph: Graph, id: string, label: string): EditResult {
  const edge = graph.edges.find((e) => e.id === id);
  if (!edge?.origin) return fail(`This label can't be changed from the canvas. ${EDIT_IN_SOURCE}`);
  const { link, label: range } = edge.origin;
  if (graph.edges.some((e) => e !== edge && e.origin?.link.start === link.start)) {
    return fail(`Several edges share this arrow, so its label belongs to all of them. ${EDIT_IN_SOURCE}`);
  }
  const lines = toLines(label);
  let next: string;
  if (lines.length === 0) {
    if (!range) return { ok: true, text };
    next = splice(text, link, withoutLabel(text, link, range));
  } else if (range) {
    next = splice(text, range, quote(lines));
  } else {
    const end = link.start + text.slice(link.start, link.end).trimEnd().length;
    next = splice(text, { start: end, end }, `|${quote(lines)}|`);
  }
  return verify(next, graph, (expected) => {
    expected.edges.find((e) => e.id === id)!.label = lines.join('\n');
  });
}

const CLOSING = /^\s*(?:\)\)\)|\)\)|\]\)|\)\]|\]\]|\}\}|[/\\]\]|[\])}])/;

/** Writes the brackets around the label again. */
export function editNodeShape(text: string, graph: Graph, id: string, shape: Shape): EditResult {
  const node = graph.nodes.find((n) => n.id === id);
  if (!node?.origin) return fail(`This shape can't be changed from the canvas. ${EDIT_IN_SOURCE}`);
  const { label: range, labelAt } = node.origin;
  const [open, close] = BRACKETS[shape];
  const written = range && text.slice(range.start, range.end);
  // Text without quotes could mean something else in other brackets.
  const label = written?.startsWith('"') ? written : quote(toLines(`${node.title}\n${node.subtitle}`));
  const closing = range ? (CLOSING.exec(text.slice(range.end))?.[0].length ?? 0) : 0;
  const next = splice(text, { start: labelAt, end: range ? range.end + closing : labelAt }, open + label + close);
  return verify(next, graph, (expected) => {
    expected.nodes.find((n) => n.id === id)!.shape = shape;
  });
}

export function editDirection(text: string, graph: Graph, direction: Direction): EditResult {
  const range = headerRange(text);
  const keyword = range && /^[\w-]+/.exec(text.slice(range.start, range.end))?.[0];
  if (!keyword) return fail(`The direction can't be changed from the canvas. ${EDIT_IN_SOURCE}`);
  return verify(splice(text, range, `${keyword} ${direction}`), graph, (expected) => {
    expected.direction = direction;
  });
}

export type ArrowHeads = 'none' | 'end' | 'both';
export type LineStyle = 'normal' | 'dotted' | 'thick';
const ARROWS: Record<LineStyle, Record<ArrowHeads, string>> = {
  normal: { none: '---', end: '-->', both: '<-->' },
  dotted: { none: '-.-', end: '-.->', both: '<-.->' },
  thick: { none: '===', end: '==>', both: '<==>' },
};

/** Writes the arrow again, with the same label and ID. */
export function editEdgeLine(text: string, graph: Graph, id: string, line: LineStyle, heads: ArrowHeads): EditResult {
  const edge = graph.edges.find((e) => e.id === id);
  if (!edge?.origin) return fail(`This arrow can't be changed from the canvas. ${EDIT_IN_SOURCE}`);
  const { link } = edge.origin;
  if (graph.edges.some((e) => e !== edge && e.origin?.link.start === link.start)) {
    return fail(`Several edges share this arrow, so its look belongs to all of them. ${EDIT_IN_SOURCE}`);
  }
  const [, start, end] = /^(\s*(?:[^\s@]+@)?).*?(\s*)$/s.exec(text.slice(link.start, link.end))!;
  const label = edge.label ? `|${quote(edge.label.split('\n'))}|` : '';
  return verify(splice(text, link, start + ARROWS[line][heads] + label + end), graph, (expected) => {
    const target = expected.edges.find((e) => e.id === id)!;
    target.stroke = line;
    target.arrowStart = heads === 'both';
    target.arrowEnd = heads !== 'none';
  });
}

/** Whether the style is set by a `class a foo` statement, which the canvas can't rewrite. */
export function isStyleLocked(graph: Graph, id: string, styles?: CustomStyles): boolean {
  const node = graph.nodes.find((n) => n.id === id);
  if (!node?.origin) return true;
  const current = registeredStyle(node, styles);
  return current !== undefined && !node.origin.inlineClasses.some((c) => c.name === current);
}

/** Sets a node's style, or removes it if `style` is undefined. */
export function editNodeStyle(
  text: string,
  graph: Graph,
  id: string,
  style: string | undefined,
  styles?: CustomStyles,
): EditResult {
  const node = graph.nodes.find((n) => n.id === id);
  if (!node?.origin || isStyleLocked(graph, id, styles)) {
    return fail(`This style is set by a separate statement. ${EDIT_IN_SOURCE}`);
  }
  const { inlineClasses, classAt } = node.origin;
  const current = registeredStyle(node, styles);
  const range = current
    ? inlineClasses.findLast((c) => c.name === current)!.range
    : inlineClasses.find((c) => c.range.end === classAt)?.range;
  if (!style && !current) return { ok: true, text };
  let next: string;
  if (!style) next = splice(text, { start: range!.start - 3, end: range!.end }, '');
  else if (range) next = splice(text, range, style);
  else next = splice(text, { start: classAt, end: classAt }, `:::${style}`);
  return verify(next, graph, (expected, actual) => {
    const target = expected.nodes.find((n) => n.id === id)!;
    const result = actual.nodes.find((n) => n.id === id);
    if (!result || registeredStyle(result, styles) !== style) return false;
    // The classes also decide the colors.
    target.classNames = result.classNames;
    target.look = result.look;
    return true;
  });
}

function verify(text: string, before: Graph, change: (expected: Graph, actual: Graph) => boolean | void): EditResult {
  const outcome = parseFlowchart(text);
  if (outcome.ok) {
    const expected = structuredClone(before);
    if (change(expected, outcome.graph) !== false && comparable(expected) === comparable(outcome.graph))
      return { ok: true, text };
  }
  return fail(`That change can't be made safely here. ${EDIT_IN_SOURCE}`);
}

/** Source ranges shift with every edit, so leave them out of the comparison. */
export function comparable(graph: Graph): string {
  return JSON.stringify(graph, (key, value) => (key === 'origin' ? undefined : value));
}

function splice(text: string, { start, end }: SourceRange, replacement: string): string {
  return text.slice(0, start) + replacement + text.slice(end);
}

export function toLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** Writes lines as a quoted label, encoding only what Mermaid would otherwise interpret. */
export function quote(lines: string[]): string {
  const encoded = lines.map((line) =>
    line
      .replace(/[#&](?=#?\w+;)/g, (c) => (c === '#' ? '#35;' : '#38;'))
      .replace(/"/g, '#quot;')
      .replace(/<(?=br\s*\/?>)/gi, '#lt;')
      .replace(/\\(?=n)/g, '#92;')
      .replace(/`/g, '#96;'),
  );
  return `"${encoded.join('<br/>')}"`;
}

/** `-->|x|` and `-- x -->` both become `-->`. */
function withoutLabel(text: string, link: SourceRange, label: SourceRange): string {
  const before = text.slice(link.start, label.start);
  const after = text.slice(label.end, link.end);
  if (before.trimEnd().endsWith('|')) return before.trimEnd().slice(0, -1) + after.trimStart().slice(1);
  const [, lead, arrow] = /^(\s*(?:\S+@)?)(\S*)\s*$/.exec(before) ?? ['', '', ''];
  const tail = after.trimStart();
  const start = /^[<xo]/.test(arrow) ? arrow[0] : '';
  return lead + start + (tail.startsWith('.') ? '-' : '') + tail;
}
