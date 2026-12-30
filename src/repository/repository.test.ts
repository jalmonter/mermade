import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findRoot, Repository } from './repository';

// Every scan starts Git, which can be slow on a busy computer.
vi.setConfig({ testTimeout: 20_000 });

const FLOW = 'flowchart LR\n  a --> b';
const DOC = `# Chat Flow!\n\n\`\`\`mermaid\n${FLOW}\n\`\`\`\n\nEnd\n`;
const LAYOUT = '{\n  "version": 1,\n  "nodes": {},\n  "edges": {}\n}\n';
const NAMED = `%% mermade: chat\n${FLOW}`;

let root: string;
let repo: Repository;
const path = (file: string) => join(root, file);
const read = (file: string) => readFileSync(path(file), 'utf8');
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'mermade-')));
  writeFileSync(path('README.md'), DOC);
  repo = new Repository(root);
});
afterEach(() => rmSync(root, { recursive: true }));

const save = (over: object = {}) =>
  repo.save({ file: 'README.md', index: 0, source: NAMED, layout: LAYOUT, base: { source: FLOW }, ...over });

/** Whether the first diagram of a file can be opened. */
const opens = (file: string) =>
  repo.open({ file, index: 0 }).then(
    () => true,
    () => false,
  );

describe('Repository', () => {
  it('finds flowcharts, and suggests a name from the heading', async () => {
    mkdirSync(path('node_modules'));
    writeFileSync(path('node_modules/x.md'), DOC);
    writeFileSync(path('other.md'), '```mermaid\nsequenceDiagram\n```\n');
    expect(await Promise.all(['README.md', 'node_modules/x.md', 'other.md'].map(opens))).toEqual([true, false, false]);
    expect(await repo.open({ file: 'README.md', index: 0 })).toMatchObject({ source: FLOW, suggestedName: 'chat-flow' });
  });

  it('follows .gitignore, and works from a subfolder', async () => {
    execFileSync('git', ['init', '-q'], { cwd: root });
    mkdirSync(path('docs'));
    writeFileSync(path('docs/a.md'), DOC);
    writeFileSync(path('ignored.md'), DOC);
    writeFileSync(path('.gitignore'), 'ignored.md\n');
    expect(await findRoot(path('docs'))).toBe(root);
    expect(await Promise.all(['README.md', 'docs/a.md', 'ignored.md'].map(opens))).toEqual([true, true, false]);
  });

  it('saves the layout, and only the name into the Markdown', async () => {
    await save();
    expect(read('README.md')).toBe(DOC.replace(FLOW, NAMED));
    expect(read('.mermade/layouts/chat.json')).toBe(LAYOUT);
    const next = LAYOUT.replace('"version": 1', '"version": 1,\n  "grid": 8');
    await save({ layout: next, base: { source: NAMED, layout: LAYOUT } });
    expect(read('.mermade/layouts/chat.json')).toBe(next);
  });

  it.each([
    ['a changed diagram', () => writeFileSync(path('README.md'), DOC.replace('a --> b', 'a --> c')), {}, /was changed in README/],
    ['a name in use', () => writeFileSync(path('b.md'), DOC.replace(FLOW, NAMED)), {}, /already called "chat"/],
    ['no name', () => {}, { source: FLOW }, /needs a name/],
    ['a name that is a path', () => {}, { source: `%% mermade: ../x\n${FLOW}` }, /needs a name/],
    ['an invalid layout', () => {}, { layout: '{}' }, /version/],
    ['a code fence', () => {}, { source: `${NAMED}\n\`\`\`` }, /code fence/],
    ['an unlisted file', () => {}, { file: '../README.md' }, /was changed/],
  ])('refuses %s, and writes nothing', async (_, prepare, over, message) => {
    prepare();
    const before = read('README.md');
    await expect(save(over)).rejects.toThrow(message);
    expect(read('README.md')).toBe(before);
    expect(existsSync(path('.mermade'))).toBe(false);
  });

  it('refuses to replace a layout it did not load', async () => {
    mkdirSync(path('.mermade/layouts'), { recursive: true });
    writeFileSync(path('.mermade/layouts/chat.json'), '{"mine": true}');
    await expect(save()).rejects.toThrow(/already exists/);
    expect(read('README.md')).toBe(DOC);
  });

  it('does not follow links out of the repository', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'mermade-outside-'));
    writeFileSync(join(outside, 'x.md'), DOC);
    symlinkSync(join(outside, 'x.md'), path('link.md'));
    symlinkSync(outside, path('.mermade'));
    expect(await Promise.all(['README.md', 'link.md'].map(opens))).toEqual([true, false]);
    await expect(save()).rejects.toThrow(/outside this repository/);
    expect(existsSync(join(outside, 'layouts/chat.json'))).toBe(false);
    rmSync(outside, { recursive: true });
  });

  it('saves changed shared styles, unless they changed on disk', async () => {
    const styles = '{ "version": 1, "colors": {} }';
    await save({ styles });
    expect(read('.mermade/styles.json')).toBe(styles);
    writeFileSync(path('.mermade/styles.json'), '{ "version": 1 }');
    const next = { source: NAMED, layout: LAYOUT.replace('1', '1 '), base: { source: NAMED, layout: LAYOUT, styles } };
    await expect(save({ ...next, styles: '{"version":1}' })).rejects.toThrow(/styles\.json was changed/);
    expect(read('.mermade/layouts/chat.json')).toBe(LAYOUT);
    // Someone else's change is no problem if this save leaves the styles alone.
    await save({ ...next, styles });
    expect(read('.mermade/styles.json')).toBe('{ "version": 1 }');
    await expect(save({ base: next.base, source: NAMED, styles: '{"version":1,"colors":{"canvas":"x"}}' })).rejects.toThrow(
      /hex/,
    );
  });

  it('does not write through a link', async () => {
    mkdirSync(path('.mermade'));
    writeFileSync(path('target.json'), '{ "version": 1 }');
    symlinkSync(path('target.json'), path('.mermade/styles.json'));
    const base = { source: FLOW, styles: '{ "version": 1 }' };
    await expect(save({ base, styles: '{"version":1}' })).rejects.toThrow(/is a link/);
    expect(read('target.json')).toBe('{ "version": 1 }');
    expect(existsSync(path('.mermade/layouts/chat.json'))).toBe(false);
  });

  it('refuses files that are not UTF-8', async () => {
    writeFileSync(path('README.md'), Buffer.concat([Buffer.from(DOC), Buffer.from([0xe9])]));
    expect(await opens('README.md')).toBe(false);
  });

  it('follows a diagram that moved, unless that is ambiguous', async () => {
    const above = '```mermaid\ngraph TD\n```\n';
    writeFileSync(path('README.md'), above + DOC);
    expect(await save()).toMatchObject({ index: 1 });
    expect(read('README.md')).toBe(above + DOC.replace(FLOW, NAMED));
    writeFileSync(path('README.md'), above + DOC + DOC);
    await expect(save({ layout: LAYOUT })).rejects.toThrow(/was changed/);
  });

  it('prefers the text of open files over what is on disk', async () => {
    let text: string | undefined = `new\n${DOC}`;
    repo = new Repository(root, {
      read: () => text,
      write: async (_, next) => {
        text = next;
        return true;
      },
    });
    await save();
    expect(text).toBe(`new\n${DOC.replace(FLOW, NAMED)}`);
    expect(read('README.md')).toBe(DOC);
  });

  it('runs saves one at a time', async () => {
    const results = await Promise.allSettled([save(), save()]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
  });
});
