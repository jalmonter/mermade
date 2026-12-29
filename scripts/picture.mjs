/**
 * Takes the pictures of the editor in the README, from the README's own diagram.
 *   pnpm build:cli && node scripts/picture.mjs
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = join(import.meta.dirname, '..');
const server = spawn(process.execPath, ['dist-cli/cli.js', '--no-open', '--port', '0'], { cwd: ROOT });
process.on('exit', () => server.kill());
const url = await new Promise((resolve) =>
  server.stdout.on('data', (data) => {
    const found = /http:\S+/.exec(data);
    if (found) resolve(found[0]);
  }),
);
const browser = await chromium.launch({ channel: 'chrome' });
for (const colorScheme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 560 }, deviceScaleFactor: 2, colorScheme });
  // It would cover part of the diagram.
  await page.addInitScript(() => localStorage.setItem('mermade:toolbox', 'closed'));
  await page.goto(url);
  await page.getByText('how-it-works').first().click();
  await page.locator('.react-flow__edge').first().waitFor({ state: 'attached' });
  // The view moves until everything is measured.
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(ROOT, `docs/editor-${colorScheme}.png`) });
}
await browser.close();
process.exit();
