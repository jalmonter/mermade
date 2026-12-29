import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { extendMarkdownIt, type MarkdownIt } from './preview';

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'mermade-preview-')));
  mkdirSync(join(root, '.git'));
  mkdirSync(join(root, 'docs'));
  mkdirSync(join(root, '.mermade/layouts'), { recursive: true });
  writeFileSync(join(root, 'docs/a.md'), '');
  writeFileSync(join(root, '.mermade/layouts/flow.json'), LAYOUT);
});
afterEach(() => rmSync(root, { recursive: true }));

const LAYOUT = '{ "version": 3, "nodes": { "a": { "position": { "x": 10, "y": 20 } } }, "edges": {} }';
const FLOW = '%% mermade: flow\nflowchart LR\n  a["<b> & \\"c\\""] --> b\n';

function render(content: string, { info = 'mermaid', scheme = 'file' } = {}) {
  const md = extendMarkdownIt<MarkdownIt>({ renderer: { rules: { fence: () => 'ORIGINAL' } } });
  const token = { info, content, attrGet: () => '4' };
  const fsPath = join(root, 'docs/a.md');
  return md.renderer.rules.fence!(
    [token],
    0,
    {},
    { currentDocument: { scheme, fsPath, toString: () => `file://${fsPath}` } },
    {},
  );
}
const attribute = (html: string, name: string) =>
  JSON.parse(
    new RegExp(` ${name}="([^"]*)"`)
      .exec(html)![1]
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&'),
  );

test('leaves a place for a diagram with a saved layout', () => {
  const source = FLOW.replace('<b> & \\"c\\"', '<b> & c');
  const html = render(source);
  expect(attribute(html, 'data-mermade')).toEqual({ name: 'flow', source: source.trimEnd(), layout: LAYOUT });
  expect(attribute(html, 'data-vscode-context')).toMatchObject({ webviewSection: 'mermade', mermadeSource: source.trimEnd() });
  expect(html).toContain('data-line="4"');
  expect(html).not.toContain('<b>');
});

test('leaves everything else to the preview', () => {
  expect(render('%% mermade: flow\nsequenceDiagram\n  A->>B: hi\n')).toBe('ORIGINAL');
  expect(render('%% mermade: flow\nflowchart LR\n  a --> b\n', { info: 'js' })).toBe('ORIGINAL');
  expect(render('%% mermade: flow\nflowchart LR\n  a --> b\n', { scheme: 'untitled' })).toBe('ORIGINAL');
});

test('says why a named diagram is drawn the usual way', () => {
  expect(render('%% mermade: other\nflowchart LR\n  a --> b\n')).toMatch(/^<div(?:.|\n)*layouts\/other\.json doesn't exist/);
  expect(render('%% mermade: flow\nflowchart LR\n  a -->\n')).toMatch(/^ORIGINAL.*line 3/);
  writeFileSync(join(root, '.mermade/layouts/flow.json'), '{ <oops>');
  const html = render('%% mermade: flow\nflowchart LR\n  a --> b\n');
  expect(html).toMatch(/^ORIGINAL.*flow\.json/);
  expect(html).not.toContain('<oops>');
});

test('leaves a place for a flowchart that was never saved, with the shared styles', () => {
  writeFileSync(join(root, '.mermade/styles.json'), '{ "version": 3, "theme": "ember" }');
  const html = render('flowchart LR\n  a --> b\n');
  expect(html).toContain('id="mermade-number-1"');
  expect(attribute(html, 'data-mermade')).toEqual({
    name: '1',
    source: 'flowchart LR\n  a --> b',
    styles: '{ "version": 3, "theme": "ember" }',
  });
  expect(html).not.toContain('<small>');
});

test('quietly leaves a flowchart that only Mermaid can read', () => {
  expect(render('flowchart LR\n  a -->\n')).toBe('ORIGINAL');
});
