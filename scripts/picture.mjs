/**
 * Takes the pictures of the web editor in the README. It opens with the README's own diagram.
 *   pnpm build && node scripts/picture.mjs
 */
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const ROOT = join(import.meta.dirname, '..');
const server = await preview({ root: ROOT, preview: { host: '127.0.0.1', port: 0 } });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: 'chrome' });
for (const colorScheme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 560 }, deviceScaleFactor: 2, colorScheme });
  // It would cover part of the diagram.
  await page.addInitScript(() => localStorage.setItem('mermade:toolbox', 'closed'));
  await page.goto(url);
  await page.locator('.react-flow__edge').first().waitFor({ state: 'attached' });
  // The view moves until everything is measured.
  await page.waitForTimeout(1000);
  await page.screenshot({ path: join(ROOT, `docs/editor-${colorScheme}.png`) });
}
await browser.close();
await server.close();
