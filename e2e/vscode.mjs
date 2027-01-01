/** The VS Code extension, in a separate VS Code with a temporary profile and a throwaway repository. */
import { join } from 'node:path';
import { KEYS, loadSample, makeRepository, noProblems, ok, OUT as out, tempFolder } from './support.mjs';
import { openVsCode } from './vscodeWindow.mjs';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const D = tempFolder('vsc'),
  dir = join(D, 'repo');
const { mermaid } = await loadSample();
makeRepository(dir, {
  'README.md': `# Demo\n\n## Chat flow\n\n\`\`\`mermaid\n${mermaid}\`\`\`\n\n\`\`\`mermaid\nsequenceDiagram\n A->>B: hi\n\`\`\`\n\nThe end\n`,
});
const rd = (f) => readFileSync(`${dir}/${f}`, 'utf8');
const { page: p, quit } = await openVsCode(D, dir);
p.setDefaultTimeout(8000);
/** Passes as soon as the check does. Fixed pauses are too short on a slow computer. */
const eventually = async (name, check, detail = () => '') => {
  let passed = false;
  for (const end = Date.now() + 10_000; !passed && Date.now() < end;) {
    passed = await check().catch(() => false);
    if (!passed) await p.waitForTimeout(100);
  }
  ok(name, passed, passed ? '' : await detail());
};
const wait = (n) => p.waitForTimeout(n),
  logs = [];
p.on('console', (m) => /mermade/i.test(m.text()) && m.type() === 'error' && logs.push(m.text().slice(0, 300)));
try {
  await p.waitForSelector('.monaco-editor .view-line', { timeout: 30000 });
  const lens = p.locator('.codelens-decoration a', { hasText: 'Edit diagram' });
  await lens.first().waitFor({ timeout: 20000 });
  // VS Code refreshes the links while it starts, and shows them as plain text until they can be clicked again.
  const links = p.locator('.codelens-decoration', { hasText: 'Edit diagram' });
  await eventually(
    'link above the flowchart only',
    async () => (await links.count()) === 1,
    async () => await links.count(),
  );
  // Text in one color is one element, and colors arrive a moment after the text.
  const colorOf = (text) =>
    p
      .locator('.view-line span span', { hasText: text })
      .first()
      .evaluate((n) => getComputedStyle(n).color, undefined, { timeout: 10000 })
      .catch(() => undefined);
  const [keyword, style] = [await colorOf(/^flowchart$/), await colorOf(/^mainCard$/)];
  ok('flowcharts are highlighted in Markdown', keyword && style && keyword !== style, [keyword, style]);
  await p.screenshot({ path: `${out}/vsc-markdown.png` });
  const md0 = rd('README.md');
  await lens.first().click({ timeout: 20000 });
  const frame = async () => {
    for (let i = 0; i < 60; i++) {
      for (const f of p.frames())
        if (
          (await f
            .locator('#root[data-diagram]')
            .count()
            .catch(() => 0)) &&
          (await f
            .locator('.react-flow__edge')
            .count()
            .catch(() => 0))
        )
          return f;
      await wait(200);
    }
    throw new Error(
      'no editor page: ' +
        p
          .frames()
          .map((f) => f.url().slice(0, 80))
          .join(' | '),
    );
  };
  let f = await frame();
  await wait(600);
  await eventually('opens with all cards', async () => (await f.locator('.react-flow__node').count()) === 8);
  const mdTab = p.locator('.tab', { hasText: 'README.md' }),
    groups = p.locator('.editor-group-container');
  await eventually(
    'replaces the Markdown tab',
    async () => (await mdTab.count()) === 0 && (await groups.count()) === 1,
    async () => [await mdTab.count(), await groups.count()],
  );
  const overlap = await f.evaluate(() => {
    const [title, undo] = ['header [role=status]', 'header [aria-label=Undo]'].map((q) =>
      document.querySelector(q).getBoundingClientRect(),
    );
    return title.right > undo.left && title.bottom > undo.top;
  });
  ok('the title leaves room for the buttons', !overlap);
  ok('no page padding', (await f.evaluate(() => getComputedStyle(document.body).padding)) === '0px');
  ok('opening writes nothing', rd('README.md') === md0 && !existsSync(`${dir}/.mermade`));
  await p.screenshot({ path: `${out}/vsc-open.png` });
  const status = async () => (await f.getByRole('status').allTextContents()).join('|'),
    T = (id) => f.locator(`[data-id="${id}"]`).evaluate((n) => n.style.transform),
    alert = async () => (await f.getByRole('alert').allTextContents()).join();
  /** Where something is once it stops moving. Opening and closing tabs resizes the page, which moves the cards. */
  const still = async (target) => {
    let box = await target.boundingBox();
    for (let same = 0, i = 0; same < 5 && i < 100; i++) {
      await wait(100);
      const next = await target.boundingBox();
      same = JSON.stringify(next) === JSON.stringify(box) ? same + 1 : 0;
      box = next;
    }
    return box;
  };
  const drag = async (id, dx, dy) => {
    const r = await still(f.locator(`[data-id="${id}"]`));
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await p.mouse.down();
    await p.mouse.move(r.x + r.width / 2 + dx, r.y + r.height / 2 + dy, { steps: 8 });
    await p.mouse.up();
    await wait(250);
  };
  const settled = async () => {
    await wait(200);
    for (let i = 0; i < 40 && /Saving/.test(await status()); i++) await wait(100);
    await wait(200);
  };
  const region = f.getByRole('region', { name: 'Toolbox' });
  const toggle = region.getByRole('button', { name: 'Add', exact: true });
  const wasOpen = (await toggle.getAttribute('aria-expanded')) === 'true';
  if (!wasOpen) await toggle.click();
  const pane = await still(f.locator('.react-flow'));
  const from = await still(f.getByRole('button', { name: 'Add Plain card', exact: true }));
  const to = [pane.x + pane.width * 0.7, pane.y + pane.height * 0.7];
  await p.mouse.move(from.x + 10, from.y + 10);
  await p.mouse.down();
  await p.mouse.move(...to, { steps: 8 });
  await p.screenshot({ path: `${out}/vsc-toolbox.png` });
  await p.mouse.up();
  await eventually('a card dragged from the toolbox stays where it is dropped', async () => {
    const box = await f.locator('[data-id=card1]').boundingBox();
    return Math.abs(box.x + box.width / 2 - to[0]) < 14 && Math.abs(box.y + box.height / 2 - to[1]) < 14;
  });
  await f.getByRole('button', { name: 'Undo' }).click();
  await eventually('and can be undone', async () => (await f.locator('.react-flow__node').count()) === 8);
  if (!wasOpen) await toggle.click();
  const t0 = await T('packing');
  await drag('packing', 20, 60);
  await eventually('drag works', async () => (await T('packing')) !== t0 && /Unsaved/.test(await status()), status);
  const t1 = await T('packing');
  await p.keyboard.press('ControlOrMeta+z');
  await wait(300);
  await eventually(
    'Cmd+Z undoes one step on the canvas',
    async () => (await T('packing')) === t0 && rd('README.md') === md0,
    async () => [t0, await T('packing')],
  );
  await p.keyboard.press('ControlOrMeta+Shift+z');
  await wait(300);
  await eventually('redo', async () => (await T('packing')) === t1);
  await p.keyboard.press('ControlOrMeta+s');
  await settled();
  const withoutLayout = (text) => text.replace(/\n\n  %% mermade layout 1.*(?:\n  %% .*)+/, '');
  await eventually(
    'Cmd+S saves the layout inside the block, and nothing else',
    async () =>
      rd('README.md').includes('\n  %% @packing ') &&
      withoutLayout(rd('README.md')) === md0 &&
      !existsSync(`${dir}/.mermade`) &&
      /Saved/.test(await status()),
    async () => [await status(), await alert()],
  );
  ok('the layout is hidden from the text', !(await f.locator('.cm-content').innerText()).includes('%% mermade'));
  const saved = rd('README.md');
  await f.locator('button', { hasText: 'README.md' }).click();
  await wait(900);
  await eventually('file name shows the text beside it', async () => (await mdTab.count()) === 1 && (await groups.count()) === 2);
  // Type above the diagram in the Markdown, and leave it unsaved.
  await p.locator('.editor-group-container').last().locator('.view-line').first().click();
  await p.keyboard.press(KEYS.start);
  await p.keyboard.type('Draft ');
  await wait(900);
  await lens.first().click();
  await wait(700);
  ok('tab with unsaved edits stays', (await mdTab.count()) === 1);
  await drag('payment', 0, 40);
  const right = await f.getByRole('button', { name: 'Save', exact: true }).evaluate((n) => n.getBoundingClientRect().right);
  const width = await f.evaluate(() => innerWidth);
  ok('Save is visible in a narrow pane', width < 500 && right <= width, [right, width]);
  for (const name of ['Theme', 'Arrange', 'Export']) {
    await f.locator('summary', { hasText: name }).click();
    const box = await f.locator('details[open] > div').evaluate((n) => n.getBoundingClientRect().toJSON());
    ok(`${name} menu fits in a narrow pane`, box.left >= 0 && box.right <= width, [box, width]);
    await p.screenshot({ path: `${out}/vsc-narrow-${name}.png` });
    await f.locator('summary', { hasText: name }).click();
  }
  // The middle of the text can be scrolled out of sight.
  await f.locator('.cm-line').first().click();
  await f.locator('.cm-content').press(KEYS.end);
  await p.keyboard.type('\n  delivery --> decode');
  await wait(600);
  await eventually('typing in the page editor', async () => (await f.locator('[data-id=decode]').count()) === 1);
  await f.getByRole('button', { name: 'Save', exact: true }).click();
  await settled();
  const shown = await p.locator('.editor-group-container').last().locator('.view-lines').innerText();
  await eventually(
    'source change lands in the open document, unsaved like the rest',
    async () => rd('README.md') === saved && /Saved/.test(await status()) && (await p.locator('.tab.dirty').count()) === 1,
    async () => [await status(), await alert(), shown.slice(0, 80)],
  );
  await p.locator('.editor-group-container').last().locator('.view-line').first().click();
  await p.keyboard.press('ControlOrMeta+s');
  await wait(800);
  await eventually(
    'saving in VS Code writes both edits',
    async () => rd('README.md').startsWith('Draft # Demo') && rd('README.md').includes('delivery --> decode'),
    async () => rd('README.md').slice(0, 60),
  );
  await p.screenshot({ path: `${out}/vsc-saved.png` });
  await p.keyboard.press('ControlOrMeta+z');
  await wait(500);
  // The editor only draws the lines in view, so look at the file.
  await p.keyboard.press('ControlOrMeta+s');
  await eventually('VS Code can undo the source change', async () => !rd('README.md').includes('decode'));
  await p.keyboard.press('ControlOrMeta+Shift+z');
  await p.keyboard.press('ControlOrMeta+s');
  await eventually('and redo it', async () => rd('README.md').includes('decode'));
  await eventually('with nothing left to save', async () => (await p.locator('.tab.dirty').count()) === 0);
  // Same diagram again: no second tab. Conflict, then reload with a VS Code dialog.
  await lens.first().click();
  await wait(600);
  await eventually(
    'same diagram reuses its tab, and replaces the text again',
    async () => (await p.locator('.tab', { hasText: 'Layout:' }).count()) === 1 && (await mdTab.count()) === 0,
  );
  writeFileSync(`${dir}/README.md`, rd('README.md').replace('mermade layout 1', '$& grid=8'));
  // VS Code's own copy of the file follows a moment later.
  await wait(1000);
  await drag('payment', 0, 40);
  await f.getByRole('button', { name: 'Save', exact: true }).click();
  await settled();
  await eventually(
    'conflict refused',
    async () => (await alert()).includes('was changed in README.md'),
    async () => await alert(),
  );
  await f.getByRole('button', { name: 'Reload', exact: true }).click();
  await wait(400);
  await p.locator('.monaco-dialog-box .monaco-button', { hasText: 'Reload' }).first().click();
  await wait(1200);
  f = await frame();
  await eventually(
    'reload asks, then shows the file',
    async () => /Saved/.test(await status()) && !(await alert()),
    async () => [await status(), await alert()],
  );
  await f.locator('button', { hasText: 'Classic' }).click();
  await f.locator('[data-testid=classic-view] img').waitFor();
  await wait(300);
  await eventually(
    'classic view',
    async () => await f.locator('[data-testid=classic-view] img').evaluate((i) => i.naturalWidth > 300),
  );
  await f.locator('button', { hasText: 'Interactive' }).click();
  await f.locator('summary', { hasText: 'Export' }).click();
  await f.locator('button', { hasText: 'PNG image' }).click();
  await p.locator('.quick-input-widget:visible input').first().waitFor();
  await wait(400);
  await p.keyboard.press('Enter');
  await wait(1500);
  await eventually(
    'PNG export',
    async () => existsSync(`${dir}/diagram.png`) && readFileSync(`${dir}/diagram.png`).readUInt32BE(16) > 1000,
    async () => existsSync(`${dir}/diagram.png`),
  );
  // Close with unsaved changes.
  const before = rd('README.md');
  await drag('invoice', 0, 60);
  await wait(300);
  await p.locator('.tab', { hasText: 'Layout:' }).locator('.tab-actions .action-label').first().click();
  await wait(800);
  const toast = p.locator('.notification-list-item', { hasText: 'unsaved changes' });
  await eventually('closing offers to save', async () => (await toast.count()) === 1);
  await p.screenshot({ path: `${out}/vsc-toast.png` });
  await toast.locator('.monaco-button', { hasText: 'Save' }).click();
  await wait(1200);
  await eventually(
    'and saving then works',
    async () => rd('README.md') !== before && withoutLayout(rd('README.md')) === withoutLayout(before),
  );
} catch (e) {
  ok('runs to the end', false, e.message.slice(0, 700));
  await p.screenshot({ path: `${out}/vsc-error.png` }).catch(() => {});
}
noProblems(logs);
quit();
