/**
 * Builds everything, then runs the browser tests at the same time: `pnpm test:e2e [app] [vscode] [cli]`.
 */
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { findVsCode, OUT, PACKAGE, ROOT, tempFolder } from './support.mjs';

const SCENARIOS = [
  'drag',
  'edit',
  'sub',
  'inspect',
  'files',
  'code',
  'look',
  'classic',
  'shapes',
  'panel',
  'build',
  'groups',
  'canvas',
  'arrange',
  'copy',
];
const PORT = '5199';
/** In a folder, like on GitHub Pages. */
const BASE = '/mermade/';
const URL = `http://127.0.0.1:${PORT}${BASE}`;
const site = tempFolder('site');
const vite = (...args) => ['pnpm', 'exec', 'vite', ...args];
const suites = {
  app: { builds: [vite('build', '--outDir', site, '--emptyOutDir')], tests: SCENARIOS.map((name) => ['app.mjs', name]) },
  vscode: {
    builds: ['ui', 'preview', 'host'].map((mode) => vite('build', '-c', 'vite.vscode.config.ts', '--mode', mode)),
    tests: [['vscode.mjs'], ['sharing.mjs'], ['preview.mjs']],
  },
  cli: {
    builds: [
      ...['page', 'node'].map((mode) => vite('build', '-c', 'vite.cli.config.ts', '--mode', mode)),
      ['pnpm', 'pack', '--out', PACKAGE],
    ],
    tests: [['cli.mjs']],
  },
};

const chosen = process.argv.slice(2);
const unknown = chosen.filter((name) => !Object.hasOwn(suites, name));
if (unknown.length > 0) throw new Error(`No such test: ${unknown.join(', ')}. Choose from ${Object.keys(suites).join(', ')}.`);
const missing = {
  vscode: !findVsCode() && "VS Code wasn't found. Install it, or set VSCODE_PATH.",
};
const names = (chosen.length > 0 ? chosen : Object.keys(suites)).filter((name) => {
  if (missing[name]) console.log(`SKIPPED ${name}: ${missing[name]}`);
  return !missing[name];
});
// Nobody would notice a skipped test there.
if (process.env.CI && Object.keys(missing).some((name) => missing[name] && chosen.includes(name))) process.exit(1);

/** Far longer than any step takes, so that one that hangs still shows what it printed. */
const LIMIT = 240_000;
const run = ([command, ...args]) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { cwd: ROOT, env: { ...process.env, E2E_URL: URL } });
    let output = '';
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    const limit = setTimeout(() => {
      child.kill();
      resolve({ code: 1, output: `${output}\nStopped after ${LIMIT / 1000} seconds.` });
    }, LIMIT);
    child.on('close', (code) => {
      clearTimeout(limit);
      resolve({ code, output });
    });
  });

const builds = await Promise.all(
  names.map(async (name) => {
    for (const build of suites[name].builds) {
      const { code, output } = await run(build);
      if (code !== 0) return `Building ${name} failed.\n${output}`;
    }
    return undefined;
  }),
);
const problem = builds.find(Boolean);
if (problem) {
  console.error(problem);
  process.exit(1);
}

let server;
if (names.includes('app')) {
  const options = ['--base', BASE, '--outDir', site, '--port', PORT, '--strictPort', '--host', '127.0.0.1'];
  server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', ...options], { cwd: ROOT });
  for (let i = 0; i < 50 && !(await fetch(URL).catch(() => undefined)); i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
let passed = 0;
let failed = 0;
const waiting = names.flatMap((name) => suites[name].tests.map((test) => ({ name, test })));
async function work() {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const [file, ...args] = next.test;
    const { code, output } = await run([process.execPath, join(ROOT, 'e2e', file), ...args]);
    const lines = output.split('\n');
    passed += lines.filter((line) => line.startsWith('PASS')).length;
    const label = [file.replace('.mjs', ''), ...args].join(' ');
    if (code === 0) console.log(`ok      ${label}`);
    else {
      failed++;
      console.log(`FAILED  ${label}\n${lines.filter((line) => line && !line.startsWith('PASS')).join('\n')}`);
    }
  }
}
// The tests drag and type in real time, so too many at once would make them fail.
const atOnce = Number(process.env.E2E_JOBS) || availableParallelism();
await Promise.all(Array.from({ length: atOnce }, work));
server?.kill();
console.log(`\n${passed} checks passed${failed ? `, ${failed} tests failed` : ''}. Screenshots are in ${OUT}.`);
process.exit(failed ? 1 : 0);
