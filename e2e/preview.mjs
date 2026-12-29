/** Mermade's diagrams in VS Code's own Markdown preview. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSample, makeRepository, noProblems, ok, OUT, tempFolder } from './support.mjs';
import { openVsCode } from './vscodeWindow.mjs';

const D = tempFolder('preview');
const dir = join(D, 'repo');
const { mermaid } = await loadSample();
const layoutFile = '.mermade/layouts/chat-flow.json';
const layout = (x) => JSON.stringify({ version: 3, nodes: { new_order: { position: { x, y: 300 } } }, edges: {} });
const block = (text) => `\`\`\`mermaid\n${text.trimEnd()}\n\`\`\`\n`;
makeRepository(dir, {
  'README.md': [
    '# Demo\n\nSome **bold** words.\n',
    block(`%% mermade: chat-flow\n${mermaid}`),
    '| a | b |\n|---|---|\n| 1 | 2 |\n',
    block('flowchart LR\n  plain --> drawing'),
    block('%% mermade: lost\nflowchart LR\n  x --> y'),
    block('sequenceDiagram\n  A->>B: hi'),
    'The end\n',
  ].join('\n'),
  [layoutFile]: layout(0),
});
const { page: p, quit } = await openVsCode(D, dir);
p.setDefaultTimeout(10_000);
const problems = [];
p.on('console', (m) => m.type() === 'error' && /mermade/i.test(m.text()) && problems.push(m.text().slice(0, 300)));

const eventually = async (name, check) => {
  let result;
  for (const end = Date.now() + 15_000; !result && Date.now() < end;) {
    result = await check().catch(() => false);
    if (!result) await p.waitForTimeout(100);
  }
  ok(name, Boolean(result));
  return result;
};
const findPreview = async () => {
  for (const frame of p.frames()) if (await frame.locator('.mermade-diagram').count()) return frame;
  return undefined;
};

try {
  await p.waitForSelector('.monaco-editor .view-line', { timeout: 30_000 });
  await p.locator('.codelens-decoration a', { hasText: 'Edit layout' }).first().waitFor({ timeout: 20_000 });
  await p.locator('.view-line').first().click();
  await p.keyboard.press('Meta+Shift+v');
  let f = await eventually('the preview has a place for the diagram', findPreview);
  let diagram, plain, cards;
  const look = () => {
    diagram = f.locator('#mermade-name-chat-flow');
    plain = f.locator('#mermade-number-2');
    cards = diagram.locator('.react-flow__node');
  };
  look();
  await eventually('draws every card', async () => (await cards.count()) === 8);
  await eventually('and flowcharts that were never saved', async () => (await plain.locator('.react-flow__node').count()) === 2);
  ok('one place for each flowchart', (await f.locator('.mermade-diagram').count()) === 3);
  ok(
    'shows the rest of the file',
    (await f.locator('strong', { hasText: 'bold' }).count()) === 1 && (await f.locator('table').count()) === 1,
  );
  ok('explains a missing layout', await f.getByText("layouts/lost.json doesn't exist").isVisible());
  await eventually('VS Code draws the other diagrams', async () => (await f.locator('.mermaid svg').count()) === 1);
  const [canvas, page] = [
    await diagram.locator('.react-flow').evaluate((n) => getComputedStyle(n).backgroundColor),
    // VS Code paints it behind the page.
    await f.evaluate(() => {
      const sample = document.body.appendChild(document.createElement('i'));
      sample.style.background = 'var(--vscode-editor-background)';
      const color = getComputedStyle(sample).backgroundColor;
      sample.remove();
      return color;
    }),
  ];
  ok('has the background of the preview', canvas === page && canvas !== 'rgb(0, 0, 0)', [canvas, page]);
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/preview.png` });

  const place = () => diagram.locator('[data-id=new_order]').evaluate((n) => n.style.transform);
  const first = await place();
  await diagram.evaluate((n) => (n.sameElement = true));
  const readme = readFileSync(join(dir, 'README.md'), 'utf8');
  writeFileSync(join(dir, 'README.md'), readme.replace('# Demo', '# Demo\n\nNew line'));
  await eventually('follows the text', () => f.getByText('New line').isVisible());
  ok('without drawing the diagram again', await diagram.evaluate((n) => n.sameElement === true));

  writeFileSync(join(dir, layoutFile), layout(-400));
  // VS Code loads the whole preview again for this.
  await eventually('follows the layout', async () => {
    f = (await findPreview()) ?? f;
    look();
    return (await cards.count()) === 8 && (await place()) !== first;
  });
  ok('still one diagram', (await diagram.count()) === 1);

  writeFileSync(join(dir, 'README.md'), readme.replace('delivery[', 'extra["Extra"]\n  delivery['));
  await eventually('follows the diagram', async () => (await cards.count()) === 9);

  const files = () => readFileSync(join(dir, 'README.md'), 'utf8') + readFileSync(join(dir, layoutFile), 'utf8');
  const saved = files();
  const card = plain.locator('[data-id=drawing]');
  await card.scrollIntoViewIfNeeded();
  await p.waitForTimeout(500);
  const [from, box] = [await card.evaluate((n) => n.style.transform), await card.boundingBox()];
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 40, { steps: 8 });
  await p.mouse.up();
  await eventually('cards can be moved', async () => (await card.evaluate((n) => n.style.transform)) !== from);
  await p.screenshot({ path: `${OUT}/preview-plain.png` });
  await plain.getByRole('button', { name: 'Reset' }).click();
  await eventually('and put back', async () => (await card.evaluate((n) => n.style.transform)) === from);
  ok('without changing any file', files() === saved);

  await diagram.locator('[data-id=new_order]').dblclick();
  await p.waitForTimeout(500);
  ok('a double-click stays in the preview', Boolean(await findPreview()));
  await card.click({ button: 'right' });
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/preview-menu.png` });
  await p.locator('.monaco-menu .action-item', { hasText: 'Edit Mermaid Layout' }).click();
  await eventually('its menu opens the editor', async () => (await p.locator('.tab', { hasText: 'Layout: Demo' }).count()) === 1);
} catch (error) {
  ok('runs to the end', false, error.message.slice(0, 700));
  await p.screenshot({ path: `${OUT}/preview-error.png` }).catch(() => {});
}
noProblems(problems);
quit();
