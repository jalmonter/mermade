import { describe, expect, it } from 'vitest';
import { partsAsText, readCard } from './cardText';
import { importFile } from './files';
import { VERSION } from './migrations';
import { openLayout, saveLayout } from './testing';
import { WorkspaceStore } from './store';
import { newLayout } from './workspace';

const open = (mermaid: string, nodes: object = {}, version = 2) =>
  new WorkspaceStore({ mermaid, layout: openLayout(JSON.stringify({ version, nodes, edges: {} })) });
const source = (store: WorkspaceStore) => store.getState().source;
const card = (store: WorkspaceStore, id = 'a') => {
  const { graph, layout } = store.getState();
  return readCard(
    graph!.nodes.find((n) => n.id === id)!,
    layout,
  );
};
const props = (store: WorkspaceStore, id = 'a') => store.getState().layout.nodes.get(id)?.props;
const solid = (label: string) => ({ label, state: 'solid', weight: 1 });

describe('text in brackets', () => {
  it('is a pill or slots, depending on the card', () => {
    const text = (style: string) => card(open(`flowchart LR\n a["T<br/>S<br/>[One] [Two]"]${style}`));
    expect(text(':::slotCard')).toMatchObject({ title: 'T', subtitle: 'S', slots: [solid('One'), solid('Two')] });
    for (const style of ['', ':::plainCard', ':::accentCard', ':::pillCard']) {
      expect(text(style)).toMatchObject({ subtitle: 'S\n[One] [Two]', pill: '', slots: [] });
    }
    expect(card(open('flowchart LR\n a["T<br/>[One]"]:::pillCard'))).toMatchObject({
      subtitle: '',
      pill: 'One',
      icon: 'database',
    });
  });

  it.each(['T<br/>uses [One] inline', 'T<br/>[One]<br/>S', '[One]', 'T<br/>[One'])('is ordinary text in %j', (label) => {
    expect(card(open(`flowchart LR\n a["${label}"]:::pillCard`)).pill).toBe('');
  });

  it('is edited on its own, apart from the title and subtitle', () => {
    const store = open('flowchart LR\n a["T"]:::pillCard');
    store.setCardText('a', { pill: 'a [b]\nc' });
    expect(source(store)).toContain('a["T<br/>[a (b) c]"]');
    store.setCardText('a', { subtitle: 'S' });
    expect(source(store)).toContain('a["T<br/>S<br/>[a (b) c]"]');
    expect(store.setCardText('a', { title: '', subtitle: '' })).toMatch(/needs a title/);
    store.setCardText('a', { subtitle: '' });
    expect(store.setCardText('a', { title: '' })).toMatch(/needs a title/);
    store.setCardText('a', { pill: '' });
    expect(source(store)).toBe('flowchart LR\n a["T"]:::pillCard');
  });

  it('keeps slot looks in the layout, without names', () => {
    const store = open('flowchart LR\n a["T<br/>[One] [Two]"]:::slotCard');
    const before = source(store);
    const [one, two] = card(store).slots;
    store.setCardText('a', { slots: [one, { ...two, state: 'dashed' }] });
    expect(source(store)).toBe(before);
    expect(props(store)).toEqual({
      slots: [
        { state: 'solid', weight: 1 },
        { state: 'dashed', weight: 1 },
      ],
    });
    store.setCardText('a', { slots: [{ ...two, state: 'dashed' }] });
    expect(source(store)).toContain('"T<br/>[Two]"');
    expect(card(store).slots).toEqual([{ ...solid('Two'), state: 'dashed' }]);
    store.undo();
    expect(source(store)).toBe(before);
    expect(card(store).slots).toHaveLength(2);
  });
});

describe('keeping brackets as text', () => {
  it.each([
    ['T<br/>[optional]', 'pillCard', 'T<br/>(optional)'],
    ['T<br/>S<br/>[One] [Two]', 'slotCard', 'T<br/>S<br/>(One) (Two)'],
  ])('writes %s on a %s as ordinary text', (before, style, after) => {
    const store = open(`flowchart LR\n a["${before}"]`);
    store.setNodeStyle('a', style);
    // Choosing a style never changes the text itself.
    expect(source(store)).toBe(`flowchart LR\n a["${before}"]:::${style}`);
    expect(store.setCardText('a', partsAsText(card(store)))).toBeUndefined();
    expect(source(store)).toBe(`flowchart LR\n a["${after}"]:::${style}`);
    expect(card(store)).toMatchObject({ pill: '', slots: [] });
    store.undo();
    expect(source(store)).toContain(before);
  });
});

describe('files from before version 3', () => {
  const OLD = 'flowchart LR\n %% note\n a["T"]:::pillCard --> b:::slotCard\n c["C"]:::plainCard';
  const NODES = {
    a: { position: { x: 1, y: 2 }, props: { badge: 'Hot', icon: 'cloud' } },
    b: { props: { slots: [solid('One'), { label: 'Two', state: 'dashed', weight: 2 }] } },
    c: { props: { badge: 'unused' } },
  };

  it('get their text moved into the labels', () => {
    const store = open(OLD, NODES);
    expect(source(store)).toBe(
      'flowchart LR\n %% note\n a["T<br/>[Hot]"]:::pillCard --> b["b<br/>[One] [Two]"]:::slotCard\n c["C"]:::plainCard',
    );
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().layout.nodes.get('a')).toEqual({ position: { x: 1, y: 2 }, props: { icon: 'cloud' } });
    expect(card(store, 'b').slots).toEqual(NODES.b.props.slots);
    const file = saveLayout(store.getState().layout, {});
    expect(JSON.parse(file).version).toBe(VERSION);
    expect(file).not.toMatch(/Hot|One/);
    // Opening the result changes nothing more.
    const again = new WorkspaceStore({ mermaid: source(store), layout: openLayout(file) });
    expect(source(again)).toBe(source(store));
    expect(card(again, 'b')).toEqual(card(store, 'b'));
  });

  it('are moved when imported too', () => {
    const store = open('flowchart LR\n x');
    const layout = { version: 2, diagramId: 'd', nodes: NODES, edges: {} };
    store.replaceContent(
      importFile('a.json', JSON.stringify({ version: 2, mermaid: OLD, layout }), { mermaid: '', layout: newLayout() }),
    );
    expect(card(store).pill).toBe('Hot');
    expect(source(store)).toContain('[Hot]');
  });

  it('never lose or repeat text that is already in brackets', () => {
    const label = (text: string) => source(open(`flowchart LR\n a["${text}"]:::pillCard`, { a: { props: { badge: 'Hot' } } }));
    expect(label('T<br/>[Hot]')).toContain('"T<br/>[Hot]"');
    expect(label('T<br/>[Other]')).toContain('"T<br/>[Other]<br/>[Hot]"');
  });

  it('still show text that was unused until the style changes, which can be cleared', () => {
    const store = open(OLD, NODES);
    store.setNodeStyle('c', 'pillCard');
    expect(card(store, 'c').pill).toBe('unused');
    store.setCardText('c', { pill: '' });
    expect(card(store, 'c').pill).toBe('');
  });

  it('wait until the source has no errors', () => {
    const store = open('flowchart LR\n a["T"]:::pillCard -->', { a: NODES.a });
    store.setSource('flowchart LR\n a["T"]:::pillCard');
    store.parseNow();
    expect(card(store).pill).toBe('Hot');
  });
});
