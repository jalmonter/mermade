import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { makeLink, readLink } from './link';
import { starterWorkspace } from './starter';
import { keepLinked, loadWorkspace, ownDiagram, saveWorkspace } from './storage';
import { newLayout, serializeWorkspace } from './workspace';

const hashOf = (link: string) => link.slice(link.indexOf('#'));
const zip = (text: string) => `#diagram=${deflateRawSync(text).toString('base64url')}`;
const PAGE = 'https://example.com/mermade/';

describe('links', () => {
  it('carry the whole diagram, but not its ID or view', async () => {
    const workspace = starterWorkspace();
    workspace.mermaid += '  x["Ünïcode 🎉<br/>日本"]\n';
    workspace.layout.viewport = { x: 1, y: 2, zoom: 3 };
    const link = await makeLink(`${PAGE}#old`, workspace);
    expect(link).toMatch(/^https:\/\/example\.com\/mermade\/#diagram=[\w-]+$/);
    expect(link.length).toBeLessThan(2000);
    const read = (await readLink(hashOf(link)))!;
    expect(read.layout.diagramId).not.toBe(workspace.layout.diagramId);
    const { viewport: _, ...layout } = workspace.layout;
    expect(read).toEqual({ mermaid: workspace.mermaid, layout: { ...layout, diagramId: read.layout.diagramId } });
  });

  it('are ignored when they have no diagram', async () => {
    expect(await readLink('')).toBeUndefined();
    expect(await readLink('#something')).toBeUndefined();
  });

  it.each([
    ['nothing', '#diagram='],
    ['other characters', '#diagram=%%%'],
    ['random data', '#diagram=abcdefgh'],
    ['something that is not JSON', zip('hello')],
    ['far too much', zip(' '.repeat(6_000_000))],
  ])('with %s are refused', async (_, hash) => {
    await expect(readLink(hash)).rejects.toThrow('cut off');
  });

  it('that were cut off are refused', async () => {
    const hash = hashOf(await makeLink(PAGE, starterWorkspace()));
    await expect(readLink(hash.slice(0, -20))).rejects.toThrow('cut off');
  });

  it('are checked like files', async () => {
    const bad = JSON.parse(serializeWorkspace(starterWorkspace()));
    bad.layout.nodes.editor.position.x = 'left';
    await expect(readLink(zip(JSON.stringify(bad)))).rejects.toThrow('node editor position');
  });
});

describe('opening a link', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  };
  const diagram = (mermaid: string) => ({ mermaid, layout: newLayout() });
  const current = (storage: ReturnType<typeof memory>) => loadWorkspace(storage, starterWorkspace).workspace;

  it('keeps the way back to your own diagram, also after a second link', () => {
    const storage = memory();
    const [mine, one, two] = ['mine', 'one', 'two'].map((id) => diagram(`flowchart LR\n ${id}`));
    saveWorkspace(storage, mine);
    expect(ownDiagram(storage, mine.layout.diagramId)).toBeUndefined();
    for (const linked of [one, two]) {
      keepLinked(storage, linked);
      expect(current(storage)).toEqual(linked);
      expect(ownDiagram(storage, linked.layout.diagramId)).toEqual(mine);
    }
    // A diagram started since then is your own too.
    const newer = diagram('flowchart LR\n newer');
    saveWorkspace(storage, newer);
    expect(ownDiagram(storage, newer.layout.diagramId)).toBeUndefined();
    keepLinked(storage, one);
    expect(ownDiagram(storage, one.layout.diagramId)).toEqual(newer);
  });

  it('offers no way back when there was nothing', () => {
    const storage = memory();
    const linked = diagram('flowchart LR\n a');
    keepLinked(storage, linked);
    expect(ownDiagram(storage, linked.layout.diagramId)).toBeUndefined();
  });
});
