/** `npx mermade`: packs it, installs the package in an empty folder, and uses it on a throwaway repository. */
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadSample, makeRepository, noProblems, ok, OUT as out, ROOT, tempFolder } from './support.mjs';
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const work = tempFolder('cli'),
  dir = join(work, 'repo'),
  install = join(work, 'install'),
  options = { stdio: 'pipe' };
const { mermaid } = await loadSample();
makeRepository(dir, {
  'README.md': `# Demo\n\n## Chat flow\n\n\`\`\`mermaid\n${mermaid}\`\`\`\n\n\`\`\`mermaid\nsequenceDiagram\n A->>B: hi\n\`\`\`\n\nThe end\n`,
  'docs/other.md': '# Other\n\n- item\n\n  ```mermaid\n  graph TD\n    x --> y\n  ```\n',
});
mkdirSync(install);
execSync(`npm pack --ignore-scripts --pack-destination "${work}"`, { cwd: ROOT, ...options });
writeFileSync(join(install, 'package.json'), '{}');
execSync(
  `npm install --offline --no-audit --no-fund "${join(
    work,
    readdirSync(work).find((f) => f.endsWith('.tgz')),
  )}"`,
  { cwd: install, ...options },
);
ok(
  'installs without dependencies',
  readdirSync(join(install, 'node_modules'))
    .filter((f) => !f.startsWith('.'))
    .join() === 'mermade',
);
const server = spawn(process.execPath, [join(install, 'node_modules/mermade/dist-cli/cli.js'), '--no-open', '--port', '0'], {
  cwd: join(dir, 'docs'),
});
process.on('exit', () => server.kill());
const url = await new Promise((resolve) =>
  server.stdout.on('data', (data) => {
    const found = /http:\S+/.exec(data);
    if (found) resolve(found[0]);
  }),
);
const rd = (f) => readFileSync(`${dir}/${f}`, 'utf8');
const b = await chromium.launch({ channel: 'chrome', headless: true }),
  p = await b.newPage({ viewport: { width: 1440, height: 860 } });
p.setDefaultTimeout(6000);
const logs = [];
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(m.text()));
p.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));
const dialogs = [];
let accept = true;
p.on('dialog', (d) => {
  dialogs.push(d.message());
  return accept ? d.accept() : d.dismiss();
});
const status = () =>
    p
      .getByRole('status')
      .filter({ hasText: /saved|changes|layout|Saving/i })
      .first()
      .textContent(),
  save = () => p.getByRole('button', { name: 'Save', exact: true }),
  alert = async () => (await p.getByRole('alert').allTextContents()).join(),
  wait = (n) => p.waitForTimeout(n);
const drag = async (id, dx, dy) => {
  const r = await p.locator(`[data-id="${id}"]`).boundingBox();
  await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await p.mouse.down();
  await p.mouse.move(r.x + r.width / 2 + dx, r.y + r.height / 2 + dy, { steps: 8 });
  await p.mouse.up();
  await wait(150);
};
const settled = async () => {
  await wait(100);
  await p.waitForFunction(() => ![...document.querySelectorAll('[role=status]')].some((n) => n.textContent === 'Saving…'));
  await wait(100);
};
const T = (id) => p.locator(`[data-id="${id}"]`).evaluate((n) => n.style.transform);
await p.goto(url);
await p.locator('li').first().waitFor();
const items = await p.locator('li').allTextContents();
ok(
  'lists both flowcharts, not the sequence diagram',
  items.length === 2 && items[0].includes('Chat flow') && items.every((i) => i.includes('No layout yet')),
  items,
);
await p.screenshot({ path: `${out}/cli-list.png` });
const md0 = rd('README.md');
await p.locator('li a').first().click();
await p.locator('.react-flow__edge').first().waitFor({ state: 'attached' });
await wait(500);
ok('opening writes nothing', rd('README.md') === md0 && !existsSync(`${dir}/.mermade`));
ok('opening is not a change', /No layout yet/.test(await status()), await status());
ok('name suggested', (await p.getByLabel('Diagram name').inputValue()) === 'chat-flow');
await drag('packing', 60, 120);
ok('unsaved shown', /Unsaved/.test(await status()));
await p.screenshot({ path: `${out}/cli-edit.png` });
const t = await T('packing');
const hb = await p.locator('aside h2').boundingBox(),
  lb = await p.locator('aside label').first().boundingBox();
ok('inspector heading clear of the fields', hb.height > 14 && lb.y >= hb.y + hb.height, [hb, lb]);
accept = false;
await p.getByRole('link', { name: 'All diagrams' }).click();
await wait(300);
ok(
  'asks before leaving, and stays',
  dialogs.length === 1 && (await p.locator('.react-flow').count()) === 1 && p.url().includes('file='),
);
accept = true;
await p.keyboard.press('Meta+s');
await settled();
ok('Cmd+S saves', /^Saved$/.test(await status()), [await status(), await alert()]);
ok(
  'Markdown gains only the name',
  rd('README.md') === md0.replace('```mermaid\nflowchart LR', '```mermaid\n%% mermade: chat-flow\nflowchart LR'),
  execSync('git diff --stat', { cwd: dir }).toString(),
);
const l1 = JSON.parse(rd('.mermade/layouts/chat-flow.json'));
ok('layout written', Object.keys(l1.nodes).length === 8 && !l1.viewport && !l1.diagramId, l1);
writeFileSync(`${dir}/.mermade/styles.json`, JSON.stringify({ version: 1, colors: { canvas: '#102030' } }));
await p.reload();
await p.locator('.react-flow__edge').first().waitFor({ state: 'attached' });
await wait(500);
ok('reopens as saved', (await T('packing')) === t && /^Saved$/.test(await status()) && (await save().isDisabled()), [
  t,
  await T('packing'),
  await status(),
]);
await p.getByRole('tab', { name: 'Styles' }).click();
ok(
  'shared repo colors applied',
  (await p.locator('.react-flow').evaluate((n) => getComputedStyle(n).backgroundColor)) === 'rgb(16, 32, 48)',
);
await p.getByRole('tab', { name: 'Mermaid' }).click();
// Somebody else edits the file.
writeFileSync(`${dir}/README.md`, rd('README.md').replace('Payment service', 'Billing service'));
await drag('payment', 0, 60);
await save().click();
await settled();
const md2 = rd('README.md');
ok(
  'conflict refused and explained',
  (await alert()).includes('was changed in README.md') && md2.includes('Billing service'),
  await alert(),
);
await p.screenshot({ path: `${out}/cli-conflict.png` });
await p.getByRole('button', { name: 'Reload', exact: true }).click();
await wait(700);
ok(
  'reload shows the new text',
  (await p.locator('[data-id=payment]').textContent()).includes('Billing service') && /^Saved$/.test(await status()),
  await status(),
);
await p.click('.cm-content');
await p.keyboard.press('Meta+ArrowDown');
await p.keyboard.type('\n  delivery -->');
await wait(400);
await save().click();
await settled();
ok('syntax error not saved', (await alert()).includes('syntax error') && rd('README.md') === md2, await alert());
await p.keyboard.press('Meta+ArrowDown');
await p.click('.cm-content');
await p.keyboard.press('Meta+ArrowDown');
await p.keyboard.type(' decode');
await wait(500);
await save().click();
await settled();
ok(
  'source edit saved',
  rd('README.md') === md2.replace('invoice --> delivery\n', 'invoice --> delivery\n    delivery --> decode\n'),
  await alert(),
);
ok('new node placed and saved', !!JSON.parse(rd('.mermade/layouts/chat-flow.json')).nodes.decode?.position);
// Sharing a look with every diagram in the repository.
const inspector = p.getByRole('complementary', { name: 'Inspector' }),
  styles = () => JSON.parse(rd('.mermade/styles.json')),
  mine = () => JSON.parse(rd('.mermade/layouts/chat-flow.json')),
  radius = async (value) => {
    await inspector.getByLabel('Corner radius').fill(value);
    await p.keyboard.press('Enter');
    await wait(200);
  };
await p.locator('[data-id=packing]').click();
await radius('3');
await inspector.getByRole('button', { name: 'Use for all diagrams' }).scrollIntoViewIfNeeded();
await p.screenshot({ path: `${out}/cli-share.png` });
await inspector.getByRole('button', { name: 'Use for all diagrams' }).click();
ok('sharing waits for a save', styles().styles === undefined && /Unsaved/.test(await status()), styles());
await save().click();
await settled();
ok('shared style saved once', styles().styles?.orangeCard?.radius === 3 && mine().styles === undefined, [
  styles(),
  mine().styles,
  await alert(),
]);
await radius('5');
ok('a difference is pointed out', (await inspector.textContent()).includes('differs from the look shared'));
writeFileSync(`${dir}/.mermade/styles.json`, JSON.stringify({ version: 1, styles: { orangeCard: { radius: 4 } } }));
await inspector.getByRole('button', { name: 'Update for all diagrams' }).click();
await save().click();
await settled();
ok(
  'shared conflict refused',
  (await alert()).includes('styles.json was changed') && styles().styles.orangeCard.radius === 4,
  await alert(),
);
accept = true;
await p.getByRole('button', { name: 'Reload', exact: true }).click();
await wait(700);
await p.locator('summary', { hasText: 'Theme' }).click();
await p.getByLabel('Canvas', { exact: true }).fill('#203040');
await p.keyboard.press('Enter');
await wait(200);
await p.getByRole('button', { name: 'Use for all diagrams' }).click();
ok('colors shared', (await p.getByRole('group', { name: 'Sharing' }).first().textContent()).includes('Used by all diagrams'));
await p.screenshot({ path: `${out}/cli-colors.png` });
await p.keyboard.press('Escape');
await save().click();
await settled();
ok('shared colors saved', JSON.stringify(styles().colors).includes('#203040') && mine().colors === undefined, [
  styles(),
  await alert(),
]);
await p.getByRole('link', { name: 'All diagrams' }).click();
await p.locator('li').first().waitFor();
await wait(300);
const after = await p.locator('li').allTextContents();
ok('list updated', after[0].includes('chat-flow') && after[0].includes('Layout saved'), after);
await p.locator('li a').nth(1).click();
await p.locator('.react-flow__node').first().waitFor();
await wait(400);
await p.locator('[data-id=x]').click();
await inspector.getByLabel('Style', { exact: true }).selectOption('orangeCard');
await wait(300);
const look = (selector, name) => p.locator(selector).evaluate((n, name) => getComputedStyle(n)[name], name);
ok(
  'another diagram uses the shared look',
  (await look('[data-id=x] [data-style]', 'borderTopLeftRadius')) === '4px' &&
    (await look('.react-flow', 'backgroundColor')) === 'rgb(32, 48, 64)',
  [await look('[data-id=x] [data-style]', 'borderTopLeftRadius'), await look('.react-flow', 'backgroundColor')],
);
// A diagram can leave the shared theme, and then share its own.
await p.locator('summary', { hasText: 'Theme' }).click();
await p.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Forest' }).click();
await wait(200);
ok(
  'own theme replaces the shared look',
  (await look('[data-id=x] [data-style]', 'backgroundColor')) === 'rgb(240, 247, 234)' &&
    (await look('[data-id=x] [data-style]', 'borderTopLeftRadius')) === '12px',
);
await p.getByRole('button', { name: 'Update for all diagrams' }).click();
ok(
  'theme can be shared',
  (await p.getByRole('group', { name: 'Sharing' }).first().textContent()).includes('Used by all diagrams'),
);
await p.keyboard.press('Escape');
await p.getByLabel('Diagram name').fill('chat-flow');
await save().click();
await settled();
ok('taken name refused', (await alert()).includes('already called'), await alert());
ok('docs file untouched', execSync('git status --short docs', { cwd: dir }).toString() === '');
ok('nothing in browser storage', (await p.evaluate(() => localStorage.length)) === 0);
noProblems(logs.filter((l) => !/409/.test(l)));
await b.close();
server.kill();
