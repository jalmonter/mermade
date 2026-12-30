import { describe, expect, it } from 'vitest';
import { addEdge, addNode, freeId, reconnect, remove } from './build';
import { parseFlowchart, type Graph } from './parse';
import type { Shape } from './shapes';
import { SAMPLE } from './sample';
import { editEdgeLine } from './writeback';

function parse(text: string): Graph {
  const outcome = parseFlowchart(text);
  if (!outcome.ok) throw new Error(outcome.errors[0].message);
  return outcome.graph;
}
const textOf = (result: { ok: true; text: string } | { ok: false; message: string }) =>
  result.ok ? result.text : result.message;
const del = (text: string, nodes: string[], edges: string[] = []) =>
  textOf(remove(text, parse(text), new Set(nodes), new Set(edges)));

describe('adding', () => {
  const SHAPES: Shape[] =
    'rect round stadium subroutine cylinder circle doublecircle flag diamond hexagon lean-right lean-left trapezoid inv-trapezoid'.split(
      ' ',
    ) as Shape[];
  it.each(SHAPES)('writes a %s', (shape) => {
    const text = textOf(addNode('flowchart LR\n', parse('flowchart LR'), { id: 'a1', label: 'Say "hi"\n[x]', shape }));
    expect(parse(text).nodes).toMatchObject([{ id: 'a1', title: 'Say "hi"', subtitle: '[x]', shape }]);
  });

  it('goes at the end, in the same style as the text around it', () => {
    const add = (text: string, from?: string) =>
      textOf(addNode(text, parse(text), { id: 'n1', label: 'N', style: 'plainCard' }, from));
    expect(add('flowchart LR')).toBe('flowchart LR\n  n1["N"]:::plainCard');
    expect(add('flowchart LR\n\ta --> b\n\n', 'a')).toBe('flowchart LR\n\ta --> b\n\tn1["N"]:::plainCard\n\ta --> n1\n\n');
    expect(add('flowchart LR\n subgraph s\n    a\n end\n %% last')).toBe(
      'flowchart LR\n subgraph s\n    a\n end\n %% last\n n1["N"]:::plainCard',
    );
    expect(add('flowchart LR\r\n  a\r\n')).toBe('flowchart LR\r\n  a\r\n  n1["N"]:::plainCard\r\n');
  });

  it('keeps the look of what was there', () => {
    const text = 'flowchart LR\n classDef default fill:#f00\n linkStyle default stroke:#0f0\n a --> b';
    expect(addNode(text, parse(text), { id: 'n1', label: 'N' }, 'b').ok).toBe(true);
    expect(textOf(addEdge(text, parse(text), 'b', 'a'))).toBe(`${text}\n b --> a`);
    expect(addEdge(text, parse(text), 'a', 'a').ok).toBe(true);
  });

  it('refuses names that are taken, and finds free ones', () => {
    const graph = parse('flowchart LR\n card1 --> x\n subgraph CARD2\n y\n end');
    expect(freeId(graph, 'card')).toBe('card3');
    expect(addNode('flowchart LR\n a', parse('flowchart LR\n a'), { id: 'a', label: 'N' }).ok).toBe(false);
  });
});

describe('removing nodes', () => {
  it.each([
    ['alone on a line', 'flowchart LR\n  a["A"]\n  b\n', ['a'], 'flowchart LR\n  b\n'],
    ['at the end of an arrow', 'flowchart LR\n  a["A"] --> b["B"]', ['b'], 'flowchart LR\n  a["A"]'],
    ['in the middle of a chain', 'flowchart LR\n  a["A"] --> b --> c["C"]\n  d', ['b'], 'flowchart LR\n  a["A"]\n  c["C"]\n  d'],
    ['in a group', 'flowchart LR\n  a & b -- "hi" --> c & d', ['a', 'd'], 'flowchart LR\n  b -- "hi" --> c'],
    ['next to a semicolon', 'flowchart LR\n  a --> b; c', ['c'], 'flowchart LR\n  a --> b; '],
    [
      'with a style',
      'flowchart LR\n  a --> b\n  style a fill:#f00\n  click a "x"\n  class a,b hot\n  classDef hot fill:#fff',
      ['a'],
      'flowchart LR\n  b\n  class b hot\n  classDef hot fill:#fff',
    ],
    ['with other names in its label', 'flowchart LR\n  a["a --> b"] --> b["a"]', ['a'], 'flowchart LR\n  b["a"]'],
    ['everything', 'flowchart LR\n  a --> b', ['a', 'b'], 'flowchart LR\n'],
  ])('%s', (_, text, ids, expected) => {
    expect(del(text, ids)).toBe(expected);
  });

  it('drops leftover names only if they are written elsewhere', () => {
    expect(del('flowchart LR\n  a["A"]\n  c["C"]\n  a --> b --> c', ['b'])).toBe('flowchart LR\n  a["A"]\n  c["C"]\n');
    // Here the name is what puts `a` in the subgraph.
    const text = 'flowchart LR\n  a["A"]\n  subgraph s\n    a --> b\n  end';
    expect(del(text, ['b'])).toBe('flowchart LR\n  a["A"]\n  subgraph s\n    a\n  end');
  });

  it('renumbers linkStyle', () => {
    const text = 'flowchart LR\n  a --> b\n  b --> c\n  c --> d\n  linkStyle 0 stroke:#f00\n  linkStyle 1,2 stroke:#0f0';
    expect(del(text, ['a'])).toBe('flowchart LR\n  b --> c\n  c --> d\n  linkStyle 0,1 stroke:#0f0');
  });

  it('removes a subgraph that would be empty, and its arrows', () => {
    const text = 'flowchart LR\n  x --> s\n  subgraph s [S]\n    subgraph t\n      a\n    end\n  end\n  y';
    expect(del(text, ['a'])).toBe('flowchart LR\n  x\n  y');
    expect(del('flowchart LR\n  subgraph s\n    a\n    b\n  end', ['a'])).toBe('flowchart LR\n  subgraph s\n    b\n  end');
  });

  it('works on every node and edge of the example', () => {
    const graph = parse(SAMPLE);
    for (const { id } of graph.nodes) {
      const left = parse(del(SAMPLE, [id]));
      expect(left.nodes.map((n) => n.id).sort()).toEqual(
        graph.nodes
          .map((n) => n.id)
          .filter((n) => n !== id)
          .sort(),
      );
    }
    for (const { id } of graph.edges) expect(parse(del(SAMPLE, [], [id])).edges).toHaveLength(graph.edges.length - 1);
    expect(del(SAMPLE, [], ['new_order->checkout#0'])).toBe(SAMPLE.replace('  new_order --> checkout\n', ''));
  });
});

describe('removing arrows', () => {
  it('splits a chain, and keeps the nodes', () => {
    expect(del('flowchart LR\n  a --> b --> c', [], ['a->b#0'])).toBe('flowchart LR\n  a\n  b --> c');
    expect(del('flowchart LR\n  a --> b', [], ['a->b#0'])).toBe('flowchart LR\n  a\n  b');
  });
  it('gives the new IDs of parallel arrows', () => {
    const text = 'flowchart LR\n  a --> b\n  a -- two --> b\n  a -- three --> b';
    const result = remove(text, parse(text), new Set(), new Set(['a->b#1']));
    expect(result).toMatchObject({ ok: true, text: 'flowchart LR\n  a --> b\n  a -- three --> b' });
    expect(result.ok && [...result.edgeIds]).toEqual([
      ['a->b#0', 'a->b#0'],
      ['a->b#2', 'a->b#1'],
    ]);
  });
  it('refuses one of several edges that share an arrow, unless all go', () => {
    const text = 'flowchart LR\n  a & b --> c';
    expect(del(text, [], ['a->c#0'])).toMatch(/Several arrows/);
    expect(parse(del(text, [], ['a->c#0', 'b->c#0']))).toMatchObject({ edges: [], nodes: [{}, {}, {}] });
  });
});

describe('arrow looks', () => {
  const line = (text: string, id: string, ...look: [Parameters<typeof editEdgeLine>[3], Parameters<typeof editEdgeLine>[4]]) =>
    textOf(editEdgeLine(text, parse(text), id, ...look));
  it.each(['a --> b', 'a-->b', 'a -- "x y" --> b', 'a -.->|"x y"| b', 'a <==> b --> c', 'a e1@---> b'])('rewrites %j', (body) => {
    const text = `flowchart LR\n ${body}\n linkStyle 0 stroke:#f00`;
    const [first] = parse(text).edges;
    for (const stroke of ['normal', 'dotted', 'thick'] as const) {
      for (const heads of ['none', 'end', 'both'] as const) {
        const [edge, ...rest] = parse(line(text, first.id, stroke, heads)).edges;
        expect(edge).toMatchObject({
          id: first.id,
          label: first.label,
          stroke,
          arrowStart: heads === 'both',
          arrowEnd: heads !== 'none',
        });
        expect(rest).toHaveLength(parse(text).edges.length - 1);
      }
    }
    expect(line('flowchart LR\n a -- hi --> b', 'a->b#0', 'dotted', 'none')).toBe('flowchart LR\n a -.-|"hi"| b');
  });
  it('refuses shared arrows', () => {
    expect(line('flowchart LR\n a & b --> c', 'a->c#0', 'thick', 'end')).toMatch(/share this arrow/);
  });
});

describe('moving an arrow', () => {
  const move = (text: string, id: string, end: 'source' | 'target', to: string) =>
    textOf(reconnect(text, parse(text), id, end, to));
  it.each([
    ['its end', 'a --> b\n  c', 'a->b#0', 'target', 'c', 'a --> c\n  b\n  c'],
    ['its start', 'a & b\n  a -->|hi| c', 'a->c#0', 'source', 'b', 'a & b\n  b -->|hi| c'],
    ['with labels on its cards', 'a["A"] -- hi --> b["B"]\n  c', 'a->b#0', 'target', 'c', 'a["A"] -- hi --> c\n  b["B"]\n  c'],
    ['at the start of a chain', 'a --> b --> c\n  d', 'a->b#0', 'target', 'd', 'a --> d\n  b --> c\n  d'],
    ['at the end of a chain', 'a --> b --> c\n  d', 'b->c#0', 'source', 'd', 'a --> b\n  d --> c\n  d'],
    ['to the same card', 'a --> b', 'a->b#0', 'target', 'a', 'a --> a\n  b'],
  ] as const)('%s', (_, text, id, end, to, expected) => {
    expect(move(`flowchart LR\n  ${text}`, id, end, to)).toBe(`flowchart LR\n  ${expected}`);
  });

  it('keeps cards in their groups, and styles on their arrows', () => {
    const text = 'flowchart LR\n subgraph g\n  a --> b\n end\n b --> c\n linkStyle 0 stroke:#f00\n linkStyle 1 stroke:#0f0\n';
    const result = reconnect(text, parse(text), 'a->b#0', 'target', 'c');
    if (!result.ok) throw new Error(result.message);
    const graph = parse(result.text);
    expect(graph.subgraphs[0].nodeIds.toSorted()).toEqual(['a', 'b']);
    expect(graph.edges.map((e) => [e.id, e.look?.stroke])).toEqual([
      ['a->c#0', '#f00'],
      ['b->c#0', '#0f0'],
    ]);
    expect(result.edgeIds.get('a->b#0')).toBe('a->c#0');
  });

  it('refuses one that stands for several', () => {
    const text = 'flowchart LR\n a & b --> c\n d';
    expect(move(text, 'a->c#0', 'target', 'd')).toMatch(/written as one/);
  });
});
