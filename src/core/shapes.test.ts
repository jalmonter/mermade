import { describe, expect, it } from 'vitest';
import { parseFlowchart, type Graph } from './parse';
import { readLook } from './shapes';
import { nodeAppearance, type CustomStyles } from './styles';
import { THEMES } from './themes';
import { editNodeLabel, editNodeStyle } from './writeback';

function graphOf(source: string): Graph {
  const outcome = parseFlowchart(source);
  if (!outcome.ok) throw new Error(outcome.errors[0].message);
  return outcome.graph;
}
const node = (graph: Graph, id: string) => graph.nodes.find((n) => n.id === id)!;

describe('shapes', () => {
  it.each([
    ['a', 'rect'],
    ['a[x]', 'rect'],
    ['a(x)', 'round'],
    ['a([x])', 'stadium'],
    ['a[[x]]', 'subroutine'],
    ['a[(x)]', 'cylinder'],
    ['a((x))', 'circle'],
    ['a(((x)))', 'doublecircle'],
    ['a>x]', 'flag'],
    ['a{x}', 'diamond'],
    ['a{{x}}', 'hexagon'],
    ['a[/x/]', 'lean-right'],
    ['a[\\x\\]', 'lean-left'],
    ['a[/x\\]', 'trapezoid'],
    ['a[\\x/]', 'inv-trapezoid'],
    ['a@{ shape: decision, label: "x" }', 'diamond'],
  ])('reads %s as %s', (code, shape) => {
    const graph = graphOf(`flowchart LR\n ${code}`);
    expect(node(graph, 'a').shape).toBe(shape);
    expect(graph.ignored).toEqual([]);
  });

  it('draws unknown shapes as rectangles, and says so', () => {
    const graph = graphOf('flowchart LR\n a@{ shape: doc, label: "x" }');
    expect(node(graph, 'a').shape).toBe('rect');
    expect(graph.ignored).toEqual(['`doc` shapes']);
  });

  it('survives label edits', () => {
    const source = 'flowchart LR\n a{Ok?} --> b';
    const result = editNodeLabel(source, graphOf(source), 'a', 'Sure?', '');
    expect(result).toEqual({ ok: true, text: 'flowchart LR\n a{"Sure?"} --> b' });
  });
});

describe('colors', () => {
  it('combines classDef, class, and style in Mermaid’s order', () => {
    const graph = graphOf(`flowchart LR
      a:::hot --> b --> c --> d
      class b hot
      class b cool
      style b stroke:#123456
      classDef hot fill:#f96,stroke:#333,stroke-width:4px,color:#fff,stroke-dasharray: 5 5
      classDef cool fill:lightblue
      classDef default fill:#eee`);
    expect(node(graph, 'a').look).toEqual({ fill: '#f96', stroke: '#333', strokeWidth: 4, color: '#fff', isDashed: true });
    expect(node(graph, 'b').look).toMatchObject({ fill: 'lightblue', stroke: '#123456', color: '#fff' });
    expect(node(graph, 'd').look).toEqual({ fill: '#eee' });
  });

  it('reads arrow and subgraph colors', () => {
    const graph = graphOf(`flowchart LR
      subgraph s
        a --> b
      end
      b --> s
      style s fill:#ff0000
      linkStyle default stroke:#00ff00,stroke-width:3px
      linkStyle 1 stroke:red`);
    expect(graph.edges.map((e) => e.look)).toMatchObject([
      { stroke: '#00ff00', strokeWidth: 3 },
      { stroke: 'red', strokeWidth: 3 },
    ]);
    expect(graph.subgraphs[0].look).toEqual({ fill: '#ff0000' });
  });

  it.each(['fill:url(https://x.y/z)', 'fill:url', 'color:red;x:y', 'font-size:30px', 'fill', 'stroke-width:-2'])(
    'does not pass on %j as a color',
    (declaration) => {
      const look = readLook([declaration]);
      expect(JSON.stringify(look ?? {})).not.toMatch(/\(|;|size|-/);
    },
  );
});

describe('nodeAppearance', () => {
  const source = 'flowchart LR\n a{x}:::mainCard\n b{y}:::hot\n c\n classDef hot fill:#f00\n style a fill:#0f0';

  it('lets an explicit style win over the colors, and keeps the shape', () => {
    expect(nodeAppearance(node(graphOf(source), 'a'))).toMatchObject({
      base: 'mainCard',
      shape: 'diamond',
      look: { fill: '#fff8f0' },
    });
    expect(nodeAppearance(node(graphOf(source), 'b'))).toMatchObject({
      base: 'plainCard',
      shape: 'diamond',
      look: { fill: '#f00' },
    });
  });

  it('draws pills, slots and rounded cards with a style as rectangles', () => {
    const shape = (code: string) => nodeAppearance(node(graphOf(`flowchart LR\n ${code}`), 'a')).shape;
    expect(['a[(x)]:::accentCard', 'a[(x)]:::pillCard', 'a{x}:::slotCard', 'a(x):::mainCard'].map(shape)).toEqual([
      'cylinder',
      'rect',
      'rect',
      'rect',
    ]);
  });

  it('has dark colors on dark pages, unless someone chose colors', () => {
    const fill = (id: string, styles?: CustomStyles) => nodeAppearance(node(graphOf(source), id), { styles }, 'dark').look.fill;
    const { looks, darkLooks } = THEMES.default;
    expect([fill('a'), fill('c')]).toEqual([darkLooks.mainCard.fill, darkLooks.plainCard.fill]);
    expect(fill('b')).toBe('#f00');
    expect(nodeAppearance(node(graphOf(source), 'b'), {}, 'dark').look.titleColor).toBe(looks.plainCard.titleColor);
    expect(fill('a', new Map([['mainCard', { radius: 3 }]]))).toBe(darkLooks.mainCard.fill);
    expect(fill('a', new Map([['mainCard', { border: '#123456' }]]))).toBe(looks.mainCard.fill);
  });

  it('uses changes to the plain style for plain cards', () => {
    const styles = new Map([['plainCard', { fill: '#abcdef', radius: 1 }]]);
    expect(nodeAppearance(node(graphOf(source), 'c'), { styles }).look).toMatchObject({ fill: '#abcdef', radius: 1 });
  });

  it('can add a style to a colored node, and take it off again', () => {
    const plain = 'flowchart LR\n a{x} --> b\n classDef default fill:#eee';
    const added = editNodeStyle(plain, graphOf(plain), 'a', 'accentCard');
    expect(added).toEqual({ ok: true, text: plain.replace('a{x}', 'a{x}:::accentCard') });
    if (!added.ok) return;
    expect(editNodeStyle(added.text, graphOf(added.text), 'a', undefined)).toEqual({ ok: true, text: plain });
  });
});
