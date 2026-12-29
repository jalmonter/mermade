import { describe, expect, it } from 'vitest';
import { dropTargets, startOfDrag } from './drop';
import { groupsAround, nodesInGroup, regroup, renameGroup, ungroup } from './groups';
import { parseFlowchart, type Graph } from './parse';
import { SAMPLE } from './sample';
import type { Rect } from './workspace';

const parse = (text: string): Graph => {
  const outcome = parseFlowchart(text);
  if (!outcome.ok) throw new Error(outcome.errors[0].message);
  return outcome.graph;
};
const textOf = (result: { ok: true; text: string } | { ok: false; message: string }) =>
  result.ok ? result.text : result.message;
const move = (text: string, ids: string[], to?: string) => textOf(regroup(text, parse(text), new Set(ids), to));
const group = (text: string, ids: string[]) => textOf(regroup(text, parse(text), new Set(ids), { id: 'group1', title: 'Group' }));
const rename = (text: string, id: string, title: string) => textOf(renameGroup(text, parse(text), id, title));
const open = (text: string, id: string) => textOf(ungroup(text, parse(text), id));

describe('grouping nodes', () => {
  it('moves the definitions, and leaves the arrows', () => {
    expect(group('flowchart LR\n  a["A"]\n  b["B"]:::hot\n  c\n  a --> b\n', ['a', 'b'])).toBe(
      'flowchart LR\n  c\n  a --> b\n  subgraph group1["Group"]\n    a["A"]\n    b["B"]:::hot\n  end\n',
    );
  });
  it('names nodes that are only defined in an arrow', () => {
    expect(group('flowchart LR\n  a["A"] --> b', ['a'])).toBe(
      'flowchart LR\n  a["A"] --> b\n  subgraph group1["Group"]\n    a\n  end',
    );
  });
  it('goes inside the group that all of them share', () => {
    const text = 'flowchart LR\n  subgraph s\n    a\n    b\n    c\n  end';
    expect(group(text, ['a', 'b'])).toBe(
      'flowchart LR\n  subgraph s\n    c\n    subgraph group1["Group"]\n      a\n      b\n    end\n  end',
    );
  });
  it('stays above a class that names its nodes, which Mermaid would ignore otherwise', () => {
    const text = 'flowchart LR\n  a\n  b\n  class a hot\n  classDef hot fill:#f00';
    const result = group(text, ['a']);
    expect(result).toBe('flowchart LR\n  b\n  subgraph group1["Group"]\n    a\n  end\n  class a hot\n  classDef hot fill:#f00');
    expect(parse(result).nodes.find((n) => n.id === 'a')?.classNames).toEqual(['hot']);
  });
});

describe('moving nodes between groups', () => {
  const TWO = 'flowchart LR\n  subgraph s\n    a["A"]\n    b\n  end\n  subgraph t\n    c\n  end';
  it('moves in, out and across', () => {
    expect(move(TWO, ['a'], 't')).toBe('flowchart LR\n  subgraph s\n    b\n  end\n  subgraph t\n    c\n    a["A"]\n  end');
    expect(move(TWO, ['a'])).toBe('flowchart LR\n  subgraph s\n    b\n  end\n  a["A"]\n  subgraph t\n    c\n  end');
    expect(move('flowchart LR\n  a["A"]\n  subgraph s\n  end\n  subgraph t\n    c\n  end', ['a'], 't')).toContain(
      'c\n    a["A"]',
    );
  });
  it('takes arrows out that would keep a node in, and renumbers linkStyle', () => {
    const text = 'flowchart LR\n  subgraph s\n    a --> b\n    b --> c\n  end\n  linkStyle 0 stroke:#f00';
    const result = regroup(text, parse(text), new Set(['a']), undefined);
    expect(textOf(result)).toBe('flowchart LR\n  subgraph s\n    b --> c\n  end\n  a --> b\n  linkStyle 1 stroke:#f00');
  });
  it('gives the new IDs of parallel arrows that changed places', () => {
    const text = 'flowchart LR\n  subgraph s\n    b -- one --> a\n    c\n  end\n  b -- two --> a';
    const result = regroup(text, parse(text), new Set(['a']), undefined);
    expect(result.ok && [...result.edgeIds]).toEqual([
      ['b->a#0', 'b->a#0'],
      ['b->a#1', 'b->a#1'],
    ]);
  });
  it('removes a group that is left empty, unless it has arrows', () => {
    expect(move(TWO, ['c'], 's')).toBe('flowchart LR\n  subgraph s\n    a["A"]\n    b\n    c\n  end\n');
    expect(move('flowchart LR\n  subgraph s\n    a\n  end\n  s --> b', ['a'])).toMatch(/Ungroup it instead/);
  });
});

describe('renaming groups', () => {
  it.each([
    ['s', 's["New"]'],
    ['s [Old]', 's["New"]'],
    ['s["Old; one"]', 's["New"]'],
    ['"s"', '"s"["New"]'],
    ['Old one', 'group1["New"]'],
    ['"Old one"', 'group1["New"]'],
  ])('%s', (header, expected) => {
    const text = (name: string) => `flowchart LR\n  subgraph ${name}\n    a\n  end`;
    const { id } = parse(text(header)).subgraphs[0];
    expect(rename(text(header), id, 'New')).toBe(text(expected));
  });
  it('escapes quotes, and needs a title', () => {
    const text = 'flowchart LR\n  subgraph s\n    a\n  end';
    expect(parse(rename(text, 's', 'A "b" ]')).subgraphs[0].title).toBe('A "b" ]');
    expect(rename(text, 's', '  ')).toMatch(/needs a title/);
  });
});

describe('ungrouping', () => {
  it('keeps what is inside, but not what was about the group', () => {
    const text =
      'flowchart LR\n  subgraph s\n    direction TB\n    a --> b\n    subgraph t\n      c\n    end\n  end\n  s --> d\n  style s fill:#f00';
    expect(open(text, 's')).toBe('flowchart LR\n  a --> b\n  subgraph t\n    c\n  end\n  d\n');
  });
  it('works when another group names the same node', () => {
    const text = 'flowchart LR\n  subgraph s\n    a\n    b\n  end\n  subgraph t\n    c --> a\n  end';
    const graph = parse(open(text, 's'));
    expect(graph.nodes.map((n) => [n.id, n.subgraphId]).sort()).toEqual([
      ['a', undefined],
      ['b', undefined],
      ['c', 't'],
    ]);
  });
});

it('works on every node and group of the example', () => {
  const graph = parse(SAMPLE);
  const ids = graph.subgraphs.map((s) => s.id);
  for (const node of graph.nodes) {
    expect(parse(group(SAMPLE, [node.id])).nodes.find((n) => n.id === node.id)?.subgraphId).toBe('group1');
    for (const to of [undefined, ...ids]) {
      expect(parse(move(SAMPLE, [node.id], to)).nodes.find((n) => n.id === node.id)?.subgraphId).toBe(to);
    }
  }
  for (const id of ids) {
    expect(parse(open(SAMPLE, id)).subgraphs).toHaveLength(ids.length - 1);
    expect(parse(rename(SAMPLE, id, 'New')).subgraphs.map((s) => s.title)).toContain('New');
  }
});

it('survives groups that name each other', () => {
  const graph = parse('flowchart LR\n  subgraph s\n    a\n    t\n  end\n  subgraph t\n    b\n    s\n  end');
  expect(groupsAround(graph, 'a').length).toBeLessThanOrEqual(2);
  expect(nodesInGroup(graph, 's')).toContain('a');
});

describe('dropping cards', () => {
  const graph = parse('flowchart LR\n subgraph p\n  subgraph s\n   a\n   b\n  end\n  c\n end\n d');
  const at = (x: number, y = 0): Rect => ({ x, y, width: 100, height: 40 });
  // Without the padding, `s` is 0 to 300, `p` also has 500 to 600, and `d` is outside.
  const rects = new Map([
    ['a', at(0)],
    ['b', at(200)],
    ['c', at(500)],
    ['d', at(900)],
  ]);
  const drop = (moves: Record<string, Rect>, start = rects) =>
    Object.fromEntries(
      dropTargets(graph, startOfDrag(graph, start, Object.keys(moves)), new Map([...start, ...Object.entries(moves)])),
    );

  it('stays in the group until it is completely outside', () => {
    expect(drop({ b: at(300) })).toEqual({});
    expect(drop({ b: at(350) })).toEqual({ b: 'p' });
    expect(drop({ b: at(200, 300) })).toEqual({ b: undefined });
  });
  it('enters the innermost group under its center', () => {
    expect(drop({ d: at(100) })).toEqual({ d: 's' });
    expect(drop({ d: at(400) })).toEqual({ d: 'p' });
    expect(drop({ d: at(620) })).toEqual({});
    expect(drop({ c: at(100) })).toEqual({ c: 's' });
  });
  it('moves a group along when all its cards are dragged', () => {
    expect(drop({ a: at(0, 400), b: at(200, 400) })).toEqual({});
  });
  it('ignores a group that the card was already on top of', () => {
    expect(drop({ d: at(110) }, new Map([...rects, ['d', at(100)]]))).toEqual({});
  });
});
