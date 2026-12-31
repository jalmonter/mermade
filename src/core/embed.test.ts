import { describe, expect, it } from 'vitest';
import { decodeLayout, encodeLayout, joinBlock, splitBlock } from './embed';
import { importFile } from './files';
import { parseFlowchart } from './parse';
import { readBlock, writeBlock } from './repo';
import { sampleWorkspace } from './sample';
import { WorkspaceStore } from './store';
import { newLayout } from './workspace';
import { comparable } from './writeback';

const FLOW = 'flowchart LR\n  a --> b';
const read = (lines: string) => readBlock(`${FLOW}\n\n${lines}`);

describe('the lines of a layout', () => {
  it('are short enough to read', () => {
    const { mermaid, layout } = sampleWorkspace();
    const { layout: lines } = splitBlock(writeBlock({ mermaid, layout: { ...layout, grid: 8, theme: 'ember' } }));
    expect(lines).toMatchInlineSnapshot(`
      "  %% mermade layout 1 grid=8 theme=ember
        %% @new_order 16,24 160x112
        %% @checkout 222,24 196x112
        %% @packing 466,24 188x112
        %% @parcel 692,24 312x112 slots=solid,dashed:2.2,solid
        %% @payment 222,179 196x90 icon=database
        %% @stock 772,180 184x56 icon=database
        %% @invoice 466,291 188x90 icon=database
        %% @delivery 692,280 312x112 slots=solid,highlighted:2.2,solid
        %% @new_order->payment#0 bottom>left
        %% @payment->parcel#0 right>bottom-120 label=0,-18
        %% @payment->invoice#0 bottom>left label=0,-18
        %% @parcel->stock#0 +16>
        %% @stock->delivery#0 >+16
        %% mermade end"
    `);
  });

  // Saved diagrams. Don't update these when the format changes.
  it('open in version 1', () => {
    const { layout } = read(`  %% mermade layout 1 grid=8 theme=ember
  %% dark canvas=page arrow=#ff0000
  %% style teal base=pillCard fill=#008080 radius=3
  %% @a -4,16.5 160x icon=star slots=solid,dashed:2.2
  %% @b x80
  %% @a->b#0 right-8>left+16 label=0,-18 type=smoothstep
  %% @mine@ >top
  %% mermade end`);
    expect(layout).toMatchObject({ grid: 8, theme: 'ember', colors: { dark: { canvas: 'page', arrow: '#ff0000' } } });
    expect(Object.fromEntries(layout.styles!)).toEqual({ teal: { base: 'pillCard', fill: '#008080', radius: 3 } });
    expect(Object.fromEntries(layout.nodes)).toEqual({
      a: {
        position: { x: -4, y: 16.5 },
        size: { width: 160 },
        props: {
          icon: 'star',
          slots: [
            { state: 'solid', weight: 1 },
            { state: 'dashed', weight: 2.2 },
          ],
        },
      },
      b: { size: { height: 80 } },
    });
    expect(Object.fromEntries(layout.edges)).toEqual({
      'a->b#0': {
        type: 'smoothstep',
        sourceHandle: 'right',
        sourceOffset: -8,
        targetHandle: 'left',
        targetOffset: 16,
        labelOffset: { x: 0, y: -18 },
      },
      mine: { targetHandle: 'top' },
    });
  });

  it('keep unusual names and values, and stay comments for Mermaid', () => {
    const props = {
      icon: 'true',
      'a "key"': '50%%{init: {}}%% ```\n%% @x',
      n: 1.5,
      list: [{ label: 'x y' }],
      none: null,
      slots: [{}],
    };
    const names = ['é.1-x', 'two words', 'a"b\\', '__proto__', 'constructor', 'a->b', 'x', '@', 'light'];
    const layout = {
      nodes: Object.fromEntries(names.map((id) => [id, { position: { x: 1, y: 2 }, props }])),
      edges: Object.fromEntries(names.map((id) => [id, { sourceHandle: 'top' }])),
    };
    const block = joinBlock(FLOW, encodeLayout(layout));
    const { source, layout: lines } = splitBlock(block);
    expect(source).toBe(FLOW);
    expect(decodeLayout(lines!)).toEqual({ version: 3, ...layout });
    const [plain, saved] = [parseFlowchart(FLOW), parseFlowchart(block)];
    expect(plain.ok && saved.ok && comparable(plain.graph) === comparable(saved.graph)).toBe(true);
  });

  it('only use the newer format for arrows with a lane, so that older versions can read the rest', () => {
    const withEdge = (edge: object) => encodeLayout({ nodes: {}, edges: { 'a->b#0': edge } });
    expect(withEdge({ sourceHandle: 'top' })).toContain('%% mermade layout 1\n');
    const lines = withEdge({ sourceHandle: 'top', lane: -40.5 });
    expect(lines).toContain('%% mermade layout 2\n  %% @a->b#0 top> lane=-40.5\n');
    expect(read(lines).layout.edges.get('a->b#0')).toEqual({ sourceHandle: 'top', lane: -40.5 });
  });

  it('round to what can be seen', () => {
    const lines = encodeLayout({ nodes: { a: { position: { x: 1 / 3, y: -0.001 } } }, edges: {} });
    expect(lines).toContain('%% @a 0.33,0');
  });

  it.each([
    ['%% mermade layout 3\n%% mermade end', /newer version/],
    ['%% mermade layout 2\n%% @a->b#0 lane=wide\n%% mermade end', /can't be read/],
    ['%% mermade layout 1\n%% @a 1,2,3\n%% mermade end', /"@a 1,2,3" can't be read/],
    ['%% mermade layout 1\n%% @a icon="x\n%% mermade end', /can't be read/],
    ['%% mermade layout 1\n%% @a->b#0 up>left\n%% mermade end', /can't be read/],
    ['%% mermade layout 1\n%% @a 1,2\n%% @a 3,4\n%% mermade end', /"a" is in it twice/],
    ['%% mermade layout 1\n%% mermade end\n\n%% mermade layout 1\n%% mermade end', /two of them/],
    ['%% mermade layout 1\n%% @a 1,2', /its last line, "%% mermade end", is missing/],
    ['%% @a 1,2\n%% mermade end', /its first line, .* is missing/],
    ['%% mermade layout 1 grid=0\n%% mermade end', /grid must be between/],
    ['%% mermade layout 1\n%% light canvas=red\n%% mermade end', /hex color/],
  ])('are refused if they are wrong: %j', (lines, message) => {
    expect(() => read(lines)).toThrow(message);
    expect(() => read(lines)).toThrow(/^The saved layout: /);
  });
});

describe('comments and code around a layout', () => {
  const START = '  %% mermade layout 1\n  %% @a 1,2\n';
  const END = '  %% @b 3,4\n  %% mermade end';
  const LAYOUT = START + END;

  it.each([
    ['nothing', `${FLOW}\n\n${LAYOUT}\n`, FLOW],
    ['a blank line inside', `${FLOW}\n\n${START}\n${END}`, FLOW],
    ['a note inside', `${FLOW}\n\n${START}  %% my note\n${END}`, `${FLOW}\n\n  %% my note`],
    ['Mermaid inside', `${FLOW}\n${START}  b --> c\n${END}`, `${FLOW}\n  b --> c`],
    ['Mermaid after it', `${FLOW}\n${LAYOUT}\n  b --> c`, `${FLOW}\n  b --> c`],
    // These look like lines of a layout.
    ['a mention after it', `${FLOW}\n${LAYOUT}\n  %% @someone check this`, `${FLOW}\n  %% @someone check this`],
    ['a mention before it', `${FLOW}\n  %% @someone 1,2\n${LAYOUT}`, `${FLOW}\n  %% @someone 1,2`],
    ['words about it', `%% mermade layout is nice\n${FLOW}\n${LAYOUT}`, `%% mermade layout is nice\n${FLOW}`],
  ])('keeps both apart: %s', (_, text, source) => {
    const { mermaid, layout } = readBlock(text);
    expect(mermaid).toBe(source);
    expect([...layout.nodes.keys()]).toEqual(['a', 'b']);
    // Saving puts the layout back in one piece, and keeps everything else.
    const saved = writeBlock({ mermaid, layout });
    expect(saved).toBe(`${source}\n\n${LAYOUT}`);
    expect(readBlock(saved).mermaid).toBe(source);
  });

  it('leaves text without a layout alone', () => {
    const text = `${FLOW}\n  %% @a 1,2\n\n`;
    expect(splitBlock(text)).toEqual({ source: text });
  });
});

describe('text with a layout, pasted into the editor', () => {
  const SAVED = `${FLOW}\n\n  %% mermade layout 1 theme=ocean\n  %% @a 100,200\n  %% mermade end\n`;
  const open = () => new WorkspaceStore({ mermaid: 'flowchart LR\n  a --> c', layout: newLayout() });
  const a = (store: WorkspaceStore) => store.getState().layout.nodes.get('a')?.position;

  it('uses the layout, hides its lines, and undoes in one step', () => {
    const store = open();
    store.setSource(SAVED);
    store.parseNow();
    expect(store.getState()).toMatchObject({ source: FLOW, layout: { theme: 'ocean' }, errors: [] });
    expect(a(store)).toEqual({ x: 100, y: 200 });
    store.undo();
    expect(store.getState().source).toBe('flowchart LR\n  a --> c');
    expect(a(store)).toBeUndefined();
    store.redo();
    expect(store.getState().source).toBe(FLOW);
    expect(a(store)).toEqual({ x: 100, y: 200 });
  });

  it('points at a layout that is wrong, and keeps the text', () => {
    const store = open();
    const wrong = SAVED.replace('100,200', 'oops');
    store.setSource(wrong);
    store.parseNow();
    expect(store.getState().source).toBe(wrong);
    expect(store.getState().errors).toMatchObject([{ line: 4, message: expect.stringContaining('oops') }]);
  });

  it('can be imported too', () => {
    const imported = importFile('a.mmd', SAVED, { mermaid: '', layout: newLayout() });
    expect(imported.mermaid).toBe(FLOW);
    expect(imported.layout.nodes.get('a')).toEqual({ position: { x: 100, y: 200 } });
  });
});
