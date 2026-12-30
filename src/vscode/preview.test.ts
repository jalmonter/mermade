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
  mkdirSync(join(root, '.mermade'));
  writeFileSync(join(root, 'docs/a.md'), '');
});
afterEach(() => rmSync(root, { recursive: true }));

const LAYOUT = '\n  %% mermade layout 1\n  %% @a 10,20\n  %% mermade end\n';
const FLOW = 'flowchart LR\n  a["<b> & \\"c\\""] --> b\n' + LAYOUT;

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
  expect(attribute(html, 'data-mermade')).toEqual({ name: '1', block: source.trimEnd() });
  expect(attribute(html, 'data-vscode-context')).toEqual({
    webviewSection: 'mermade',
    mermadeFile: `file://${join(root, 'docs/a.md')}`,
    mermadeBlock: source.trimEnd(),
    mermadeNumber: 0,
  });
  expect(html).toContain('data-line="4"');
  expect(html).not.toContain('<b>');
});

test('leaves everything else to the preview', () => {
  expect(render('sequenceDiagram\n  A->>B: hi\n')).toBe('ORIGINAL');
  expect(render('flowchart LR\n  a --> b\n', { info: 'js' })).toBe('ORIGINAL');
  expect(render('flowchart LR\n  a --> b\n', { scheme: 'untitled' })).toBe('ORIGINAL');
});

test('says why a diagram with a saved layout is drawn the usual way', () => {
  expect(render(`flowchart LR\n  a -->\n${LAYOUT}`)).toMatch(/^ORIGINAL.*line 2/);
  const html = render(`flowchart LR\n  a --> b\n${LAYOUT.replace('10,20', '<oops>')}`);
  expect(html).toMatch(/^ORIGINAL.*The saved layout: .*can't be read/);
  expect(html).not.toContain('<oops>');
});

test('leaves a place for a flowchart that was never saved, with the shared styles', () => {
  writeFileSync(join(root, '.mermade/styles.json'), '{ "version": 3, "theme": "ember" }');
  const html = render('flowchart LR\n  a --> b\n');
  expect(html).toContain('id="mermade-1"');
  expect(attribute(html, 'data-mermade')).toEqual({
    name: '1',
    block: 'flowchart LR\n  a --> b',
    styles: '{ "version": 3, "theme": "ember" }',
  });
  expect(html).not.toContain('<small>');
});

test('quietly leaves a flowchart that only Mermaid can read', () => {
  expect(render('flowchart LR\n  a -->\n')).toBe('ORIGINAL');
});
