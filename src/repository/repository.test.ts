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
const SAVED = `${FLOW}\n\n  %% mermade layout 1\n  %% @a 0,16\n  %% mermade end`;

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

const save = (over: object = {}) => repo.save({ file: 'README.md', index: 0, block: SAVED, base: { block: FLOW }, ...over });

/** Whether the first diagram of a file can be opened. */
const opens = (file: string) =>
  repo.open({ file, index: 0 }).then(
    () => true,
    () => false,
  );

describe('Repository', () => {
  it('opens flowcharts, and nothing else', async () => {
    writeFileSync(path('other.md'), '```mermaid\nsequenceDiagram\n```\n');
    writeFileSync(path('text.txt'), DOC);
    expect(await Promise.all(['README.md', 'other.md', 'text.txt', 'none.md'].map(opens))).toEqual([true, false, false, false]);
    expect(await repo.open({ file: 'README.md', index: 0 })).toEqual({
      file: 'README.md',
      index: 0,
      block: FLOW,
      heading: 'Chat Flow!',
    });
  });

  it('finds the repository from a subfolder', async () => {
    execFileSync('git', ['init', '-q'], { cwd: root });
    mkdirSync(path('docs'));
    expect(await findRoot(path('docs'))).toBe(root);
  });

  it('saves the layout in the Markdown, and changes nothing else', async () => {
    await save();
    expect(read('README.md')).toBe(DOC.replace(FLOW, SAVED));
    const next = SAVED.replace('0,16', '32,16');
    await save({ block: next, base: { block: SAVED } });
    expect(read('README.md')).toBe(DOC.replace(FLOW, next));
    expect(existsSync(path('.mermade'))).toBe(false);
  });

  it.each([
    ['a changed diagram', () => writeFileSync(path('README.md'), DOC.replace('a --> b', 'a --> c')), {}, /was changed in README/],
    ['an invalid layout', () => {}, { block: SAVED.replace('0,16', '1,2,3') }, /can't be read/],
    ['a layout from the future', () => {}, { block: SAVED.replace('layout 1', 'layout 99') }, /newer version/],
    ['a code fence', () => {}, { block: `${SAVED}\n\`\`\`` }, /code fence/],
    ['an unlisted file', () => {}, { file: '../README.md' }, /isn't a Markdown file in this/],
  ])('refuses %s, and writes nothing', async (_, prepare, over, message) => {
    prepare();
    const before = read('README.md');
    await expect(save(over)).rejects.toThrow(message);
    expect(read('README.md')).toBe(before);
    expect(existsSync(path('.mermade'))).toBe(false);
  });

  it('notices a layout that was changed elsewhere', async () => {
    await save();
    const theirs = read('README.md').replace('0,16', '99,16');
    writeFileSync(path('README.md'), theirs);
    await expect(save({ base: { block: SAVED } })).rejects.toThrow(/was changed in README/);
    expect(read('README.md')).toBe(theirs);
  });

  it('does not follow links out of the repository', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'mermade-outside-'));
    writeFileSync(join(outside, 'x.md'), DOC);
    symlinkSync(join(outside, 'x.md'), path('link.md'));
    symlinkSync(outside, path('.mermade'));
    expect(await Promise.all(['README.md', 'link.md'].map(opens))).toEqual([true, false]);
    await expect(save({ styles: '{"version":1}' })).rejects.toThrow(/outside this repository/);
    expect(existsSync(join(outside, 'styles.json'))).toBe(false);
    expect(read('README.md')).toBe(DOC);
    rmSync(outside, { recursive: true });
  });

  it('saves changed shared styles, unless they changed on disk', async () => {
    const styles = '{ "version": 1, "colors": {} }';
    await save({ styles });
    expect(read('.mermade/styles.json')).toBe(styles);
    writeFileSync(path('.mermade/styles.json'), '{ "version": 1 }');
    const block = SAVED.replace('0,16', '32,16');
    const base = { block: SAVED, styles };
    await expect(save({ block, base, styles: '{"version":1}' })).rejects.toThrow(/styles\.json was changed/);
    expect(read('README.md')).toBe(DOC.replace(FLOW, SAVED));
    // Someone else's change is no problem if this save leaves the styles alone.
    await save({ block, base, styles });
    expect(read('.mermade/styles.json')).toBe('{ "version": 1 }');
    await expect(
      save({ block: SAVED, base: { block, styles }, styles: '{"version":1,"colors":{"canvas":"x"}}' }),
    ).rejects.toThrow(/hex/);
  });

  it('does not write through a link', async () => {
    mkdirSync(path('.mermade'));
    writeFileSync(path('target.json'), '{ "version": 1 }');
    symlinkSync(path('target.json'), path('.mermade/styles.json'));
    const base = { block: FLOW, styles: '{ "version": 1 }' };
    await expect(save({ base, styles: '{"version":1}' })).rejects.toThrow(/is a link/);
    expect(read('target.json')).toBe('{ "version": 1 }');
    expect(read('README.md')).toBe(DOC);
  });

  it('refuses files that are not UTF-8', async () => {
    writeFileSync(path('README.md'), Buffer.concat([Buffer.from(DOC), Buffer.from([0xe9])]));
    expect(await opens('README.md')).toBe(false);
  });

  it('follows a diagram that moved, unless that is ambiguous', async () => {
    const above = '```mermaid\ngraph TD\n```\n';
    writeFileSync(path('README.md'), above + DOC);
    expect(await save()).toMatchObject({ index: 1 });
    expect(read('README.md')).toBe(above + DOC.replace(FLOW, SAVED));
    writeFileSync(path('README.md'), above + DOC + DOC);
    await expect(save()).rejects.toThrow(/was changed/);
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
    expect(text).toBe(`new\n${DOC.replace(FLOW, SAVED)}`);
    expect(read('README.md')).toBe(DOC);
  });

  it('runs saves one at a time', async () => {
    const results = await Promise.allSettled([save(), save()]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
  });
});
