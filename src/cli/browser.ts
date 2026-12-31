import { readFile } from 'node:fs/promises';
import { chromium, type Browser } from 'playwright-core';
import type { PageMode } from '../core/styles';
import type { PageApi } from './api';

/** The page's functions, called from here. */
export type OpenPage = PageApi & { close: () => Promise<void> };

const ADDRESS = 'https://mermade.invalid/';
let started: Promise<Browser> | undefined;

async function launch(): Promise<Browser> {
  const path = process.env.MERMADE_BROWSER;
  if (path) return chromium.launch({ executablePath: path });
  for (const channel of ['chrome', 'msedge', 'chromium']) {
    const browser = await chromium.launch({ channel }).catch(() => undefined);
    if (browser) return browser;
  }
  throw new Error('Chrome or Edge is needed to measure text. Install one, or set MERMADE_BROWSER to the path of its program.');
}

export async function openPage(mode: PageMode): Promise<OpenPage> {
  started ??= launch();
  const starting = started;
  const browser = await starting.catch((error: unknown) => {
    // So it can be tried again after installing one.
    started = undefined;
    throw error;
  });
  browser.once('disconnected', () => {
    if (started === starting) started = undefined;
  });
  const page = await browser.newPage({ colorScheme: mode, viewport: { width: 1280, height: 800 } });
  // Nothing is ever loaded from the network. The address only has to be one that browsers trust.
  await page.route('**/*', (route) =>
    route.request().url() === ADDRESS
      ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Mermade</title><body></body>' })
      : route.abort(),
  );
  await page.goto(ADDRESS);
  await page.addScriptTag({ content: await readFile(new URL('page/page.js', import.meta.url), 'utf8'), type: 'module' });
  await page.waitForFunction(() => 'mermade' in window);
  const call =
    (name: keyof PageApi) =>
    async (...args: unknown[]): Promise<never> => {
      // Playwright adds its own words and the page's stack to errors, so they come back as values.
      const result = await page.evaluate(
        async ([name, args]) => {
          const { mermade } = window as unknown as { mermade: Record<string, (...args: unknown[]) => Promise<unknown>> };
          try {
            return { value: await mermade[name](...args) };
          } catch (error) {
            return { problem: error instanceof Error ? error.message : String(error) };
          }
        },
        [name, args] as const,
      );
      if (result.problem !== undefined) throw new Error(result.problem);
      return result.value as never;
    };
  return {
    open: call('open'),
    inspect: call('inspect'),
    block: call('block'),
    edit: call('edit'),
    tidy: call('tidy'),
    capture: call('capture'),
    close: () => page.close(),
  };
}

export async function closeBrowser(): Promise<void> {
  await (await started?.catch(() => undefined))?.close();
}
