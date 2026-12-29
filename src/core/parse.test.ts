import { describe, expect, it } from 'vitest';
import { parseFlowchart, type Graph } from './parse';
import { SAMPLE } from './sample';

function parse(text: string): Graph {
  const outcome = parseFlowchart(text);
  if (!outcome.ok) throw new Error(outcome.errors[0].message);
  return outcome.graph;
}

describe('parseFlowchart', () => {
  it('parses the example', () => {
    const graph = parse(SAMPLE);
    expect(graph.direction).toBe('LR');
    expect(graph.nodes).toHaveLength(8);
    expect(graph.edges).toHaveLength(9);
    expect(graph.nodes[1]).toMatchObject({
      id: 'checkout',
      title: 'Checkout',
      subtitle: 'Adds the taxes and\na delivery date',
      classNames: ['orangeCard'],
    });
    expect(graph.edges.find((e) => e.id === 'payment->parcel#0')?.label).toBe('Number of gift boxes');
  });

  it.each(['flowchart LR\n a --> b\n b -->', 'flowchart LR\n a["x --> b', '', 'sequenceDiagram\n a->>b: hi'])(
    'reports errors instead of a partial graph: %j',
    (text) => expect(parseFlowchart(text).ok).toBe(false),
  );

  it('locates an error', () => {
    const outcome = parseFlowchart('flowchart LR\n a -->');
    expect(outcome).toMatchObject({ ok: false, errors: [{ line: 2, column: 7 }] });
  });

  it('always indexes edge IDs, and keeps explicit ones', () => {
    const graph = parse('flowchart LR\n a --> b\n a --> b\n a e1@--> c\n b --> a');
    expect(graph.edges.map((e) => e.id)).toEqual(['a->b#0', 'a->b#1', 'e1', 'b->a#0']);
  });

  it('reads line styles and arrows', () => {
    const graph = parse('flowchart LR\n a ==> b\n a -.-> b\n a --- b\n a <--> b\n a ~~~ b');
    expect(graph.edges.map((e) => [e.stroke, e.arrowStart, e.arrowEnd])).toEqual([
      ['thick', false, true],
      ['dotted', false, true],
      ['normal', false, false],
      ['normal', true, true],
      ['invisible', false, false],
    ]);
  });

  it('handles nested subgraphs and edges to them', () => {
    const graph = parse('flowchart TD\n subgraph S1[Outer]\n subgraph S2[Inner]\n a\n end\n b\n end\n S1 --> d');
    expect(graph.direction).toBe('TB');
    expect(graph.nodes.map((n) => [n.id, n.subgraphId])).toEqual([
      ['a', 'S2'],
      ['b', 'S1'],
      ['d', undefined],
    ]);
    expect(graph.subgraphs).toEqual([
      { id: 'S2', title: 'Inner', parentId: 'S1', nodeIds: ['a'] },
      { id: 'S1', title: 'Outer', parentId: undefined, nodeIds: ['b'] },
    ]);
  });

  it('treats an empty subgraph as a node', () => {
    const graph = parse('flowchart LR\n subgraph s[Empty]\n end\n s --> a');
    expect(graph.subgraphs).toEqual([]);
    expect(graph.nodes.find((n) => n.id === 's')?.title).toBe('Empty');
  });

  it('lists syntax that is kept but not drawn', () => {
    const text =
      'flowchart LR\n a((c)) --o b@{ shape: doc }\n classDef x fill:#f00\n style a fill:#fff\n linkStyle 0 stroke:red\n click a "https://x.y"';
    expect(parse(text).ignored.toSorted()).toEqual(['`click`', '`doc` shapes', 'circle and cross arrowheads']);
    expect(parse(SAMPLE).ignored).toEqual([]);
  });

  it.each([
    'sequenceDiagram\n a->>b: hi',
    'stateDiagram-v2\n [*] --> a',
    '---\ntitle: x\n---\npie\n "a": 1',
    'C4Context',
    'xychart-beta',
  ])('explains that other diagram types are not supported: %j', (text) => {
    const outcome = parseFlowchart(text);
    expect(outcome.ok ? '' : outcome.errors[0].message).toContain('only supports flowcharts');
  });

  it('decodes labels to plain text without interpreting HTML', () => {
    const graph = parse('flowchart LR\n a["say #quot;hi#quot;<BR>#9829; <b>x</b>\\nlast"]');
    expect(graph.nodes[0]).toMatchObject({ title: 'say "hi"', subtitle: '♥ <b>x</b>\nlast' });
  });
});
