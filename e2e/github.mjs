/** The browser extension, on a real GitHub page with one diagram swapped for ours. Layout files are answered here. */
import { join } from 'node:path';
import { findChromium, loadSample, noProblems, ok, OUT as out, ROOT, tempFolder } from './support.mjs';
import { chromium } from 'playwright-core';
const ext = join(ROOT, 'dist-extension'),
  { mermaid, layout } = await loadSample();
const ctx = await chromium.launchPersistentContext(tempFolder('profile'), {
  executablePath: findChromium(),
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1300, height: 900 },
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const p = await ctx.newPage();
p.setDefaultTimeout(8000);
const logs = [];
p.on(
  'console',
  (m) => ['error', 'warning'].includes(m.type()) && /mermade|extension/i.test(m.text() + m.location().url) && logs.push(m.text()),
);
p.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));

const U = 'https://github.com/mermaid-js/mermaid/blob/develop/README.md',
  files = {},
  asked = [];
const page0 = await (await fetch(U)).text();
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const secs = [...page0.matchAll(/<section class="js-render-needs-enrichment[\s\S]*?<\/section>/g)].map((m) => m[0]);
// Put our diagrams in place of the first and second ones, in the page and in the data GitHub embeds in it.
const swap = (sec, code) =>
  sec
    .replace(/data-json="[^"]*"/, () => `data-json="${esc(JSON.stringify({ data: code }))}"`)
    .replace(/data-plain="[^"]*"/, () => `data-plain="${esc(code)}"`)
    .replace(/(<pre lang="mermaid"[^>]*>)[\s\S]*?<\/pre>/, (_, a) => `${a}${esc(code)}</pre>`);
const named = '%% mermade: chat-flow\n' + mermaid,
  missing = '%% mermade: nothing-here\nflowchart LR\n a --> b\n';
const build = () => {
  let html = page0;
  [
    [secs[0], swap(secs[0], named)],
    [secs[1], swap(secs[1], missing)],
  ].forEach(([a, b]) => {
    html = html.split(a).join(b);
    const j = (s) =>
      JSON.stringify(s)
        .slice(1, -1)
        .replace(/[<>&]/g, (c) => '\\u00' + c.charCodeAt(0).toString(16));
    html = html.split(j(a)).join(j(b));
  });
  return html;
};
await ctx.route(/^https:\/\/github\.com\/.*\/raw\/|raw\.githubusercontent\.com/, (r) => {
  const u = new URL(r.request().url());
  asked.push(u.pathname);
  const f = files[u.pathname.split('/raw/')[1]?.split('/').slice(1).join('/')];
  return f === undefined ? r.continue() : r.fulfill({ status: 200, contentType: 'text/plain', body: f });
});
await ctx.route(U, async (r) => {
  const res = await r.fetch();
  return r.fulfill({ response: res, body: build() });
});
files['.mermade/layouts/chat-flow.json'] = JSON.stringify(layout);
files['.mermade/styles.json'] = JSON.stringify({ version: 1, colors: { arrow: '#ff8800' } });
const load = async () => {
  await p.goto(U, { waitUntil: 'domcontentloaded' });
};
const host = p.locator('[data-mermade=chat-flow]'),
  node = (id) => host.locator(`[data-id=${id}]`),
  section = p.locator('section[data-type=mermaid]').first();
await load();
await host.locator('.react-flow__edge').first().waitFor({ state: 'attached' });
await p.waitForTimeout(1500);
await host.scrollIntoViewIfNeeded();
await p.waitForTimeout(400);
ok(
  '8 cards, 9 arrows',
  (await host.locator('.react-flow__node').count()) === 8 && (await host.locator('.react-flow__edge').count()) === 9,
);
ok('one viewer only', (await p.locator('[data-mermade]').count()) === 1);
ok("GitHub's drawing collapsed", (await section.boundingBox()).height < 2, await section.boundingBox());
const oid = page0.match(/"currentOid":"(\w+)"/)[1];
ok(
  'files read from the page commit',
  asked.some((a) => a.includes('.mermade')) && asked.filter((a) => a.includes('.mermade')).every((a) => a.includes(oid)),
  asked,
);
const css = (l, k) => l.evaluate((n, k) => getComputedStyle(n)[k], k);
ok(
  'borders drawn (Tailwind in shadow DOM)',
  (await css(host.locator('.rounded-full.border').first(), 'borderTopWidth')) === '1px' &&
    (await css(host.locator('.rounded-full.border').first(), 'borderTopStyle')) === 'solid',
);
ok('repo-wide arrow color', (await css(host.locator('.react-flow__edge-path').first(), 'stroke')) === 'rgb(255, 136, 0)');
const box = await host.boundingBox(),
  cards = await host.locator('.react-flow__node').evaluateAll((ns) =>
    ns.map((n) => {
      const r = n.getBoundingClientRect();
      return [r.left, r.top, r.right, r.bottom];
    }),
  );
ok(
  'fits its frame',
  cards.every((c) => c[0] >= box.x + 8 && c[2] <= box.x + box.width - 8 && c[1] >= box.y + 8 && c[3] <= box.y + box.height - 8),
  [box, cards],
);
const span = Math.max(...cards.map((c) => c[2])) - Math.min(...cards.map((c) => c[0]));
ok('and fills its width', span > box.width * 0.85, [span, box.width]);
await p.screenshot({ path: `${out}/ext.png` });
const canvas = () => host.locator('.react-flow').evaluate((n) => getComputedStyle(n).backgroundColor);
const page = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
ok('white canvas on a light page', (await canvas()) === 'rgb(255, 255, 255)', await canvas());
await p.evaluate(() => (document.documentElement.dataset.colorMode = 'dark'));
await p.waitForTimeout(300);
ok("has the color of GitHub's dark page", (await canvas()) === (await page()) && (await canvas()) !== 'rgb(255, 255, 255)', [
  await canvas(),
  await page(),
]);
await p.screenshot({ path: `${out}/ext-dark.png` });
await p.evaluate(() => (document.documentElement.dataset.colorMode = 'auto'));
const T = () => node('packing').evaluate((n) => n.style.transform),
  t = await T(),
  r = await node('packing').boundingBox();
await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
await p.mouse.down();
await p.mouse.move(r.x + r.width / 2 + 40, r.y + r.height / 2 + 90, { steps: 8 });
await p.mouse.up();
await p.waitForTimeout(150);
ok('card can be dragged', (await T()) !== t);
await p.screenshot({ path: `${out}/ext-drag.png` });
await host.getByRole('button', { name: 'Reset' }).click();
await p.waitForTimeout(500);
ok('reset puts it back', (await T()) === t);
const y = await p.evaluate(() => scrollY),
  z = () => host.locator('.react-flow__viewport').evaluate((n) => n.style.transform),
  z0 = await z();
await p.mouse.move(box.x + 60, box.y + 60);
await p.mouse.wheel(0, 200);
await p.waitForTimeout(400);
ok('wheel scrolls the page, not the diagram', (await p.evaluate(() => scrollY)) > y && (await z()) === z0, [
  y,
  await p.evaluate(() => scrollY),
  z0,
  await z(),
]);
await host.getByRole('button', { name: "Show GitHub's version" }).click();
await p.waitForTimeout(1500);
await host.scrollIntoViewIfNeeded();
const sb = await section.boundingBox();
ok("GitHub's version comes back", sb.height > 60 && (await host.locator('.react-flow').count()) === 0, sb);
await p.screenshot({ path: `${out}/ext-original.png` });
await host.getByRole('button', { name: 'Show Mermade version' }).click();
await p.waitForTimeout(500);
ok('and away again', (await host.locator('.react-flow__node').count()) === 8);
const notes = () => p.locator('[data-mermade-note]').allTextContents();
ok('missing layout explained', (await notes()).join().includes("nothing-here.json doesn't exist"), await notes());
const s2 = await p.locator('section[data-type=mermaid]').nth(1).boundingBox();
ok('that diagram untouched', s2.height > 40, s2);
await p.reload({ waitUntil: 'domcontentloaded' });
await host.locator('.react-flow__edge').first().waitFor({ state: 'attached' });
await p.waitForTimeout(600);
ok('drag was not saved', (await T()) === t);
// Clicking around: arrive from a page without diagrams, using GitHub's own navigation.
files['.mermade/layouts/chat-flow.json'] = '{"version":1,"nodes":{"packing":{"position":"left"}},"edges":{}}';
await load();
await p.waitForTimeout(2500);
ok(
  'broken layout: GitHub version stays',
  (await p.locator('[data-mermade]').count()) === 0 &&
    (await section.boundingBox()).height > 60 &&
    (await notes()).join().includes('position must be an object'),
  await notes(),
);
files['.mermade/layouts/chat-flow.json'] = JSON.stringify(layout);
ok(
  'real file read through GitHub',
  (
    await p.evaluate(async (o) => {
      const r = await fetch(`/mermaid-js/mermaid/raw/${o}/package.json`);
      return [r.status, r.redirected, r.url, (await r.text()).slice(0, 1)];
    }, oid)
  )
    .join()
    .includes('200,true'),
);
// GitHub's in-page navigation sends JSON instead of a page.
const inSections = (str) => {
  let i = 0;
  return str.replace(/<section class="js-render-needs-enrichment[\s\S]*?<\/section>/g, (m) => (i++ === 0 ? swap(m, named) : m));
};
const walk = (o) =>
  typeof o === 'string'
    ? inSections(o)
    : Array.isArray(o)
      ? o.map(walk)
      : o && typeof o === 'object'
        ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, walk(v)]))
        : o;
let json = 0;
await ctx.route(
  (u) => u.pathname.endsWith('/blob/develop/README.md'),
  async (r) => {
    const res = await r.fetch();
    if (!(res.headers()['content-type'] ?? '').includes('json')) return r.fulfill({ response: res });
    json++;
    return r.fulfill({ response: res, json: walk(await res.json()) });
  },
);
await p.goto('https://github.com/mermaid-js/mermaid/blob/develop/package.json', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(2500);
await p.evaluate(() => (window.__same = true));
const link = p.locator('a[href$="/blob/develop/README.md"]:visible').first();
if (await link.count()) await link.click();
else {
  const t = p.getByRole('treeitem', { name: /^README\.md/ }).first();
  await t.click();
}
await p.waitForURL(/README\.md/);
await host
  .locator('.react-flow__edge')
  .first()
  .waitFor({ state: 'attached' })
  .catch(() => {});
ok(
  'works after clicking to the file',
  (await p.evaluate(() => window.__same === true)) && (await host.locator('.react-flow__node').count()) === 8,
  [json, await p.evaluate(() => window.__same), await notes()],
);
await p.goBack();
await p.waitForTimeout(1500);
ok('cleaned up after leaving', (await p.locator('[data-mermade]').count()) === 0);
noProblems(logs.filter((l) => !/nothing-here|404|position must be/.test(l)));
await ctx.close();
