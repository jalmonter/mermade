/** The command line tool and its MCP server, installed like from npm, with diagrams in a throwaway repository. */
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { makeRepository, ok, OUT, PACKAGE, tempFolder } from './support.mjs';

// Far from this folder and its libraries, so anything missing from the package makes the tests fail.
const home = tempFolder('npm');
const NPM = ['install', '--prefix', home, '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', PACKAGE];
execFileSync('npm', NPM, { stdio: ['ignore', 'ignore', 'inherit'] });
const PROGRAM = join(home, 'node_modules/@jalmonter/mermade/dist-cli/mermade.mjs');
const dir = join(tempFolder('cli'), 'repo');
const flow = (lines, layout) =>
  `\`\`\`mermaid\nflowchart LR\n${lines}\n\n  %% mermade layout 1\n${layout}\n  %% mermade end\n\`\`\`\n`;
const good = flow('  a["One"] --> b[("Two")]:::mainCard', '  %% @a 0,0 160x80\n  %% @b 400,0 160x80');
const bad = flow(
  '  a["A title that is far too long"] --> b\n  c',
  '  %% @a 0,0 120x\n  %% @b 60,20\n  %% @c 600,0\n  %% @old 1,2',
);
makeRepository(dir, {
  'good.md': `# Good\n\n${good}\nThe end\n`,
  'two.md': `# First\n\n${good}\n# Second\n\n${bad}`,
  'none.md': 'Nothing here\n',
  'broken.md': '```mermaid\nflowchart LR\n  a --> [\n```\n',
});
const read = (file) => readFileSync(join(dir, file), 'utf8');
const mermade = (...args) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [PROGRAM, ...args], { cwd: dir });
    let [out, err] = ['', ''];
    child.stdout.on('data', (data) => (out += data));
    child.stderr.on('data', (data) => (err += data));
    child.on('close', (code) => resolve({ code, out, err }));
  });

const command = execFileSync(join(home, 'node_modules/.bin/mermade'), ['--version'], { encoding: 'utf8' });
ok('the package has a `mermade` command', /^\d+\.\d+\.\d+\n$/.test(command), command);

const [fine, problems, json, inspected, broken, none, vague, outside] = await Promise.all([
  mermade('check', 'good.md'),
  mermade('check', 'two.md'),
  mermade('check', 'two.md', '--diagram', '2', '--json'),
  mermade('inspect', 'good.md', '--json'),
  mermade('check', 'broken.md'),
  mermade('check', 'none.md'),
  mermade('render', 'two.md', '-o', 'x.png'),
  mermade('check', 'missing.md'),
]);
ok('a good diagram passes', fine.code === 0 && fine.out === 'good.md, diagram 1 (Good): no problems\n', fine);
ok('problems make it fail', problems.code === 1 && problems.out.includes('two.md, diagram 2 (Second): '), problems);
const kinds = JSON.parse(json.out)[0].problems.map((p) => p.kind);
ok(
  'it finds each problem',
  ['cards-overlap', 'text-wraps', 'unknown-id'].every((kind) => kinds.includes(kind)),
  json,
);
const [{ cards, arrows }] = JSON.parse(inspected.out);
ok('sizes are measured', cards[0].width === 160 && cards[1].height === 80, cards);
ok('arrows have their corners', arrows[0].points[0].x === 163 && arrows[0].points[1].x === 397, arrows);
ok('a syntax error is explained', broken.code === 2 && /broken\.md, diagram 1: Line \d/.test(broken.err), broken);
ok('no diagrams is fine', none.code === 0, none);
ok('it asks which diagram', vague.code === 2 && vague.err.includes('Choose one: 1 (line 3, under "First")'), vague);
ok('a missing file is explained', outside.code === 2 && outside.err.includes("missing.md doesn't exist"), outside);

const [light, dark, svg] = await Promise.all([
  mermade('render', 'good.md', '-o', join(OUT, 'cli-light.png')),
  mermade('render', 'good.md', '--page', 'dark', '--scale', '1', '-o', join(OUT, 'cli-dark.png')),
  mermade('render', 'good.md', '-o', join(OUT, 'cli.svg')),
]);
ok(
  'images are drawn',
  [light, dark, svg].every(({ code }) => code === 0),
  [light, dark, svg],
);
const png = (name) => readFileSync(join(OUT, name));
const width = (image) => image.readUInt32BE(16);
ok('as PNG, at the size that was asked for', width(png('cli-light.png')) === 2 * width(png('cli-dark.png')));
ok('and as SVG', png('cli.svg').toString().startsWith('<svg'));
ok('without changing the file', read('good.md').includes(good));

const placed = await mermade('place', 'good.md', 'b', '--below', 'a', '--gap', '100', '--width', '200');
ok('a card can be placed', placed.code === 0 && read('good.md').includes('%% @b -20,180 200x80'), [placed, read('good.md')]);
ok('and the rest of the file stays', read('good.md').startsWith('# Good\n\n') && read('good.md').endsWith('\nThe end\n'));
const before = read('two.md');
const refused = await mermade('place', 'two.md', '--diagram', '2', 'nope', '--x', '-4');
ok(
  'a mistake changes nothing',
  refused.code === 2 && refused.err.includes('no card "nope"') && read('two.md') === before,
  refused,
);
const tidied = await mermade('tidy', 'two.md', '--diagram', '2');
ok('a diagram can be tidied up', !tidied.out.includes('overlaps') && read('two.md') !== before, tidied);
ok('without the others', read('two.md').includes(good) && !read('two.md').includes('@old'));

/** Talks to the server like a client does. `meta` is what the 2026 protocol sends with each request. */
async function connect(meta) {
  const child = spawn(process.execPath, [PROGRAM, 'mcp'], { cwd: dir, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
  });
  let id = 0;
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve);
      const body = { jsonrpc: '2.0', id, method, params: meta ? { ...params, _meta: meta } : params };
      child.stdin.write(`${JSON.stringify(body)}\n`);
    });
  const notify = (method) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
  const call = async (name, args) => (await send('tools/call', { name, arguments: args })).result;
  const close = () =>
    new Promise((resolve) => {
      child.on('close', resolve);
      child.stdin.end();
    });
  return { send, notify, call, close };
}
const TOOLS = 'edit_layout inspect_diagram render_diagram tidy_diagram';
const names = ({ result }) =>
  result?.tools
    ?.map((tool) => tool.name)
    .sort()
    .join(' ');

const client = { name: 'test', version: '1' };
const mcp = await connect();
const hello = await mcp.send('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: client });
mcp.notify('notifications/initialized');
ok('the MCP server explains layouts', hello.result?.instructions?.includes('# Mermade layouts'), hello);
const tools = await mcp.send('tools/list');
ok('and lists its tools', names(tools) === TOOLS, tools);
const seen = await mcp.call('inspect_diagram', { file: 'good.md' });
ok('a model can read a diagram', seen.content[0].text.includes('card a 0,0 160x80'), seen);
const edits = [
  { card: 'b', side: 'right', of: 'a', gap: 170, height: null },
  { arrow: 'a->b#0', from: 'top', to: 'top-20', lane: -40 },
];
const edited = await mcp.call('edit_layout', { file: 'good.md', edits });
ok(
  'change it, and see the result',
  edited.content[0].text.endsWith('no problems') && edited.content[1]?.mimeType === 'image/png',
  edited.content[0],
);
ok(
  'which is saved',
  /%% mermade layout 2\n.*\n {2}%% @b 330,\S+ 200x\n {2}%% @a->b#0 top>top-20 lane=-40\n/.test(read('good.md')),
  read('good.md'),
);
writeFileSync(join(OUT, 'cli-mcp.png'), Buffer.from(edited.content[1].data, 'base64'));
const saved = read('good.md');
const wrong = await mcp.call('edit_layout', {
  file: 'good.md',
  edits: [
    { card: 'b', x: 1 },
    { card: 'nope', x: 1 },
  ],
});
ok(
  'nothing is saved if one edit fails',
  wrong.isError && wrong.content[0].text.startsWith('Edit 2: ') && read('good.md') === saved,
  wrong,
);
const away = await mcp.call('render_diagram', { file: '../../other.md' });
ok('files elsewhere are refused', away.isError && /is outside|doesn't exist/.test(away.content[0].text), away);
ok('it ends with its client', (await mcp.close()) === 0);

const modern = await connect({
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': client,
  'io.modelcontextprotocol/clientCapabilities': {},
});
// Only the new protocol has this request.
const found = await modern.send('server/discover');
const listed = await modern.send('tools/list');
ok('it also speaks the 2026 protocol', found.result?.supportedVersions.includes('2026-07-28') && names(listed) === TOOLS, found);
await modern.close();
