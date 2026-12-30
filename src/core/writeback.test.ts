import { describe, expect, it } from 'vitest';
import { parseFlowchart, type Graph } from './parse';
import { SAMPLE } from './sample';
import { BRACKETS, type Shape } from './shapes';
import { STYLES } from './styles';
import { editEdgeLabel, editNodeLabel, editNodeShape, editNodeStyle, isStyleLocked, type EditResult } from './writeback';

function parse(text: string): Graph {
  const outcome = parseFlowchart(text);
  if (!outcome.ok) throw new Error(outcome.errors[0].message);
  return outcome.graph;
}
function textOf(result: EditResult): string {
  if (!result.ok) throw new Error(result.message);
  return result.text;
}
const label = (text: string, id: string, title: string, subtitle = '') =>
  textOf(editNodeLabel(text, parse(text), id, title, subtitle));
const edgeLabel = (text: string, id: string, value: string) => textOf(editEdgeLabel(text, parse(text), id, value));
const style = (text: string, id: string, name: (typeof STYLES)[number]) => textOf(editNodeStyle(text, parse(text), id, name));

describe('node labels', () => {
  it('replaces only the label', () => {
    const text = '%% keep me\nflowchart LR\n   a["Old"]:::mainCard   -->  b\n  %% and me\n classDef x fill:#f00';
    expect(label(text, 'a', 'New', 'line 2\nline 3')).toBe(text.replace('Old', 'New<br/>line 2<br/>line 3'));
  });
  it('adds a label to a bare node', () => {
    expect(label('flowchart LR\n a:::mainCard --> b', 'a', 'Hi')).toBe('flowchart LR\n a["Hi"]:::mainCard --> b');
  });
  it('quotes unquoted labels and keeps shapes', () => {
    expect(label('flowchart LR\n a(Old)', 'a', 'New (1)')).toBe('flowchart LR\n a("New (1)")');
  });
  it('edits the label that takes effect when there are several', () => {
    expect(label('flowchart LR\n a[one]\n a[two]', 'a', 'x')).toBe('flowchart LR\n a[one]\n a["x"]');
  });
  it.each([
    'say "hi"',
    '100% & more',
    '&amp; #35; #quot;',
    'a <br/> b <b>c</b>',
    'C:\\new',
    '`code`',
    'x --> y',
    '%% no',
    ']"',
    '日本 ♥',
    'end',
    ';',
  ])('round-trips %j', (value) => {
    const node = parse(label('flowchart LR\n a["x"] --> b', 'a', value, value)).nodes[0];
    expect([node.title, node.subtitle]).toEqual([value, value]);
  });
  it('refuses an empty title, and labels given through metadata', () => {
    const text = 'flowchart LR\n a@{ shape: rect, label: "meta" }';
    expect(editNodeLabel(text, parse(text), 'a', ' ', '').ok).toBe(false);
    expect(editNodeLabel(text, parse(text), 'a', 'New', '').ok).toBe(false);
  });
  it('refuses to edit an empty subgraph drawn as a node', () => {
    const text = 'flowchart LR\n subgraph s\n end\n s --> a';
    expect(editNodeLabel(text, parse(text), 's', 'New', '').ok).toBe(false);
  });
});

describe('edge labels', () => {
  it.each([
    ['a --> b', 'a -->|"x"| b'],
    ['a-->b', 'a-->|"x"|b'],
    ['a e1@==> b', 'a e1@==>|"x"| b'],
    ['a -->|old| b', 'a -->|"x"| b'],
    ['a -- old --> b', 'a -- "x" --> b'],
  ])('sets the label of %s', (before, after) => {
    const text = `flowchart LR\n ${before}`;
    expect(edgeLabel(text, parse(text).edges[0].id, 'x')).toBe(`flowchart LR\n ${after}`);
  });
  it.each([
    ['a -->|old| b', 'a --> b'],
    ['a -- old --> b', 'a --> b'],
    ['a -. old .-> b', 'a -.-> b'],
    ['a == "old" ==> b', 'a ==> b'],
    ['a <-- old --> b', 'a <--> b'],
    ['a e1@-- old --> b', 'a e1@--> b'],
  ])('removes the label of %s', (before, after) => {
    const text = `flowchart LR\n ${before}`;
    expect(edgeLabel(text, parse(text).edges[0].id, '')).toBe(`flowchart LR\n ${after}`);
  });
  it('refuses when several edges share the arrow', () => {
    const text = 'flowchart LR\n a & b --> c';
    expect(editEdgeLabel(text, parse(text), 'a->c#0', 'x')).toMatchObject({
      ok: false,
      message: expect.stringContaining('share'),
    });
  });
  it('edits the right edge in a chain', () => {
    expect(edgeLabel('flowchart LR\n a --> b --> c', 'b->c#0', 'x')).toBe('flowchart LR\n a --> b -->|"x"| c');
  });
});

describe('node styles', () => {
  it('replaces the class, or adds one', () => {
    expect(style('flowchart LR\n a["x:::plainCard"]:::plainCard --> b', 'a', 'accentCard')).toBe(
      'flowchart LR\n a["x:::plainCard"]:::accentCard --> b',
    );
    expect(style('flowchart LR\n a["x"] --> b', 'a', 'accentCard')).toBe('flowchart LR\n a["x"]:::accentCard --> b');
    expect(style('flowchart LR\n a --> b', 'b', 'mainCard')).toBe('flowchart LR\n a --> b:::mainCard');
  });
  it('is locked when set by a class statement', () => {
    const text = 'flowchart LR\n a --> b\n class a mainCard';
    expect(isStyleLocked(parse(text), 'a')).toBe(true);
    expect(isStyleLocked(parse(text), 'b')).toBe(false);
    expect(editNodeStyle(text, parse(text), 'a', 'plainCard').ok).toBe(false);
  });
});

it('can edit everything in the sample diagram', () => {
  const graph = parse(SAMPLE);
  for (const n of graph.nodes) {
    for (const s of STYLES) expect(editNodeStyle(SAMPLE, graph, n.id, s).ok).toBe(true);
    expect(editNodeLabel(SAMPLE, graph, n.id, 'T', 'S').ok).toBe(true);
  }
  for (const e of graph.edges) {
    expect(editEdgeLabel(SAMPLE, graph, e.id, 'L').ok).toBe(true);
    expect(editEdgeLabel(SAMPLE, graph, e.id, '').ok).toBe(true);
  }
});

describe('shapes', () => {
  const shapes = Object.keys(BRACKETS) as Shape[];
  const change = (text: string, id: string, shape: Shape) => textOf(editNodeShape(text, parse(text), id, shape));
  it.each(shapes)('changes a %s to every other one', (from) => {
    const text = change('flowchart LR\n  a["Say (hi)<br/>[x]"]:::hot --> b', 'a', from);
    for (const to of shapes) {
      const [node] = parse(change(text, 'a', to)).nodes;
      expect(node).toMatchObject({ shape: to, title: 'Say (hi)', subtitle: '[x]', classNames: ['hot'] });
    }
  });

  it('changes only the brackets, and quotes text that had none', () => {
    expect(change('flowchart LR\n  a[ Hi / you ] --> b', 'a', 'lean-right')).toBe('flowchart LR\n  a[/"Hi / you"/] --> b');
    expect(change('flowchart LR\n  a --> b', 'b', 'diamond')).toBe('flowchart LR\n  a --> b{"b"}');
  });

  it('leaves the other way of writing shapes alone', () => {
    const text = 'flowchart LR\n  a@{ shape: diamond, label: "A" }';
    expect(editNodeShape(text, parse(text), 'a', 'rect').ok).toBe(false);
  });
});
