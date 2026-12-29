import { describe, expect, it } from 'vitest';
import { highlightFlowchart, highlightJson, type Token } from './highlight';
import { parseFlowchart } from './parse';
import { sampleWorkspace } from './sample';

const show = (text: string, tokens: Token[]) => tokens.map((t) => `${t.type}:${text.slice(t.from, t.to)}`);
const flow = (text: string) => show(text, highlightFlowchart(text));

describe('flowcharts', () => {
  it.each([
    ['flowchart LR', ['keyword:flowchart', 'value:LR']],
    ['graph TD; a-->b', ['keyword:graph', 'value:TD', 'name:a', 'arrow:-->', 'name:b']],
    ['%% mermade: chat-flow', ['comment:%% mermade: chat-flow']],
    ['a["Hi [you]"]:::card', ['name:a', 'string:"Hi [you]"', 'style:card']],
    ['a(((x))) & b[(Data base)]', ['name:a', 'string:x', 'name:b', 'string:Data base']],
    ['a[/Shopping cart/] --> b{{Go?}}', ['name:a', 'string:Shopping cart', 'arrow:-->', 'name:b', 'string:Go?']],
    ['a -->|yes, 1| b', ['name:a', 'arrow:-->', 'arrow:|', 'string:yes, 1', 'arrow:|', 'name:b']],
    ['a -- some text --> b', ['name:a', 'arrow:--', 'string:some text', 'arrow:-->', 'name:b']],
    ['a -. "maybe" .-> b', ['name:a', 'arrow:-.', 'string:"maybe"', 'arrow:.->', 'name:b']],
    ['a == so ==> b', ['name:a', 'arrow:==', 'string:so', 'arrow:==>', 'name:b']],
    ['a-.->b ==> c ~~~ d', ['name:a', 'arrow:-.->', 'name:b', 'arrow:==>', 'name:c', 'arrow:~~~', 'name:d']],
    ['x-->o', ['name:x', 'arrow:-->', 'name:o']],
    ['a o--o b x--x c', ['name:a', 'arrow:o--o', 'name:b', 'arrow:x--x', 'name:c']],
    ['my-node.v2 <--> größe', ['name:my-node.v2', 'arrow:<-->', 'name:größe']],
    ['a e1@--> b', ['name:a', 'name:e1', 'arrow:-->', 'name:b']],
    ['a@{ shape: circle, label: "Hi" }', ['name:a', 'property:shape', 'value:circle', 'property:label', 'string:"Hi"']],
    ['subgraph shop [Store front]', ['keyword:subgraph', 'name:shop', 'string:Store front']],
    ['subgraph Store front\nend', ['keyword:subgraph', 'string:Store front', 'keyword:end']],
    ['endpoint --> style2', ['name:endpoint', 'arrow:-->', 'name:style2']],
    ['class a,b done', ['keyword:class', 'name:a,b', 'style:done']],
    ['linkStyle 0,1 stroke:red', ['keyword:linkStyle', 'value:0,1', 'property:stroke', 'value:red']],
    ['click a href "https://x.y"', ['keyword:click', 'name:a', 'keyword:href', 'string:"https://x.y"']],
    [
      'classDef hot fill:#f00,stroke:rgb(1, 2, 3)',
      ['keyword:classDef', 'style:hot', 'property:fill', 'value:#f00', 'property:stroke', 'value:rgb(1, 2, 3)'],
    ],
    ['---\ntitle: Hi\n---\ngraph LR', ['comment:---', 'property:title', 'value:Hi', 'comment:---', 'keyword:graph', 'value:LR']],
  ])('%s', (text, expected) => expect(flow(text)).toEqual(expected));

  it('agrees with the parser about where labels are', () => {
    const more =
      'flowchart TD\n a([One]) --> b{Two or 2?}\n b -->|yes| c((Three))\n b -- not yet --> d["Four<br/>lines"]\n' +
      ' subgraph g [Group]\n  e[(Five)] -.-> f>Six]\n end\n';
    for (const text of [sampleWorkspace().mermaid, more]) {
      const result = parseFlowchart(text);
      if (!result.ok) throw new Error(result.errors[0].message);
      const strings = highlightFlowchart(text).filter((t) => t.type === 'string');
      const labels = [...result.graph.nodes, ...result.graph.edges].flatMap(({ origin }) => origin?.label ?? []);
      expect(labels.length).toBeGreaterThan(5);
      const uncolored = labels.filter(({ start, end }) => !strings.some((s) => s.from <= start + 1 && s.to >= end - 1));
      expect(uncolored.map((r) => text.slice(r.start, r.end))).toEqual([]);
    }
  });
});

it('colors JSON', () => {
  const text = '{ "a\\"b": [1.5, -2, true, "x:"], "c": nul';
  expect(show(text, highlightJson(text))).toEqual([
    'property:"a\\"b"',
    'value:1.5',
    'value:-2',
    'value:true',
    'string:"x:"',
    'property:"c"',
  ]);
});

it('copes with unfinished text, and stays fast', () => {
  const pieces = [
    'a[',
    '"',
    '--',
    '-.',
    '|',
    '%%{',
    '@{',
    '\n',
    '---\n',
    ':::',
    'classDef x fill:',
    '{{',
    'subgraph ',
    '\\',
    '==',
    ' x',
    '((',
  ];
  for (let i = 0; i < 2000; i++) {
    const text = Array.from({ length: 8 }, (_, j) => pieces[(i * 7 + j * j * (i % 13) + j) % pieces.length]).join('');
    for (const tokens of [highlightFlowchart(text), highlightJson(text)]) {
      tokens.forEach((t, k) => expect(t.from < t.to && t.from >= (tokens[k - 1]?.to ?? 0) && t.to <= text.length).toBe(true));
    }
  }
  const start = performance.now();
  for (const bad of ['a -- ', '"', '[', '--', 'a-', '%%{', '= ', '- -.']) highlightFlowchart(bad.repeat(5000));
  expect(performance.now() - start).toBeLessThan(2000);
});
