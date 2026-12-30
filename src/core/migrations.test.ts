import { describe, expect, it } from 'vitest';
import { importFile } from './files';
import { migrate, VERSION } from './migrations';
import { layoutFile, readRepoLayout, readSharedStyles, stylesFile } from './repo';
import { deserializeWorkspace, newLayout } from './workspace';

// Files as version 1 wrote them. Don't update these when the format changes.
const LAYOUT_1 = `{
  "version": 1,
  "grid": 8,
  "colors": { "canvas": "#112233", "dark": { "arrow": "#445566" } },
  "styles": { "teal": { "base": "pillCard", "fill": "#008080" }, "plainCard": { "radius": 2 } },
  "nodes": { "a": { "position": { "x": 16, "y": 24 }, "size": { "width": 200 }, "props": { "badge": "Hi" } } },
  "edges": { "a->b#0": { "type": "smoothstep", "sourceHandle": "right", "labelOffset": { "x": 1, "y": 2 } } }
}`;
const STYLES_1 = '{ "version": 1, "colors": { "canvas": "#ffffff" }, "styles": { "accentCard": { "radius": 4 } } }';
const WORKSPACE_1 = `{ "version": 1, "mermaid": "flowchart LR\\n a --> b", "layout": ${LAYOUT_1.replace('{', '{ "diagramId": "x",')} }`;
const COLORS = { light: { canvas: '#112233' }, dark: { canvas: '#112233', arrow: '#445566' } };

describe('version 1', () => {
  it('opens every kind of file', () => {
    const layout = readRepoLayout('x', LAYOUT_1);
    expect(layout).toMatchObject({ grid: 8, colors: COLORS });
    expect(layout.nodes.get('a')).toEqual({ position: { x: 16, y: 24 }, size: { width: 200 }, props: { badge: 'Hi' } });
    expect(layout.edges.get('a->b#0')).toMatchObject({ sourceHandle: 'right', labelOffset: { x: 1, y: 2 } });
    expect(readSharedStyles(STYLES_1).colors).toEqual({ light: { canvas: '#ffffff' }, dark: { canvas: '#ffffff' } });
    expect(deserializeWorkspace(WORKSPACE_1).layout).toEqual(layout);
    const imported = importFile('a.json', WORKSPACE_1, { mermaid: '', layout: newLayout() });
    expect(imported.layout.colors).toEqual(COLORS);
  });

  it('is saved in the current version, with the same content', () => {
    const shared = readSharedStyles(STYLES_1);
    const layout = readRepoLayout('x', LAYOUT_1, STYLES_1);
    const files = [layoutFile(layout, shared), stylesFile(shared)];
    for (const file of files) expect(JSON.parse(file).version).toBe(VERSION);
    expect(readRepoLayout('x', files[0], files[1])).toEqual(layout);
    // Files can be upgraded one at a time.
    expect(readRepoLayout('x', files[0], STYLES_1)).toEqual(layout);
    expect(readRepoLayout('x', LAYOUT_1, files[1])).toEqual(layout);
  });
});

describe('migrate', () => {
  it('leaves the original and unknown content alone', () => {
    const raw = { version: 1, colors: 'red', extra: 1 };
    expect(migrate('layout', raw)).toEqual({ version: VERSION, colors: 'red', extra: 1 });
    expect(raw.version).toBe(1);
  });

  it.each([undefined, 0, -1, 1.5, '1', null, NaN])('refuses version %j', (version) => {
    expect(() => migrate('layout', { version })).toThrow(/must be a whole number/);
  });
  it('refuses files from the future', () => {
    expect(() => migrate('workspace', { version: VERSION + 1 })).toThrow(/newer version/);
  });
});

it('explains where colors go now', () => {
  expect(() => readSharedStyles('{ "version": 2, "colors": { "canvas": "#ffffff" } }')).toThrow(/"light" or "dark"/);
});
