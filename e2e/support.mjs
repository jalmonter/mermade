import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const ROOT = dirname(import.meta.dirname);
/** Screenshots and exported files, to look at after a run. */
export const OUT = join(ROOT, 'e2e', 'output');
mkdirSync(OUT, { recursive: true });

/** Reports one check. A failure is printed with its detail and makes the process exit with an error. */
export function ok(name, passed, detail = '') {
  console.log(passed ? 'PASS' : 'FAIL', name, passed ? '' : JSON.stringify(detail));
  if (!passed) process.exitCode = 1;
}

/** All the text in the code editor. The page itself only contains the lines near the visible part. */
export const editorText = (page) =>
  page.evaluate(() => {
    const content = document.querySelector('.cm-content');
    const view = (content.cmTile ?? content.cmView)?.view;
    if (!view) throw new Error("Can't find the editor's text. CodeMirror may have changed.");
    return view.state.doc.toString();
  });

/** Where two texts first differ, to show when a check fails. */
export function difference(before, after) {
  const [a, b] = [before.split('\n'), after.split('\n')];
  const line = a.findIndex((text, i) => text !== b[i]);
  if (line < 0 && a.length === b.length) return 'same text';
  const at = line < 0 ? a.length : line;
  return { line: at + 1, before: a[at], after: b[at], lines: [a.length, b.length] };
}

/** Prints unexpected messages from the page, which count as a failure. */
export function noProblems(messages) {
  ok('no problems in the console', messages.length === 0, messages);
}

export const tempFolder = (name) => realpathSync(mkdtempSync(join(tmpdir(), `mermade-${name}-`)));

/** A throwaway Git repository with the given files. */
export function makeRepository(folder, files) {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), text);
  }
  const git = (...args) => execFileSync('git', args, { cwd: folder });
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'start');
}

/** The sample diagram, as `{ mermaid, layout }`. */
export async function loadSample() {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root: ROOT,
    configFile: false,
    server: { middlewareMode: true, ws: false },
    appType: 'custom',
    cacheDir: join(tmpdir(), 'mermade-vite-cache'),
    optimizeDeps: { noDiscovery: true },
  });
  const { sampleWorkspace } = await vite.ssrLoadModule('/src/core/sample.ts');
  const { serializeWorkspace } = await vite.ssrLoadModule('/src/core/workspace.ts');
  const sample = JSON.parse(serializeWorkspace(sampleWorkspace()));
  await vite.close();
  return sample;
}

/** Google Chrome no longer loads unpacked extensions, so this needs one of Playwright's own browsers. */
export function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const cache = {
    darwin: join(homedir(), 'Library/Caches/ms-playwright'),
    linux: join(homedir(), '.cache/ms-playwright'),
    win32: join(homedir(), 'AppData/Local/ms-playwright'),
  }[process.platform];
  if (!cache || !existsSync(cache)) return undefined;
  const versions = readdirSync(cache)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
  const programs = /[/\\](?:Google Chrome for Testing|Chromium|chrome|chrome\.exe)$/;
  for (const version of versions) {
    const files = readdirSync(join(cache, version), { recursive: true, withFileTypes: true });
    const found = files.find((f) => f.isFile() && programs.test(join(f.parentPath, f.name)) && !/Frameworks/.test(f.parentPath));
    if (found) return join(found.parentPath, found.name);
  }
  return undefined;
}

export function findVsCode() {
  const contents = '/Applications/Visual Studio Code.app/Contents';
  if (process.env.VSCODE_PATH) return { program: process.env.VSCODE_PATH, command: process.env.VSCODE_COMMAND ?? 'code' };
  if (!existsSync(contents)) return undefined;
  const program = readdirSync(`${contents}/MacOS`).find((name) => /^(Code|Electron)$/.test(name));
  return { program: `${contents}/MacOS/${program}`, command: `${contents}/Resources/app/bin/code` };
}
