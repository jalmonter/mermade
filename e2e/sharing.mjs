/** Shared styles and refused saves in the VS Code extension, in a repository with two diagrams. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { makeRepository, noProblems, ok, OUT as out, tempFolder } from './support.mjs';
import { openVsCode } from './vscodeWindow.mjs';

const D = tempFolder('share'),
  dir = join(D, 'repo');
const chat = 'flowchart LR\n  a["Billing"]:::orangeCard --> b["Shop"]';
makeRepository(dir, {
  'README.md': `# Demo\n\n## Chat flow\n\n\`\`\`mermaid\n${chat}\n\`\`\`\n`,
  'docs/other.md': '# Other\n\n```mermaid\nflowchart LR\n  x[X]:::orangeCard --> y[Y]\n```\n',
  '.mermade/styles.json': '{ "version": 3, "colors": { "light": { "canvas": "#102030" }, "dark": { "canvas": "#102030" } } }',
});
const rd = (f) => readFileSync(join(dir, f), 'utf8');
const styles = () => JSON.parse(rd('.mermade/styles.json')),
  mine = () => JSON.parse(rd('.mermade/layouts/chat-flow.json'));
const { page: p, quit } = await openVsCode(D, dir);
p.setDefaultTimeout(10_000);
const logs = [];
p.on('console', (m) => /mermade/i.test(m.text()) && m.type() === 'error' && logs.push(m.text().slice(0, 300)));

const until = async (check) => {
  for (const end = Date.now() + 10_000; Date.now() < end;) {
    if (await check().catch(() => false)) return true;
    await p.waitForTimeout(100);
  }
  return false;
};
const eventually = async (name, check, detail = async () => '') => {
  const passed = await until(check);
  ok(name, passed, passed ? '' : await detail().catch(String));
};
/** The editor page that shows a card. */
const editorWith = async (id) => {
  let found;
  await until(async () => {
    for (const frame of p.frames()) {
      if (
        await frame
          .locator(`#root[data-diagram] [data-id="${id}"]`)
          .isVisible()
          .catch(() => false)
      )
        found = frame;
    }
    return found;
  });
  if (!found) throw new Error(`No editor shows ${id}.`);
  return found;
};
try {
  const lens = p.locator('.codelens-decoration a', { hasText: 'Edit layout' });
  await lens.first().click({ timeout: 40_000 });
  let f = await editorWith('a');
  const inspector = () => f.getByRole('complementary', { name: 'Inspector' }),
    status = async () => (await f.getByRole('status').allTextContents()).join('|'),
    alert = async () => (await f.getByRole('alert').allTextContents()).join(),
    messages = async () => [await status(), await alert()],
    save = () => f.getByRole('button', { name: 'Save', exact: true }).click(),
    saved = async () => (await status()).includes('Saved') && !(await alert()),
    css = (selector, name) => f.locator(selector).evaluate((n, name) => getComputedStyle(n)[name], name),
    sharing = () => f.getByRole('group', { name: 'Sharing' }).first().textContent();
  const radius = async (value) => {
    await inspector().getByLabel('Corner radius').fill(value);
    await p.keyboard.press('Enter');
  };
  const reload = async () => {
    await f.getByRole('button', { name: 'Reload', exact: true }).click();
    const confirm = p.locator('.monaco-dialog-box .monaco-button', { hasText: 'Reload' }).first();
    await confirm.click();
  };

  await eventually('shared colors applied', async () => (await css('.react-flow', 'backgroundColor')) === 'rgb(16, 32, 48)');
  ok('name suggested', (await f.getByLabel('Diagram name').inputValue()) === 'chat-flow');
  await f.locator('[data-id=a]').click();
  await radius('3');
  await inspector().getByRole('button', { name: 'Use for all diagrams' }).click();
  await eventually('sharing waits for a save', async () => /Unsaved/.test(await status()) && styles().styles === undefined);
  await save();
  await eventually(
    'shared style saved once',
    async () => styles().styles?.orangeCard?.radius === 3 && mine().styles === undefined && (await saved()),
    messages,
  );
  await radius('5');
  await eventually('a difference is pointed out', async () =>
    (await inspector().textContent()).includes('differs from the look shared'),
  );

  // Somebody else changes the shared styles, and then the text.
  writeFileSync(
    join(dir, '.mermade/styles.json'),
    JSON.stringify({ ...styles(), styles: { orangeCard: { radius: 4 } } }, null, 2),
  );
  await inspector().getByRole('button', { name: 'Update for all diagrams' }).click();
  await save();
  await eventually(
    'shared conflict refused',
    async () => (await alert()).includes('styles.json was changed') && styles().styles.orangeCard.radius === 4,
    messages,
  );
  await reload();
  await eventually(
    'reload shows the new styles',
    async () => (await css('[data-id=a] [data-style]', 'borderTopLeftRadius')) === '4px',
  );
  await f.locator('[data-id=a]').click();
  await radius('6');
  writeFileSync(join(dir, 'README.md'), rd('README.md').replace('Shop', 'Store'));
  // VS Code's own copy of the file follows a moment later.
  await p.waitForTimeout(1000);
  await save();
  await eventually(
    'text conflict refused',
    async () => (await alert()).includes('was changed in README.md') && rd('README.md').includes('Store'),
    messages,
  );
  await reload();
  await eventually('reload shows the new text', async () => (await f.locator('[data-id=b]').textContent()).includes('Store'));

  // Shortcuts on the canvas, which VS Code passes on to the page.
  const text = () => f.locator('.cm-content').innerText();
  await f.locator('[data-id=b]').click();
  // What VS Code's Copy and Paste do in a page. The commands themselves need this window to be in front.
  await f.evaluate(() => document.execCommand('copy'));
  await f.evaluate(() => document.execCommand('paste'));
  await eventually('cards can be copied and pasted', async () => (await text()).includes('b2["Store"]'), text);
  await p.keyboard.press('Meta+d');
  await eventually('and duplicated', async () => (await text()).includes('b3["Store"]'), text);
  await p.keyboard.press('Tab');
  await until(() => f.locator('.react-flow textarea').isVisible());
  await p.keyboard.type('Typed');
  await p.keyboard.press('Enter');
  await eventually('Tab adds a card to type in', async () => (await text()).includes('["Typed"]'), text);
  for (let i = 0; i < 4; i++) await f.getByRole('button', { name: 'Undo' }).click();
  await eventually('and undone', async () => !(await text()).includes('b2'), text);

  // Links go to the web editor, since VS Code has no address of its own.
  const share = async (name) => {
    await f.locator('summary', { hasText: 'Export' }).click();
    await f.getByRole('button', { name, exact: true }).click();
    await until(async () =>
      (await f.getByTestId('news').innerText()).startsWith(name.split(' ')[1] === 'link' ? 'Link' : 'Image'),
    );
  };
  await share('Copy link');
  const link = await f.evaluate(() => navigator.clipboard.readText());
  ok('a link can be copied', link.startsWith('https://jalmonter.github.io/mermade/#diagram='), link.slice(0, 80));
  const packed = JSON.parse(inflateRawSync(Buffer.from(link.split('#diagram=')[1], 'base64url')).toString());
  ok('with this diagram', packed.mermaid.includes('Billing'), packed.mermaid);
  await share('Copy image');
  const types = await f.evaluate(async () => (await navigator.clipboard.read()).flatMap((item) => item.types));
  ok('and an image', types.includes('image/png'), types);

  const before = rd('README.md');
  await f.locator('.cm-line').first().click();
  await f.locator('.cm-content').press('Meta+ArrowDown');
  await p.keyboard.type('\n  b -->');
  await save();
  await eventually(
    'syntax error not saved',
    async () => (await alert()).includes('syntax error') && rd('README.md') === before,
    messages,
  );
  await f.locator('.cm-content').press('Meta+ArrowDown');
  await p.keyboard.type(' c');
  await until(() => f.locator('[data-id=c]').isVisible());
  // New cards are measured, and then placed.
  await until(async () => (await f.locator('.react-flow__node-card > .opacity-0').count()) === 0);
  await save();
  await eventually(
    'fixed text saved, with the new card placed',
    async () => rd('README.md').includes('  b --> c\n```') && Boolean(mine().nodes.c?.position) && (await saved()),
    messages,
  );

  await f.locator('summary', { hasText: 'Theme' }).click();
  await f.getByLabel('Canvas', { exact: true }).fill('#203040');
  await p.keyboard.press('Enter');
  await f.getByRole('button', { name: 'Update for all diagrams' }).click();
  await eventually('colors shared', async () => (await sharing()).includes('Used by all diagrams'), sharing);
  await p.screenshot({ path: `${out}/vsc-share.png` });
  await p.keyboard.press('Escape');
  await save();
  await eventually(
    'shared colors saved',
    async () => JSON.stringify(styles().colors).includes('#203040') && mine().colors === undefined && (await saved()),
    messages,
  );

  await p.keyboard.press('Meta+p');
  await p.locator('.quick-input-widget input').first().fill('other.md');
  await p.locator('.quick-input-list .monaco-list-row', { hasText: 'other.md' }).first().click();
  await lens.first().click();
  f = await editorWith('x');
  const look = async () => [
    await css('[data-id=x] [data-style]', 'borderTopLeftRadius'),
    await css('.react-flow', 'backgroundColor'),
  ];
  await eventually('another diagram uses the shared look', async () => (await look()).join() === '4px,rgb(32, 48, 64)', look);
  // A diagram can leave the shared theme, and then share its own.
  await f.locator('summary', { hasText: 'Theme' }).click();
  await f.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Forest' }).click();
  await eventually(
    'own theme replaces the shared look',
    async () =>
      (await css('[data-id=x] [data-style]', 'backgroundColor')) === 'rgb(240, 247, 234)' && (await look())[0] === '12px',
    look,
  );
  await f.getByRole('button', { name: 'Update for all diagrams' }).click();
  await eventually('theme can be shared', async () => (await sharing()).includes('Used by all diagrams'), sharing);
  await p.keyboard.press('Escape');
  await f.getByLabel('Diagram name').fill('chat-flow');
  const other = rd('docs/other.md');
  await save();
  await eventually(
    'taken name refused',
    async () => (await alert()).includes('already called') && rd('docs/other.md') === other,
    messages,
  );
} catch (error) {
  ok('runs to the end', false, error.message.slice(0, 700));
  await p.screenshot({ path: `${out}/vsc-share-error.png` }).catch(() => {});
}
noProblems(logs);
quit();
