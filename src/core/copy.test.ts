import { describe, expect, it } from 'vitest';
import { addClip, copyCards, readClip, type Clip } from './copy';
import { parseFlowchart, type Graph } from './parse';
import { newLayout, type Layout } from './workspace';

function parse(text: string): Graph {
  const outcome = parseFlowchart(text);
  if (!outcome.ok) throw new Error(outcome.errors[0].message);
  return outcome.graph;
}
const copy = (text: string, ids: string[], group?: string, layout: Layout = newLayout()) =>
  copyCards(text, parse(text), layout, new Set(ids), group);
const paste = (text: string, clip: Clip) => {
  const read = readClip(clip);
  if (!read) return 'nothing';
  const result = addClip(text, parse(text), read);
  return result.ok ? result.text : result.message;
};

describe('copying', () => {
  it('writes the cards and the arrows between them, as they were written', () => {
    const text = 'flowchart TD\n  a["A"]:::hot -->|yes| b(B) & c\n  b e1@-. no .-> a\n  c --> d{{D}}';
    expect(copy(text, ['a', 'b']).text).toBe('flowchart TB\n  a["A"]:::hot\n  b(B)\n  a -->|yes| b\n  b -. no .-> a\n');
  });

  it('keeps names that were only names', () => {
    expect(copy('flowchart LR\n  shop --> bank', ['shop']).text).toBe('flowchart LR\n  shop["shop"]\n');
  });

  it('brings the colors along', () => {
    const text =
      'flowchart LR\n  a[A]:::hot\n  b[B]\n  style b fill:#0f0\n  class b,a cold\n  classDef hot fill:#f00\n  classDef cold color:#00f\n  classDef unused fill:#fff';
    const { nodes } = parse(copy(text, ['a', 'b']).text);
    expect(nodes.map((n) => n.look)).toEqual(parse(text).nodes.map((n) => n.look));
    expect(copy(text, ['a']).text).not.toContain('unused');
  });

  it('takes a group only if it was meant', () => {
    const text = 'flowchart LR\n  subgraph g["My group"]\n    a\n    b\n  end\n  c';
    expect(copy(text, ['a', 'b']).text).not.toContain('subgraph');
    expect(copy(text, ['a', 'b', 'c']).text).toContain('subgraph g["My group"]');
    expect(copy(text, ['a', 'b'], 'g').text).toBe('flowchart LR\n  subgraph g["My group"]\n    a["a"]\n    b["b"]\n  end\n');
  });
});

describe('pasting', () => {
  const text = 'flowchart LR\n  card1["One"]:::orangeCard --> shop["Shop"]\n';
  it('gives copies their own names', () => {
    expect(paste(text, copy(text, ['card1', 'shop']))).toBe(
      `${text}  card2["One"]:::orangeCard\n  shop2["Shop"]\n  card2 --> shop2\n`,
    );
  });

  it('keeps names that are free', () => {
    expect(paste('flowchart LR\n  x\n', copy(text, ['shop']))).toBe('flowchart LR\n  x\n  shop["Shop"]\n');
  });

  it('copies groups in groups', () => {
    const nested =
      'flowchart LR\n  subgraph out [Out]\n    a --> b\n    subgraph My group\n      b\n    end\n  end\n  a --> out\n';
    const graph = parse(paste(nested, copy(nested, ['a', 'b'], 'out')));
    expect(graph.subgraphs.map((s) => [s.title, s.parentId, s.nodeIds])).toHaveLength(4);
    expect(graph.nodes.map((n) => n.id).sort()).toEqual(['a', 'a2', 'b', 'b2']);
    expect(graph.nodes.find((n) => n.id === 'b2')!.subgraphId).toBe('group1');
    expect(graph.edges.map((e) => e.id)).toContain('a2->out2#0');
  });

  it('defines classes once', () => {
    const hot = 'flowchart LR\n  a[A]:::hot\n  classDef hot fill:#f00\n';
    expect(paste(hot, copy(hot, ['a']))).toBe(`${hot}  a2[A]:::hot\n`);
    expect(paste('flowchart LR\n', copy(hot, ['a']))).toContain('classDef hot fill:#f00');
  });

  it('leaves the numbers of other arrows alone', () => {
    const styled = 'flowchart LR\n  a --> b\n  linkStyle 0 stroke:#f00\n';
    const { edges } = parse(paste(styled, copy(styled, ['a', 'b'])));
    expect(edges.map((e) => e.look?.stroke)).toEqual(['#f00', undefined]);
  });

  it('takes text from elsewhere, and nothing that is not a flowchart', () => {
    expect(paste('flowchart LR\n', { text: '```mermaid\nflowchart TD\n  x{Why?} --> y\n```\n' })).toBe(
      'flowchart LR\n  x{Why?}\n  y["y"]\n  x --> y\n',
    );
    for (const other of ['hello', '', 'sequenceDiagram\n A->>B: hi', 'flowchart LR'])
      expect(readClip({ text: other })).toBeUndefined();
    expect(readClip({ text, extra: '{"layout":{"nodes":7}}' })?.layout).toBeUndefined();
  });
});
