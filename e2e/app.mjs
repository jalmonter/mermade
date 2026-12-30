/** The standalone editor. Runs one scenario: `node e2e/app.mjs drag`. */
import { chromium } from 'playwright-core';
import { difference, editorText, loadSample, noProblems, ok, OUT as out } from './support.mjs';
const which = process.argv[2],
  URL_ = process.env.E2E_URL ?? 'http://127.0.0.1:5199/';
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 1440, height: 860 }, colorScheme: 'dark' });
p.setDefaultTimeout(6000);
const logs = [];
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(m.text()));
p.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));

const pos = () => p.$$eval('.react-flow__node', (ns) => Object.fromEntries(ns.map((n) => [n.dataset.id, n.style.transform])));
const same = (a, c) => Object.keys(a).every((k) => a[k] === c[k]);
/** Waits until something is true. Checks report it if that never happens. Slow computers draw, and so measure, late. */
const until = async (check) => {
  for (const end = Date.now() + 5000; Date.now() < end && !(await check());) await p.waitForTimeout(50);
};
/** New cards are hidden until they have been measured and placed. */
const placed = () => until(() => p.$$eval('.react-flow__node-card > .opacity-0', (hidden) => hidden.length === 0));
const src = async (t) => {
  await p.click('.cm-content');
  await p.keyboard.press('Meta+A');
  await p.evaluate((x) => {
    const d = new DataTransfer();
    d.setData('text/plain', x);
    document
      .querySelector('.cm-content')
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
  }, t);
  await p.waitForTimeout(500);
  await placed();
};
const shot = (n) => p.screenshot({ path: `${out}/${n}.png` });
// Starts from the tests' own diagram, so the one people see can change freely.
await p.addInitScript(
  ([id, json]) => {
    if (localStorage.getItem('mermade:current') !== null) return;
    localStorage.setItem(`mermade:diagram:${id}`, json);
    localStorage.setItem('mermade:current', id);
  },
  await loadSample().then((sample) => [sample.layout.diagramId, JSON.stringify(sample)]),
);
await p.goto(URL_);
await p.waitForSelector('.react-flow__edge', { state: 'attached' });
await p.waitForTimeout(500);
const drag = async (id, dx, dy) => {
  const r = await p.locator(`[data-id="${id}"]`).boundingBox();
  await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await p.mouse.down();
  await p.mouse.move(r.x + r.width / 2 + dx, r.y + r.height / 2 + dy, { steps: 8 });
  await p.mouse.up();
  await p.waitForTimeout(100);
};
if (which === 'drag') {
  ok('no library label on the canvas', (await p.locator('.react-flow__attribution').count()) === 0);
  ok('8 nodes', (await p.locator('.react-flow__node').count()) === 8);
  ok('9 edges', (await p.locator('.react-flow__edge').count()) === 9, await p.locator('.react-flow__edge').count());
  const real = await p.$$eval('.react-flow__node', (ns) =>
    Object.fromEntries(ns.map((n) => [n.dataset.id, [n.offsetWidth, n.offsetHeight]])),
  );
  ok(
    'nodes keep their size',
    JSON.stringify(real) ===
      JSON.stringify({
        new_order: [160, 112],
        checkout: [196, 112],
        packing: [188, 112],
        parcel: [312, 112],
        payment: [196, 90],
        stock: [184, 56],
        invoice: [188, 90],
        delivery: [312, 112],
      }),
    real,
  );
  const flat = await p.$$eval('.react-flow__edge', (es) =>
    es
      .filter((e) => {
        const r = e.querySelector('.react-flow__edge-path').getBBox();
        return r.width < 0.1 || r.height < 0.1;
      })
      .map((e) => e.dataset.id),
  );
  ok('6 straight edges', flat.length === 6, flat);
  const pane = await p.locator('.react-flow').boundingBox();
  const bx = await p.$$eval('.react-flow__node', (ns) =>
    ns.map((n) => {
      const r = n.getBoundingClientRect();
      return [r.left, r.right];
    }),
  );
  ok(
    'fit leaves a margin',
    bx.every(([l, r]) => l > pane.x + 40 && r < pane.x + pane.width - 40),
    bx,
  );
  await shot('initial');
  const a = await pos();
  await drag('packing', 60, 160);
  const c = await pos();
  ok('drag moves only that node', a.packing !== c.packing && Object.keys(a).every((k) => k === 'packing' || a[k] === c[k]), [
    a,
    c,
  ]);
  await p.waitForTimeout(500);
  const vp = await p.locator('.react-flow__viewport').getAttribute('style');
  await p.reload();
  await p.waitForSelector('.react-flow__edge', { state: 'attached' });
  await p.waitForTimeout(400);
  ok('reload keeps positions', JSON.stringify(await pos()) === JSON.stringify(c));
  ok('reload keeps viewport', vp === (await p.locator('.react-flow__viewport').getAttribute('style')));
  await drag('new_order', 20, -80);
  const d = await pos();
  await p.reload();
  await p.waitForSelector('.react-flow__edge', { state: 'attached' });
  ok('quick reload right after a drag', JSON.stringify(await pos()) === JSON.stringify(d));
  await shot('dragged');
} else if (which === 'edit') {
  const a = await pos();
  await p.click('.cm-content');
  await p.keyboard.press('Meta+ArrowDown');
  await p.keyboard.type('  new_order -->');
  await p.waitForTimeout(500);
  ok('error banner', await p.locator('[data-testid=syntax-error]').isVisible());
  ok('canvas unchanged', JSON.stringify(a) === JSON.stringify(await pos()));
  await shot('error');
  await p.keyboard.type(' brand_new', { delay: 60 });
  await p.waitForTimeout(500);
  const c = await pos();
  ok('banner clears', (await p.locator('[data-testid=syntax-error]').count()) === 0);
  ok('new node added, others still', Object.keys(c).length === 9 && same(a, c), c);
  await placed();
  ok('new node visible', (await p.locator('[data-id=brand_new] .opacity-0:not(.react-flow__handle)').count()) === 0);
  for (let i = 0; i < 9; i++) await p.keyboard.press('Backspace');
  await p.keyboard.type('rand_new'.slice(0, 0) + 'x');
  await p.waitForTimeout(500);
  ok('still 9 after rename', Object.keys(await pos()).length === 9);
  await shot('added');
} else if (which === 'inspect') {
  const source = () => editorText(p);
  const undo = () => p.getByRole('button', { name: 'Undo' }).click(),
    settle = () => p.waitForTimeout(150).then(placed);
  const insp = p.getByRole('complementary', { name: 'Inspector' }),
    f = (n) => insp.getByLabel(n, { exact: true });
  const s0 = await source(),
    p0 = await pos();
  await p.click('[data-id=packing]');
  await f('Style').selectOption('kvBadge');
  await settle();
  ok(
    'style writes only the class',
    (await source()) === s0.replace('into the boxes"]:::orangeCard', 'into the boxes"]:::kvBadge'),
    await source(),
  );
  ok('card restyled', (await p.locator('[data-id=packing] [data-style=kvBadge]').count()) === 1);
  await f('Title').fill('Say "hi"');
  await f('Title').press('Enter');
  await settle();
  ok('title written', (await source()).includes('packing["Say #quot;hi#quot;<br/>Puts the items'));
  await f('Title').fill('Kept');
  await p.locator('.react-flow__pane').click({ position: { x: 300, y: 60 } });
  await settle();
  ok('draft kept when clicking away', (await source()).includes('packing["Kept<br/>'), await source());
  ok('inspector closes', (await insp.count()) === 0);
  await p.click('[data-id=delivery]');
  await insp.getByRole('group', { name: 'Slot 2' }).getByLabel('Look').selectOption('dashed');
  await settle();
  ok('slot changed', (await p.locator('[data-id=delivery] [data-slot=dashed]').count()) === 1);
  const slotText = () => p.locator('[data-id=delivery] [data-slot]').allTextContents();
  await insp.getByRole('group', { name: 'Slot 2' }).getByLabel('Label').fill('Pixels [raw]');
  await insp.getByRole('group', { name: 'Slot 2' }).getByLabel('Label').press('Enter');
  await settle();
  ok('slot name written to Mermaid', (await source()).includes('<br/>[Items] [Pixels (raw)] [Items]"]'), await source());
  await undo();
  await settle();
  ok(
    'slot name undone',
    (await source()) ===
      s0.replace('into the boxes"]:::orangeCard', 'into the boxes"]:::kvBadge').replace('"Packing<br/>', '"Kept<br/>'),
  );
  ok(
    'and its look is kept',
    (await slotText()).join() === 'Items,Invoice,Items' &&
      (await p.locator('[data-id=delivery] [data-slot=dashed]').count()) === 1,
  );
  await shot('inspector');
  await drag('delivery', 0, 60);
  const p1 = await pos();
  ok('dragged', p1.delivery !== p0.delivery);
  await p.locator('[data-id=delivery]').press('ArrowRight');
  await settle();
  const p2 = await pos();
  const X = (t) => +/translate\(([-\d.]+)px/.exec(t)[1];
  ok('arrow key moves one grid step', X(p2.delivery) - X(p1.delivery) === 16, [p1.delivery, p2.delivery]);
  await p.locator('.cm-content').click();
  await p.keyboard.press('Meta+z');
  await settle();
  ok('Cmd+Z in the editor undoes a canvas move', (await pos()).delivery === p1.delivery);
  await undo();
  await settle();
  ok('drag undone in one step', (await pos()).delivery === p0.delivery, await pos());
  for (let i = 0; i < 4; i++) {
    await undo();
    await settle();
  }
  ok(
    'everything undone',
    (await source()) === s0 &&
      JSON.stringify(await pos()) === JSON.stringify(p0) &&
      (await p.getByRole('button', { name: 'Undo' }).isDisabled()),
    await source(),
  );
  await p.keyboard.press('Escape');
  const eb = await p.evaluate(() => {
    const e = document.querySelector('[data-id="payment->invoice#0"] .react-flow__edge-path');
    const q = e.getPointAtLength(e.getTotalLength() * 0.3).matrixTransform(e.getScreenCTM());
    return [q.x, q.y];
  });
  await p.mouse.click(...eb);
  await settle();
  await f('Label').fill('Amount');
  await f('Label').press('Enter');
  await settle();
  ok('edge label written', (await source()).includes('payment -- "Amount" --> invoice'), await source());
  await f('Ends at').selectOption('top');
  await settle();
  await shot('edge');
  await p.click('.cm-content');
  await p.keyboard.press('Meta+ArrowDown');
  await p.keyboard.type('oops -->');
  await p.waitForTimeout(450);
  ok('label locked on syntax error', await f('Label').isDisabled());
  await p.click('[data-id=stock]');
  const icon = () => p.locator('[data-id=stock] svg').evaluateAll((all) => all.map((n) => n.innerHTML).join());
  const drawn = new Set([await icon()]);
  const pick = async (name) => {
    await insp.getByRole('radio', { name, exact: true }).click();
    await settle();
  };
  const undoKey = async () => {
    await p.keyboard.press('Meta+z');
    await settle();
  };
  await insp.getByRole('button', { name: 'Icon Database' }).click();
  const choices = await insp.getByRole('radio').count();
  for (const name of ['Server', 'Cloud', 'Users']) {
    await pick(name);
    drawn.add(await icon());
  }
  ok('icons can be chosen', choices > 30 && drawn.size === 4, [choices, drawn.size]);
  await p.keyboard.press('ArrowRight');
  await settle();
  ok('arrow keys move through the icons', await insp.getByRole('radio', { name: 'Warning' }).isChecked());
  await pick('None');
  ok('icon can be hidden', (await icon()) === '');
  await undoKey();
  ok('undo works from the icons', (await icon()) !== '');
  await p.click('[data-id=checkout]');
  ok('other cards start without an icon', (await p.locator('[data-id=checkout] svg').count()) === 0);
  await insp.getByRole('button', { name: 'Icon None' }).click();
  await pick('Chat');
  ok('and can have one', (await p.locator('[data-id=checkout] svg').count()) === 1);
  await shot('icons');
} else if (which === 'build') {
  const source = () => editorText(p),
    settle = () => p.waitForTimeout(250).then(placed),
    alert = async () => (await p.getByRole('alert').allTextContents()).join('');
  const insp = p.getByRole('complementary', { name: 'Inspector' }),
    f = (n) => insp.getByLabel(n, { exact: true }),
    tool = (n) => p.getByRole('button', { name: `Add ${n}`, exact: true }),
    node = (id) => p.locator(`.react-flow__node[data-id="${id}"]`),
    undo = () => p.getByRole('button', { name: 'Undo' }).click();
  const middle = async (l) => {
    const r = await l.boundingBox();
    return [r.x + r.width / 2, r.y + r.height / 2];
  };
  const pull = async ([x, y], [a, b]) => {
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move((x + a) / 2, (y + b) / 2, { steps: 4 });
    await p.mouse.move(a, b, { steps: 4 });
    await p.mouse.up();
    await settle();
  };
  /** The dot on one side of a card. */
  const dot = async (id, side) => {
    await node(id).hover();
    return middle(node(id).locator(`.react-flow__handle-${side}`));
  };
  const near = ([a, b], [c, d], by = 14) => Math.abs(a - c) <= by && Math.abs(b - d) <= by;

  await p.locator('summary', { hasText: 'File' }).click();
  await p.getByRole('button', { name: 'Open example' }).click();
  await settle();
  await until(async () => (await p.locator('.react-flow__edge').count()) === 6);
  await shot('example');
  ok(
    'the example opens, with all its cards and arrows',
    (await p.locator('.react-flow__node-card').count()) === 6 && (await p.locator('.react-flow__edge').count()) === 6,
    await source(),
  );
  await p.locator('summary', { hasText: 'File' }).click();
  await p.getByRole('button', { name: 'New diagram' }).click();
  await settle();
  ok('starts empty', (await source()) === 'flowchart LR\n' && (await p.getByText('Drag a card here').count()) === 1);
  await shot('build-empty');
  await tool('Main card').click();
  await settle();
  ok('click adds a card', (await source()) === 'flowchart LR\n  card1["Card"]:::orangeCard\n', await source());
  const pane = await p.locator('.react-flow').boundingBox();
  const center = [pane.x + pane.width / 2, pane.y + pane.height / 2];
  ok('in the middle', near(await middle(node('card1')), center), [await middle(node('card1')), center]);
  await p.keyboard.type('Web shop');
  await p.keyboard.press('Enter');
  await settle();
  ok('its title can be typed at once', (await source()).includes('card1["Web shop"]:::orangeCard'), await source());
  await tool('Neutral card').click();
  await settle();
  const [one, two] = [await node('card1').boundingBox(), await node('card2').boundingBox()];
  ok('the next one finds a free spot', two.y >= one.y + one.height || two.y + two.height <= one.y, [one, two]);
  const spot = [center[0] + 250, center[1] - 150];
  const grab = async (name, to) => {
    await p.mouse.move(...(await middle(tool(name))));
    await p.mouse.down();
    await p.mouse.move(...to, { steps: 6 });
    await p.waitForTimeout(150);
  };
  const preview = p.locator('.react-flow__node[data-id^="preview:"]');
  await grab('Decision', spot);
  await until(async () => near(await middle(preview), spot));
  const shownAt = await preview.boundingBox();
  await shot('build-drag');
  await p.keyboard.press('Escape');
  ok('Escape stops the drag', (await preview.count()) === 0);
  await p.mouse.up();
  await settle();
  ok('and adds nothing', !(await source()).includes('decision'), await source());
  await grab('Decision', spot);
  await p.mouse.up();
  await settle();
  const landed = await node('decision1').boundingBox();
  ok(
    'the card is shown where it lands, at its real size',
    ['x', 'y', 'width', 'height'].every((k) => Math.abs(shownAt[k] - landed[k]) <= 2) && (await preview.count()) === 0,
    [shownAt, landed],
  );
  ok('a shape can be dragged into place', near(await middle(node('decision1')), spot), [await middle(node('decision1')), spot]);
  ok('and is written as one', (await source()).includes('decision1{"Decision?"}'), await source());
  // Some drags end without the page hearing that the button was let go.
  await p.evaluate(() => {
    window.addEventListener('pointerup', (e) => e.stopImmediatePropagation(), { capture: true, once: true });
    window.addEventListener('lostpointercapture', (e) => e.stopImmediatePropagation(), { capture: true, once: true });
  });
  const count = await p.locator('.react-flow__node').count();
  await grab('Circle', [spot[0] + 60, spot[1] + 220]);
  await p.mouse.up();
  await p.mouse.move(spot[0] - 200, spot[1] + 300, { steps: 3 });
  await settle();
  ok(
    'a card stays where it was let go, even if that is not reported',
    near(await middle(node('circle1')), [spot[0] + 60, spot[1] + 220]) &&
      (await p.locator('.react-flow__node').count()) === count + 1,
    await source(),
  );
  await undo();
  await settle();
  await pull(await middle(tool('Database')), await middle(p.getByRole('region', { name: 'Source' })));
  ok('dropping it outside adds nothing', !(await source()).includes('database1'));

  await pull(await dot('card1', 'right'), await middle(node('decision1')));
  ok('dragging a dot to a card connects them', (await source()).endsWith('  card1 --> decision1\n'), await source());
  ok('the arrow is drawn', (await p.locator('.react-flow__edge').count()) === 1);
  const s1 = await source();
  await pull(await dot('card1', 'bottom'), [center[0] - 100, center[1] + 250]);
  ok(
    'dragging to an empty spot adds a connected card',
    (await source()) === `${s1}  card3["Card"]:::orangeCard\n  card1 --> card3\n`,
    await source(),
  );
  ok('there', near(await middle(node('card3')), [center[0] - 100, center[1] + 250]), await middle(node('card3')));
  ok('and selected', (await f('Title').inputValue()) === 'Card' && (await insp.textContent()).includes('card3'));
  await p.keyboard.type('Orders');
  await p.keyboard.press('Enter');
  await settle();
  await shot('build');

  await p.keyboard.press('Escape');
  await node('card2').click({ position: { x: 12, y: 12 } });
  await p.keyboard.press('Backspace');
  await settle();
  ok('Backspace deletes a card', !(await source()).includes('card2') && (await node('card2').count()) === 0, await source());
  ok('and closes its settings', (await insp.count()) === 0);
  await undo();
  await settle();
  ok('undo brings it back', (await source()).includes('card2["Card"]:::neutral') && (await node('card2').count()) === 1);
  await node('card2').click({ position: { x: 12, y: 12 } });
  await f('Title').click();
  await p.keyboard.press('Backspace');
  ok('Backspace in a field only edits text', (await node('card2').count()) === 1);
  await p.keyboard.press('Escape');
  await node('card1').click();
  await insp.getByRole('button', { name: 'Delete card' }).click();
  await settle();
  ok(
    'the button deletes a card with its arrows',
    !(await source()).includes('card1') && (await p.locator('.react-flow__edge').count()) === 0,
    await source(),
  );
  await undo();
  await settle();
  // Between the two cards, where nothing covers the arrow.
  await p.locator('.react-flow__edge').first().dispatchEvent('click');
  await settle();
  await f('Line').selectOption('dotted');
  await f('Arrowheads').selectOption('both');
  await settle();
  ok('arrows can be dotted, with two heads', (await source()).includes('card1 <-.-> decision1'), await source());
  await insp.getByRole('button', { name: 'Delete arrow' }).click();
  await settle();
  ok('arrows can be deleted', !/<-.->/.test(await source()) && (await source()).includes('decision1{'), await source());
  ok('no messages', (await alert()) === '', await alert());
  await p.locator('.cm-content').click();
  await p.keyboard.press('Meta+ArrowDown');
  await p.keyboard.type('  a -->');
  await tool('Badge').click();
  await settle();
  ok(
    'a syntax error is explained',
    (await alert()).includes('syntax error') && !(await source()).includes('badge1'),
    await alert(),
  );
  const region = p.getByRole('region', { name: 'Toolbox' });
  await region.getByRole('button', { name: 'Add', exact: true }).click();
  await p.reload();
  await region.waitFor();
  ok('stays closed', (await region.count()) === 1 && (await tool('Badge').count()) === 0);
  await region.getByRole('button', { name: 'Add', exact: true }).click();
  await p.setViewportSize({ width: 600, height: 560 });
  await settle();
  const [box, canvas] = [await region.boundingBox(), await p.locator('.react-flow').boundingBox()];
  await shot('build-small');
  ok('the toolbox fits a small canvas', box.y + box.height < canvas.y + canvas.height - 100, [box, canvas]);
} else if (which === 'canvas') {
  const source = () => editorText(p),
    settle = () => p.waitForTimeout(250).then(placed),
    alert = async () => (await p.getByRole('alert').allTextContents()).join(''),
    node = (id) => p.locator(`.react-flow__node[data-id="${id}"]`),
    field = () => p.locator('.react-flow textarea'),
    ids = () => p.$$eval('.react-flow__node.selected', (ns) => ns.map((n) => n.dataset.id).sort()),
    insp = p.getByRole('complementary', { name: 'Inspector' }),
    undo = () => p.getByRole('button', { name: 'Undo' }).click();
  const open = async (text) => {
    await src(text);
    await p.getByRole('button', { name: 'Fit View' }).click();
    await settle();
  };
  const type = async (text, key = 'Enter') => {
    await p.keyboard.type(text);
    await p.keyboard.press(key);
    await settle();
  };
  const middle = async (l) => {
    const r = await l.boundingBox();
    return [r.x + r.width / 2, r.y + r.height / 2];
  };
  await open(
    'flowchart LR\n  a["Shop<br/>Web"]:::orangeCard -- pays --> b["Bank<br/>[Cache]"]:::cacheCard\n  c["Slots<br/>[One] [Two]"]:::slotContainer',
  );

  const size = await node('a').boundingBox();
  await node('a').dblclick();
  await settle();
  ok('a double-click opens the text in place', (await field().inputValue()) === 'Shop\nWeb');
  const typing = await node('a').boundingBox();
  ok('without moving the card', Math.abs(typing.x - size.x) < 2 && Math.abs(typing.width - size.width) < 24, [size, typing]);
  await shot('canvas-typing');
  await p.keyboard.type('Store');
  await p.keyboard.press('Shift+Enter');
  await type('Online');
  ok('Enter saves it', (await source()).includes('a["Store<br/>Online"]:::orangeCard'), await source());
  ok('and closes the field', (await field().count()) === 0);
  await p.keyboard.press('Enter');
  await settle();
  ok('Enter opens it again', (await field().count()) === 1);
  await type('Nope', 'Escape');
  ok('Escape changes nothing', (await source()).includes('Store<br/>Online'), await source());
  await node('b').locator('[data-part=pill]').dblclick();
  await settle();
  await type('Redis');
  ok('a pill has its own field', (await source()).includes('b["Bank<br/>[Redis]"]'), await source());
  await node('c').getByText('Two').dblclick();
  await settle();
  await type('Second');
  ok('and so does a slot', (await source()).includes('c["Slots<br/>[One] [Second]"]'), await source());
  await p.locator('[data-edge-label]').dblclick();
  await settle();
  await type('orders');
  ok('an arrow label too', (await source()).includes(':::orangeCard -- "orders" --> b'), await source());
  await node('a').dblclick();
  await settle();
  await p.keyboard.type('Clicked away');
  await p.locator('.react-flow__pane').click({ position: { x: 300, y: 40 } });
  await settle();
  ok('clicking away saves', (await source()).includes('a["Clicked away"]'), await source());

  // Building with the keyboard.
  await open('flowchart LR\n  subgraph g["Group"]\n    a["A"]\n  end');
  await node('a').click();
  await p.keyboard.press('Tab');
  await settle();
  await type('Second', 'Tab');
  await type('Third');
  const built = await source();
  ok('Tab adds connected cards', built.includes('a --> step1') && built.includes('step1 --> step2'), built);
  ok('in the same group', built.indexOf('step2["Third"]') < built.indexOf('end'), built);
  const [first, second, third] = [
    await node('a').boundingBox(),
    await node('step1').boundingBox(),
    await node('step2').boundingBox(),
  ];
  ok('one after the other', first.x + first.width < second.x && second.x + second.width < third.x, [first, second, third]);
  await shot('canvas-tab');
  await p.getByRole('button', { name: 'Fit View' }).click();
  await settle();
  await p.locator('.react-flow__node-container').getByText('Group').dblclick();
  await settle();
  await type('Team');
  ok('a group title can be typed', (await source()).includes('subgraph g["Team"]'), await source());

  // Copies.
  await open('flowchart LR\n  a["A"]:::orangeCard --> b["B"]');
  await node('a').click();
  await p.keyboard.press('Meta+a');
  await settle();
  ok('Cmd+A selects every card', (await ids()).join() === 'a,b', await ids());
  await p.keyboard.press('Meta+d');
  await settle();
  ok('Cmd+D duplicates them with their arrow', (await source()).includes('a2 --> b2') && (await ids()).join() === 'a2,b2', [
    await source(),
    await ids(),
  ]);
  const [from, to] = [await node('a').boundingBox(), await node('a2').boundingBox()];
  ok('beside the originals', to.x > from.x && to.y > from.y, [from, to]);
  await shot('canvas-copies');
  await undo();
  await settle();
  ok('as one step', !(await source()).includes('a2'), await source());
  await node('b').click();
  await p.keyboard.press('Meta+c');
  await p.keyboard.press('Meta+v');
  await settle();
  ok('copy and paste', (await source()).includes('b2["B"]'), await source());
  await p.keyboard.press('Meta+x');
  await settle();
  ok('cut takes it away', !(await source()).includes('b2'), await source());
  await p.keyboard.press('Meta+v');
  await settle();
  ok('and paste brings it back', (await source()).includes('b2["B"]'), await source());
  await p.locator('.cm-content').click();
  await p.keyboard.press('Meta+ArrowDown');
  await p.keyboard.press('Meta+v');
  await settle();
  ok('the text editor gets plain Mermaid', (await source()).trimEnd().endsWith('flowchart LR\n  b2["B"]'), await source());

  // Shapes and arrows.
  await open('flowchart LR\n  a["A"] -->|go| b["B"]\n  c["C"]');
  await node('b').click();
  await insp.getByLabel('Shape', { exact: true }).selectOption('diamond');
  await settle();
  ok(
    'the shape can be changed',
    (await source()).includes('b{"B"}') && (await node('b').locator('[data-shape=diamond]').count()) === 1,
    await source(),
  );
  ok('no ends to drag before an arrow is selected', (await p.locator('.react-flow__edgeupdater').count()) === 0);
  await p.mouse.click(...(await middle(p.locator('[data-edge-label]'))));
  await settle();
  await shot('canvas-arrow');
  const pull = async (end, target) => {
    await p.mouse.move(...(await middle(p.locator(`.react-flow__edgeupdater-${end}`))));
    await p.mouse.down();
    const [x, y] = await middle(node(target));
    await p.mouse.move(x - 40, y - 40, { steps: 5 });
    await p.mouse.move(x, y, { steps: 5 });
    await p.mouse.up();
    await settle();
  };
  await pull('target', 'c');
  ok('an arrow moves to another card', (await source()).includes('a["A"] -->|go| c'), [await source(), await alert()]);
  ok('and no other one is added', (await p.locator('.react-flow__edge').count()) === 1, await source());
  ok('it stays selected', (await p.locator('.react-flow__edgeupdater').count()) === 2);
  await pull('source', 'b');
  ok('its start does too', (await source()).includes('b -->|go| c'), [await source(), await alert()]);
  await undo();
  await undo();
  await settle();
  ok('each is one step', (await source()).includes('a["A"] -->|go| b{"B"}'), await source());
  ok('no messages', (await alert()) === '', await alert());
} else if (which === 'groups') {
  const source = () => editorText(p),
    settle = () => p.waitForTimeout(250).then(placed),
    alert = async () => (await p.getByRole('alert').allTextContents()).join('');
  const insp = p.getByRole('complementary', { name: 'Inspector' }),
    node = (id) => p.locator(`.react-flow__node[data-id="${id}"]`),
    box = (id) => node(`subgraph:${id}`).boundingBox(),
    title = (name) => p.getByRole('button', { name: `Group ${name}`, exact: true }),
    undo = async () => {
      await p.getByRole('button', { name: 'Undo' }).click();
      await settle();
    };
  const middle = async (l) => {
    const r = await l.boundingBox();
    return [r.x + r.width / 2, r.y + r.height / 2];
  };
  const hold = async ([x, y], [a, b]) => {
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move((x + a) / 2, (y + b) / 2, { steps: 4 });
    await p.mouse.move(a, b, { steps: 4 });
  };
  const pull = async (from, to) => {
    await hold(from, to);
    await p.mouse.up();
    await settle();
  };
  const near = (a, b, by = 14) => Math.abs(a - b) <= by;
  const file = 'flowchart LR\n  a["Web"] --> b["API"]\n  b --> c["Data"]\n  d["Other"]\n';
  await p.locator('.cm-content').click();
  await p.keyboard.press('Meta+a');
  await p.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  }, file);
  await settle();
  await p.keyboard.press('Escape');
  ok('ready', (await node('d').count()) === 1, await source());

  await node('a').click();
  await node('b').click({ modifiers: ['Meta'] });
  await settle();
  await shot('groups-select');
  await p.getByRole('button', { name: 'Group 2 cards' }).click();
  await settle();
  ok('groups the selected cards', (await source()).includes('subgraph group1["Group"]\n    a\n    b\n  end'), await source());
  ok('the group is selected, ready for a title', (await insp.getByLabel('Title', { exact: true }).inputValue()) === 'Group');
  await p.keyboard.type('Shop');
  await p.keyboard.press('Enter');
  await settle();
  ok(
    'its title can be typed at once',
    (await source()).includes('group1["Shop"]') && (await title('Shop').count()) === 1,
    await source(),
  );
  await shot('groups');

  const before = await box('group1');
  const [ax, ay] = await middle(node('a'));
  await pull([ax, ay], [ax - 40, ay + 24]);
  ok(
    'a small move keeps a card in, and the box follows',
    (await box('group1')).x < before.x - 20 && /subgraph[^]*a\n    b/.test(await source()),
  );
  await undo();
  const s1 = await source();
  const far = [ax, before.y + before.height + 150];
  await hold([ax, ay], far);
  ok('the box waits while a card is dragged', near((await box('group1')).height, before.height, 2), [
    before,
    await box('group1'),
  ]);
  await p.mouse.up();
  await settle();
  ok('dragging a card out takes it out', /subgraph group1\["Shop"\]\n    b\n  end/.test(await source()), await source());
  await undo();
  ok(
    'undo takes back the drag and the change at once',
    (await source()) === s1 && near((await middle(node('a')))[1], ay, 3),
    await source(),
  );

  const inside = await box('group1');
  await hold(await middle(node('d')), [inside.x + inside.width / 2, inside.y + inside.height / 2 + 10]);
  await shot('groups-drop');
  ok('shows where a card would go', (await node('subgraph:group1').locator('.outline-dashed').count()) === 1);
  await p.mouse.up();
  await settle();
  ok('dragging a card in adds it', /b\n    d\["Other"\]\n  end/.test(await source()), await source());
  await undo();

  const [tx, ty] = await middle(title('Shop'));
  const [d0, c0] = [await middle(node('a')), await middle(node('c'))];
  await pull([tx, ty], [tx, ty - 96]);
  const [d1, c1] = [await middle(node('a')), await middle(node('c'))];
  ok('dragging the title moves the group only', near(d1[1], d0[1] - 96, 20) && near(c1[1], c0[1], 1), [d0, d1, c0, c1]);
  ok('and leaves the code alone', (await source()) === s1);

  await node('c').click();
  await insp.getByLabel('Group', { exact: true }).selectOption({ label: 'Shop' });
  await settle();
  ok('the settings can move a card too', /subgraph group1[^]*\n    c\n  end/.test(await source()), await source());
  await undo();

  const tool = p.getByRole('button', { name: 'Add Badge', exact: true });
  const now = await box('group1');
  await pull(await middle(tool), [now.x + now.width / 2, now.y + now.height - 12]);
  ok('a new card dropped on a group goes in it', /subgraph group1[^]*badge1[^]*end/.test(await source()), await source());
  await undo();

  await title('Shop').click();
  ok('clicking the title selects the group', (await insp.getByRole('button', { name: 'Ungroup' }).count()) === 1);
  await p.keyboard.press('Escape');
  await settle();
  ok('Escape lets go of it', (await insp.count()) === 0);
  await title('Shop').press('Enter');
  await insp.getByRole('button', { name: 'Ungroup' }).click();
  await settle();
  ok('ungroups, and keeps the cards', !(await source()).includes('subgraph') && (await node('a').count()) === 1, await source());
  await undo();
  await title('Shop').click();
  await p.keyboard.press('Backspace');
  await settle();
  ok(
    'Backspace deletes a group with its cards',
    (await node('a').count()) + (await node('b').count()) === 0 && (await node('c').count()) === 1,
    await source(),
  );
  await undo();
  ok('no messages', (await alert()) === '', await alert());
} else if (which === 'panel') {
  const code = p.getByRole('region', { name: 'Source' }),
    edge = p.getByRole('separator', { name: 'Resize the code panel' }),
    button = p.getByRole('button', { name: 'Code panel' }),
    settings = p.getByRole('complementary', { name: 'Inspector' }),
    settle = () => p.waitForTimeout(200).then(placed);
  const width = async () => Math.round((await code.boundingBox()).width),
    height = async () => Math.round((await code.boundingBox()).height);
  const pull = async (dx, dy) => {
    const r = await edge.boundingBox();
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + dx, y + dy, { steps: 6 });
    await p.mouse.up();
    await settle();
  };
  const near = (a, b) => Math.abs(a - b) <= 4;
  const w0 = await width();
  await pull(200, 0);
  const w1 = await width();
  ok('dragging the edge resizes', near(w1, w0 + 200), [w0, w1]);
  await edge.press('ArrowLeft');
  ok('arrow keys resize', near(await width(), w1 - 1440 * 0.02), [w1, await width()]);
  await pull(-1400, 0);
  ok('never too narrow', (await width()) >= 190, await width());
  await edge.dblclick();
  ok('double-click resets', near(await width(), w0), [w0, await width()]);
  await pull(100, 0);
  await p.reload();
  await p.waitForSelector('.react-flow__edge', { state: 'attached' });
  ok('size is remembered', near(await width(), w0 + 100), [w0, await width()]);
  await p.click('[data-id=packing]');
  await p.getByRole('button', { name: 'Code panel' }).click();
  await settle();
  ok('hides the code, not the settings', (await code.count()) === 0 && (await settings.count()) === 1);
  ok('button shows the state', (await button.getAttribute('aria-pressed')) === 'false');
  await shot('panel-hidden');
  await p.keyboard.press('Escape');
  await p.locator('.react-flow__pane').click({ position: { x: 20, y: 300 } });
  const before = await pos();
  const box = await p.locator('[data-id=new_order]').boundingBox();
  await drag('new_order', 0, 96);
  const after = await p.locator('[data-id=new_order]').boundingBox();
  ok('dragging works while hidden', (await pos()).new_order !== before.new_order && near(after.x, box.x), [box, after]);
  await p.reload();
  await p.waitForSelector('.react-flow__edge', { state: 'attached' });
  ok('stays hidden', (await code.count()) === 0);
  await button.click();
  ok('comes back', near(await width(), w0 + 100), await width());
  await p.setViewportSize({ width: 600, height: 800 });
  await settle();
  const h0 = await height();
  await pull(0, 100);
  ok('resizes when above the diagram', near(await height(), h0 + 100), [h0, await height()]);
  await p.click('[data-id=packing]');
  await button.click();
  await settle();
  await shot('panel-hidden-narrow');
  await p.setViewportSize({ width: 1440, height: 860 });
  await button.click();
  ok('each arrangement has its own size', near(await width(), w0 + 100), await width());
} else if (which === 'code') {
  const tab = (n) => p.getByRole('tab', { name: n }).click(),
    settle = () => p.waitForTimeout(500).then(placed),
    err = p.locator('[data-testid=layout-error]');
  const text = () => editorText(p),
    p0 = await pos();
  const colored = (type) =>
    p
      .locator(`.code-${type}`)
      .first()
      .textContent({ timeout: 2000 })
      .catch(() => undefined);
  ok('Mermaid is highlighted', (await colored('keyword')) === 'flowchart' && (await colored('arrow')) === '-->');
  await tab('Layout');
  ok('layout is highlighted', /^"\w+"$/.test(await colored('property')), await colored('property'));
  const t0 = await text();
  ok('shows layout code', t0.includes('"position": { "x": 16, "y": 24 }') && !t0.includes('flowchart'), t0.slice(0, 200));
  await shot('code');
  const at = async (needle) => {
    await p.locator('.cm-line', { hasText: needle }).first().click();
    await p.keyboard.press('Meta+ArrowRight');
  };
  await at('"position": { "x": 16, "y": 24 }');
  for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowLeft');
  await p.keyboard.type('0');
  await settle();
  const p1 = await pos();
  ok(
    'typing a coordinate moves only that node',
    p1.new_order.includes('240px') && Object.keys(p0).every((k) => k === 'new_order' || p0[k] === p1[k]),
    p1.new_order,
  );
  await p.keyboard.press('Meta+z');
  await settle();
  ok('undo moves the node back', JSON.stringify(await pos()) === JSON.stringify(p0), [p0, await pos()]);
  ok('undo restores the layout text', (await text()) === t0, difference(t0, await text()));
  await at('{ "state": "dashed", "weight": 2.2 }');
  await p.keyboard.type('oops');
  await settle();
  ok('bad JSON is reported, canvas intact', (await err.isVisible()) && JSON.stringify(await pos()) === JSON.stringify(p0));
  await shot('code-error');
  await p.keyboard.press('Meta+z');
  await settle();
  ok('undo clears the error', (await err.count()) === 0, await err.allTextContents());
  ok('undo clears the bad text', (await text()) === t0, difference(t0, await text()));
  await drag('packing', 0, 90);
  await settle();
  ok('dragging updates the code', (await text()) !== t0 && (await err.count()) === 0);
  await tab('Mermaid');
  ok('back to Mermaid', (await text()).startsWith('flowchart LR'));
} else if (which === 'arrange') {
  const btn = (n) => p.getByRole('button', { name: n, exact: true });
  const text = () => p.locator('.cm-content').innerText();
  const layout = () =>
    p.evaluate(() => JSON.parse(localStorage.getItem(`mermade:diagram:${localStorage.getItem('mermade:current')}`)).layout);
  /** Where a card is in the diagram. */
  const box = async (id) =>
    p.$eval(`.react-flow__node[data-id="${id}"]`, (n) => {
      const { m41: x, m42: y } = new DOMMatrix(n.style.transform);
      return { x, y, w: n.offsetWidth, h: n.offsetHeight, cx: x + n.offsetWidth / 2, cy: y + n.offsetHeight / 2 };
    });
  const zoom = () => p.$eval('.react-flow__viewport', (v) => new DOMMatrix(v.style.transform).a);
  const view = () => p.locator('.react-flow__viewport').getAttribute('style');
  /** Drags so that a card's top left corner would end up here, without snapping. Holds until `drop`. */
  const hold = async (id, x, y) => {
    const [from, z, r] = [await box(id), await zoom(), await p.locator(`.react-flow__node[data-id="${id}"]`).boundingBox()];
    const start = [r.x + r.width / 2, r.y + r.height / 2];
    await p.mouse.move(...start);
    await p.mouse.down();
    // People start slowly. React Flow measures from the first movement.
    await p.mouse.move(start[0] + 1, start[1] + 1);
    await p.mouse.move(start[0] + (x - from.x) * z, start[1] + (y - from.y) * z, { steps: 8 });
    await p.waitForTimeout(100);
  };
  const drop = async () => {
    await p.mouse.up();
    await p.waitForTimeout(100);
  };
  const lines = () => p.locator('[data-testid=guides] path').evaluateAll((all) => all.map((l) => l.getAttribute('d')));
  const pick = async (...ids) => {
    await p.keyboard.press('Escape');
    for (const id of ids)
      await p.locator(`.react-flow__node[data-id="${id}"]`).click({ modifiers: id === ids[0] ? [] : ['Meta'] });
  };
  await src('flowchart LR\n  a["A"] --> b["A much longer title"]\n  b --> c["C"]\n  c --> d["D"]');
  const start = { c: await box('c'), b: await box('b') };

  // Guides
  const { c: A, b: B } = start;
  await hold('b', A.cx - B.w / 2 + 3, A.y + 200);
  let [now, seen] = [await box('b'), await lines()];
  ok('a dragged card is pulled in line with another', Math.abs(now.cx - A.cx) < 0.5, [now, A]);
  ok('and a line shows it', seen.length === 1 && seen[0].startsWith(`M${A.cx} `), seen);
  await shot('arrange-guide');
  await drop();
  ok('the line goes away', (await lines()).length === 0);
  await hold('b', A.x + 2, A.y + 200);
  now = await box('b');
  seen = await lines();
  ok('left sides line up too', Math.abs(now.x - A.x) < 0.5 && seen.some((l) => l.startsWith(`M${A.x} `)), [now, A, seen]);
  await drop();
  await p.keyboard.press('ArrowDown');
  await p.waitForTimeout(100);
  ok('an arrow key moves a card off the grid only one way', (await box('b')).x === now.x && (await box('b')).y > now.y, now);

  // Several cards keep their places relative to each other, even off the grid.
  const apart = (one, two) => [two.x - one.x, two.y - one.y].join();
  const between = apart(await box('a'), await box('b'));
  await pick('a', 'b');
  await hold('a', A.x + 150, A.y + 333);
  await drop();
  ok('cards that are lined up stay that way when dragged', apart(await box('a'), await box('b')) === between, between);

  // Align and distribute
  await pick('a', 'b', 'c');
  const bar = p.getByRole('toolbar', { name: 'Arrange cards' });
  const act = (name) => bar.getByRole('button', { name, exact: true }).click();
  await shot('arrange-bar');
  await act('Align bottom');
  let all = await Promise.all(['a', 'b', 'c'].map(box));
  ok('sides can be aligned', new Set(all.map((r) => r.y + r.h)).size === 1, all);
  await act('Align centers in a column');
  all = await Promise.all(['a', 'b', 'c'].map(box));
  ok('and centers', new Set(all.map((r) => r.cx)).size === 1, all);
  await btn('Undo').click();
  await btn('Undo').click();
  await act('Space evenly down');
  all = (await Promise.all(['a', 'b', 'c'].map(box))).sort((x, y) => x.cy - y.cy);
  const gaps = [all[1].y - all[0].y - all[0].h, all[2].y - all[1].y - all[1].h];
  ok('and the space between', Math.abs(gaps[0] - gaps[1]) <= 1, gaps);

  // Tidying some cards: shown first, then kept.
  await p.waitForTimeout(500);
  const [before, d, saved, viewBefore] = [await pos(), await box('d'), JSON.stringify((await layout()).nodes), await view()];
  await act('Tidy up these cards');
  await p.waitForTimeout(600);
  await shot('arrange-preview');
  ok('tidying shows a new arrangement', !same(before, await pos()));
  const [canvas, shown] = [
    await p.locator('.react-flow').boundingBox(),
    await p.$$eval('.react-flow__node', (ns) => ns.map((n) => n.getBoundingClientRect().toJSON())),
  ];
  ok(
    'all of it',
    shown.every((r) => r.left >= canvas.x && r.right <= canvas.x + canvas.width && r.bottom <= canvas.y + canvas.height),
    [canvas, shown],
  );
  ok('that is not saved yet', JSON.stringify((await layout()).nodes) === saved);
  ok('without the toolbox in the way', (await p.getByText('Drag a card here').count()) + (await bar.count()) === 0);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(100);
  ok('Escape goes back', same(before, await pos()) && (await view()) === viewBefore, [viewBefore, await view()]);
  ok('with the same cards selected', (await p.locator('.react-flow__node.selected').count()) === 3);
  await act('Tidy up these cards');
  await p.waitForTimeout(100);
  const proposed = await pos();
  await p.keyboard.press('Enter');
  await p.waitForTimeout(100);
  ok('Enter keeps it', same(proposed, await pos()) && (await btn('Keep').count()) === 0);
  ok('other cards stay', (await box('d')).x === d.x && (await box('d')).y === d.y);
  await btn('Undo').click();
  ok('one undo step', same(before, await pos()));

  // Direction
  const viewKept = await view();
  const arrange = p.locator('summary', { hasText: 'Arrange' });
  await arrange.click();
  await p.getByRole('group', { name: 'Direction' }).getByRole('button', { name: 'Down' }).click();
  await p.waitForTimeout(400);
  all = await Promise.all(['a', 'b', 'c', 'd'].map(box));
  ok('the diagram turns', new Set(all.map((r) => r.cx)).size === 1 && all[0].y < all[3].y, all);
  ok('but the text waits', (await text()).startsWith('flowchart LR'));
  await shot('arrange-direction');
  await btn('Cancel').click();
  await p.waitForTimeout(100);
  ok('Cancel goes back', same(before, await pos()) && (await view()) === viewKept, [viewKept, await view()]);
  await arrange.click();
  await p.getByRole('group', { name: 'Direction' }).getByRole('button', { name: 'Down' }).click();
  await btn('Keep').click();
  await p.waitForTimeout(200);
  ok('keeping it changes the text', (await text()).startsWith('flowchart TB'), await text());
  await btn('Undo').click();
  await p.waitForTimeout(200);
  ok('undone together', (await text()).startsWith('flowchart LR') && same(before, await pos()), await text());

  // A change elsewhere wins over an arrangement that was not kept.
  await arrange.click();
  await btn('Tidy up').click();
  await src('flowchart LR\n  a["Changed"] --> b');
  ok('editing the text drops the preview', (await btn('Keep').count()) === 0);

  // Groups
  await src('flowchart LR\n  subgraph g["G"]\n    e["E"] --> f["F"]\n  end\n  h["H"]');
  await p.locator('.react-flow__controls-fitview').click();
  // Out from under the toolbox.
  for (let i = 0; i < 3; i++) await p.locator('.react-flow__controls-zoomout').click();
  await p.waitForTimeout(300);
  const [C, inside] = [await box('h'), apart(await box('e'), await box('f'))];
  const g = await box('subgraph:g');
  const handle = await p.locator('.react-flow__node-container').getByText('G', { exact: true }).boundingBox();
  const z = await zoom();
  await p.mouse.move(handle.x + 5, handle.y + 5);
  await p.mouse.down();
  await p.mouse.move(handle.x + 6, handle.y + 6);
  await p.mouse.move(handle.x + 5 + (C.cx - g.cx + 2) * z, handle.y + 5 + 20 * z, { steps: 8 });
  await p.waitForTimeout(100);
  const moved = await box('subgraph:g');
  ok('groups line up as well', Math.abs(moved.cx - C.cx) < 0.5 && (await lines()).length > 0, [moved, C, await lines()]);
  await drop();
  ok('with their cards', apart(await box('e'), await box('f')) === inside);
} else if (which === 'share') {
  /** Someone else's browser, or this one's own storage with `keep`. */
  const visit = async (options = {}) => {
    const context = await b.newContext({ viewport: { width: 1440, height: 860 }, colorScheme: 'dark', ...options });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(m.text()));
    page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));
    const ready = () => page.waitForSelector('.react-flow__node-card > :not(.opacity-0)').then(() => page.waitForTimeout(500));
    return {
      page,
      go: async (url) => {
        await page.goto(url);
        await ready();
      },
      ready,
      file: async (name) => {
        await page.locator('summary', { hasText: 'File' }).click();
        await page.getByRole('button', { name, exact: true }).click();
        await page.waitForTimeout(400);
      },
      menuHas: async (name) => {
        await page.locator('summary', { hasText: 'File' }).click();
        const has = (await page.getByRole('button', { name, exact: true }).count()) === 1;
        await page.locator('summary', { hasText: 'File' }).click();
        return has;
      },
      news: () => page.getByTestId('news').innerText(),
      text: () => page.locator('.cm-content').innerText(),
      write: async (line) => {
        await page.locator('.cm-content').click();
        await page.keyboard.press('Meta+ArrowDown');
        await page.keyboard.type(line);
        await page.waitForTimeout(900);
      },
      places: () =>
        page.$$eval('.react-flow__node', (ns) => JSON.stringify(ns.map((n) => [n.dataset.id, n.style.transform]).sort())),
      image: () =>
        page.evaluate(async () => {
          const [item] = await navigator.clipboard.read();
          const { width, height } = await createImageBitmap(await item.getType('image/png'));
          return [width, height];
        }),
    };
  };
  const me = await visit();
  await me.go(URL_);
  await me.write('\n  extra["Mine 🎉"]');
  await me.page.locator('[data-id=extra]').click();
  await me.page.keyboard.press('ArrowDown');
  await me.page.waitForTimeout(500);
  const [mine, myPlaces] = [await me.text(), await me.places()];
  await me.file('Copy link');
  ok('says that the link was copied', (await me.news()).startsWith('Link copied.'), await me.news());
  await me.page.screenshot({ path: `${out}/share-copied.png` });
  const link = await me.page.evaluate(() => navigator.clipboard.readText());
  ok('the link opens this editor', link.startsWith(`${URL_}#diagram=`), link.slice(0, 80));

  const friend = await visit();
  await friend.go(link);
  ok('someone else sees the same diagram', (await friend.text()) === mine && (await friend.places()) === myPlaces);
  ok('and the address is clean', friend.page.url() === URL_, friend.page.url());
  ok('without a way back to nothing', !(await friend.menuHas('Back to my diagram')));

  // Someone with a diagram of their own.
  const other = await visit();
  await other.go(URL_);
  await other.write('\n  own["Do not lose this"]');
  const own = await other.text();
  const ownPlaces = await other.places();
  // Into the open tab, which only changes the part after the #.
  await other.page.evaluate((url) => (location.href = url), link);
  await until(async () => (await other.text().catch(() => '')) === mine);
  await other.ready();
  ok('a link can be pasted in an open tab', (await other.text()) === mine);
  ok('says where the other diagram is', (await other.news()).includes('File menu'), await other.news());
  await other.write('\n  later["Changed"]');
  await other.page.reload();
  await other.ready();
  ok('changes to a shared diagram are kept', (await other.text()).includes('Changed'));
  await other.file('Back to my diagram');
  ok('your own diagram is a click away', (await other.text()) === own && (await other.places()) === ownPlaces);
  ok('and then there is nothing to go back to', !(await other.menuHas('Back to my diagram')));
  await other.page.reload();
  await other.ready();
  ok('and it stays open', (await other.text()) === own);

  await other.page.goto('about:blank');
  await other.go(link.slice(0, -30));
  const alert = await other.page.getByRole('alert').innerText();
  ok('a damaged link changes nothing', alert.includes('cut off') && (await other.text()) === own, alert);

  // Images
  await me.page.locator('[data-id=extra]').click();
  await me.file('Copy image');
  await until(async () => (await me.news()) === 'Image copied.');
  ok('says that the image was copied', (await me.news()) === 'Image copied.', await me.news());
  const [w, h] = await me.image();
  ok('the image has the whole diagram', w > 2000 && h > 500, [w, h]);
  await me.page.getByRole('button', { name: 'Classic' }).click();
  await me.page.waitForTimeout(1500);
  await me.file('Copy image');
  await until(async () => (await me.news()) === 'Image copied.');
  await until(async () => (await me.image())[0] !== w);
  ok('the classic view has its own image', (await me.image())[0] !== w, await me.image());
  await me.file('New diagram');
  await me.page.locator('summary', { hasText: 'File' }).click();
  ok('an empty diagram has no image', await me.page.getByRole('button', { name: 'Copy image' }).isDisabled());
} else if (which === 'look') {
  const css = (sel, k) => p.$eval(sel, (n, k) => getComputedStyle(n)[k], k),
    card = (id) => `[data-id=${id}] [data-style]`,
    settle = () => p.waitForTimeout(450).then(placed);
  const insp = p.getByRole('complementary', { name: 'Inspector' }),
    f = (n) => insp.getByLabel(n, { exact: true });
  const mm = () => editorText(p);
  await p.click('[data-id=packing]');
  await f('Background color').fill('#224466');
  await f('Background color').press('Enter');
  await settle();
  ok(
    'style change hits every card using it',
    (await css(card('packing'), 'backgroundColor')) === 'rgb(34, 68, 102)' &&
      (await css(card('checkout'), 'backgroundColor')) === 'rgb(34, 68, 102)' &&
      (await css(card('payment'), 'backgroundColor')) === 'rgb(255, 248, 240)',
  );
  await f('Border color picker').fill('#00ff88');
  await settle();
  ok('color picker works', (await css(card('packing'), 'borderTopColor')) === 'rgb(0, 255, 136)');
  await f('Save as a new style').fill('end');
  await f('Save as a new style').press('Enter');
  await settle();
  ok('bad name explained', (await insp.getByRole('alert').allTextContents()).join('').includes('special meaning'));
  await f('Save as a new style').fill('teal');
  await f('Save as a new style').press('Enter');
  await settle();
  ok(
    'custom style written to Mermaid',
    (await mm()).includes('boxes"]:::teal') && (await f('Style').inputValue()) === 'teal',
    await mm(),
  );
  await f('Title').fill('Tok');
  await f('Title').press('Enter');
  ok('fields still separate', true);
  await insp.getByLabel('Background color', { exact: true }).fill('#884400');
  await insp.getByLabel('Background color', { exact: true }).press('Enter');
  await settle();
  ok(
    'custom style is independent',
    (await css(card('packing'), 'backgroundColor')) === 'rgb(136, 68, 0)' &&
      (await css(card('checkout'), 'backgroundColor')) === 'rgb(34, 68, 102)',
  );
  await shot('look');
  const header = async () => (await p.locator('header').boundingBox()).height;
  const oneRow = await header();
  await p.setViewportSize({ width: 620, height: 860 });
  await p.locator('summary', { hasText: 'Theme' }).click();
  const menu = await p.locator('details[open] > div').boundingBox();
  ok('narrow toolbar keeps one row and its menus fit', (await header()) === oneRow && menu.x >= 0 && menu.x + menu.width <= 620, [
    oneRow,
    await header(),
    menu,
  ]);
  await shot('narrow');
  await p.keyboard.press('Escape');
  await p.setViewportSize({ width: 1440, height: 860 });
  await p.locator('summary', { hasText: 'Theme' }).click();
  await p.getByLabel('Canvas', { exact: true }).fill('#ffffff');
  await p.getByLabel('Canvas', { exact: true }).press('Enter');
  await p.getByLabel('Arrows picker').fill('#cc0000');
  await settle();
  ok(
    'canvas and arrow colors',
    (await css('.react-flow', 'backgroundColor')) === 'rgb(255, 255, 255)' &&
      (await css('.react-flow__edge-path', 'stroke')) === 'rgb(204, 0, 0)',
    [await css('.react-flow', 'backgroundColor'), await css('.react-flow__edge-path', 'stroke')],
  );
  await shot('look-colors');
  await p.keyboard.press('Escape');
  await p.getByRole('tab', { name: 'Styles' }).click();
  ok('styles tab shows colors', (await mm()).includes('"canvas": "#ffffff"'), (await mm()).slice(0, 100));
  await shot('styles-tab');
  await p.locator('summary', { hasText: 'File' }).click();
  const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'PNG image' }).click()]);
  await d.saveAs(`${out}/look-export.png`);
  await p.waitForTimeout(400);
  await p.reload();
  await p.waitForTimeout(700);
  ok(
    'colors survive reload',
    (await css(card('packing'), 'backgroundColor')) === 'rgb(136, 68, 0)' &&
      (await css('.react-flow', 'backgroundColor')) === 'rgb(255, 255, 255)',
  );
  await p.getByRole('tab', { name: 'Styles' }).click();
  await p.locator('.cm-line', { hasText: '"dark": { "canvas"' }).click();
  await p.keyboard.press('Meta+ArrowRight');
  await p.keyboard.press('Home');
  await p.keyboard.press('Meta+f');
  await p.keyboard.press('Escape');
  await src('{ "colors": { "dark": { "canvas": "#102030" } }, "styles": {} }');
  await settle();
  ok(
    'editing the styles code applies',
    (await css('.react-flow', 'backgroundColor')) === 'rgb(16, 32, 48)' &&
      (await css(card('checkout'), 'backgroundColor')) === 'rgb(255, 248, 240)',
  );
  await p.emulateMedia({ colorScheme: 'light' });
  await settle();
  ok('follows a light page, with its own colors', (await css('.react-flow', 'backgroundColor')) === 'rgb(255, 255, 255)');
  ok(
    'the editor turns light too',
    (await css('.cm-editor', 'backgroundColor')) === 'rgb(255, 255, 255)' &&
      (await css('header', 'backgroundColor')) === 'rgb(255, 255, 255)',
  );
  await p.locator(card('packing')).click();
  await shot('light');
  await p.locator('[role=tab]', { hasText: 'Mermaid' }).click();
  await src('flowchart LR\n a --> [');
  await settle();
  await p.click('.cm-content');
  await p.keyboard.press('Meta+f');
  await shot('light-error');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Meta+z');
  await p.locator('[role=tab]', { hasText: 'Styles' }).click();
  await settle();
  await p.locator('summary', { hasText: 'Theme' }).click();
  await p.getByRole('button', { name: 'Dark page' }).click();
  await settle();
  ok(
    'the other theme can be shown and edited',
    (await css('.react-flow', 'backgroundColor')) === 'rgb(16, 32, 48)' &&
      (await p.getByLabel('Canvas', { exact: true }).inputValue()) === '#102030',
  );
  const themes = p.getByRole('group', { name: 'Theme' });
  for (const name of ['Ember', 'Ocean', 'Forest', 'Grape', 'Mono', 'Midnight']) {
    for (const page of ['Light page', 'Dark page']) {
      await p.getByRole('button', { name: page }).click();
      await themes.getByRole('button', { name }).click();
      await p.waitForTimeout(150);
      await shot(`theme-${name}-${page.split(' ')[0]}`);
    }
  }
  const right = (l) => l.evaluate((n) => n.getBoundingClientRect().right);
  ok('themes fit in the menu', (await right(themes)) < (await right(p.locator('details[open] > div'))));
  ok(
    'a theme sets the cards, and leaves the canvas to the page',
    (await css('.react-flow', 'backgroundColor')) === 'rgb(14, 16, 20)' &&
      (await css(card('checkout'), 'backgroundColor')) === 'rgb(30, 41, 59)',
  );
  await themes.getByRole('button', { name: 'Default' }).click();
  await p.getByLabel('Canvas', { exact: true }).fill('#405060');
  await p.keyboard.press('Enter');
  const chosen = await css('.react-flow', 'backgroundColor');
  await p.getByLabel('Canvas', { exact: true }).fill('page');
  await p.keyboard.press('Enter');
  ok(
    'a chosen canvas color can go back to the page',
    chosen === 'rgb(64, 80, 96)' && (await css('.react-flow', 'backgroundColor')) === 'rgb(14, 16, 20)',
    [chosen, await css('.react-flow', 'backgroundColor')],
  );
  await p.getByLabel('Canvas', { exact: true }).fill('#102030');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Escape');
  await src('{ "colors": { "dark": { "canvas": "red" } } }');
  await settle();
  ok(
    'bad color refused',
    (await p.locator('[data-testid=layout-error]').isVisible()) &&
      (await css('.react-flow', 'backgroundColor')) === 'rgb(16, 32, 48)',
  );
} else if (which === 'classic') {
  const { readFileSync } = await import('node:fs');
  const btn = (n) => p.getByRole('button', { name: n, exact: true }),
    img = p.locator('[data-testid=classic-view] img'),
    p0 = await pos();
  const vp0 = await p.locator('.react-flow__viewport').first().getAttribute('style'),
    pic = async () => decodeURIComponent(await img.getAttribute('src'));
  await p.click('[data-id=packing]');
  await btn('Classic').click();
  await img.waitFor();
  await p.waitForTimeout(500);
  await shot('classic');
  ok(
    'drawn by Mermaid',
    (await pic()).includes('Stock cache') && (await img.evaluate((i) => i.complete && i.naturalWidth > 500)),
  );
  ok(
    'inspector closed, layout tools hidden',
    (await p.locator('aside').count()) === 0 && (await p.locator('summary', { hasText: 'Arrange' }).count()) === 0,
  );
  const pane = await p.locator('[data-testid=classic-view]').boundingBox(),
    ib = await img.boundingBox();
  ok('fits the pane', ib.x >= pane.x && ib.x + ib.width <= pane.x + pane.width && ib.width > pane.width * 0.7, [pane, ib]);
  await p.mouse.move(1000, 400);
  await p.mouse.wheel(0, -300);
  await p.waitForTimeout(300);
  ok('zooms', (await img.boundingBox()).width > ib.width * 1.1);
  const exp = async (n, f) => {
    await p.locator('summary', { hasText: 'File' }).click();
    const [d] = await Promise.all([p.waitForEvent('download'), btn(n).click()]);
    await d.saveAs(`${out}/${f}`);
  };
  await exp('SVG image', 'classic.svg');
  await exp('PNG image', 'classic-export.png');
  const v = readFileSync(`${out}/classic.svg`, 'utf8');
  ok('svg export is plain vector', v.startsWith('<svg') && !v.includes('foreignObject'));
  ok('png export', readFileSync(`${out}/classic-export.png`).readUInt32BE(16) > 1000);
  await p.click('.cm-content');
  await p.keyboard.press('Meta+ArrowDown');
  await p.keyboard.type('  delivery --> decode');
  await p.waitForTimeout(900);
  ok('typing updates the picture', (await pic()).includes('decode'));
  await p.keyboard.type(' -->');
  await p.waitForTimeout(600);
  ok(
    'syntax error keeps the picture',
    (await pic()).includes('decode') && (await p.locator('[data-testid=syntax-error]').isVisible()),
  );
  for (let i = 0; i < 4; i++) await p.keyboard.press('Backspace');
  await p.waitForTimeout(500);
  await btn('Interactive').click();
  await p.waitForTimeout(300);
  const p1 = await pos();
  ok(
    'layout untouched, new node placed',
    Object.keys(p0).every((k) => p0[k] === p1[k]) &&
      (await p.locator('[data-id=decode] [data-style]:not(.opacity-0)').count()) === 1,
    p1,
  );
  ok('viewport untouched', (await p.locator('.react-flow__viewport').getAttribute('style')) === vp0);
  await shot('classic-back');
  await btn('Classic').click();
  await src(
    'flowchart TD\n a((Start)):::hot --> b{Ok?}\n b -->|yes| c[(Store)]\n b -.->|no| a\n classDef hot fill:#f96,stroke:#333',
  );
  await p.waitForTimeout(500);
  ok('no "not drawn" notice', (await p.locator('[data-testid=ignored-syntax]').count()) === 0);
  await p.locator('[data-testid=classic-view] .react-flow__controls-fitview').click();
  await p.waitForTimeout(400);
  await shot('classic-shapes');
} else if (which === 'shapes') {
  const card = (id) => p.locator(`[data-id="${id}"] [data-style]`);
  await src(`flowchart TD
    start((Start)) --> check{Is the cache<br/>still valid?}
    check -- yes --> db[(Orders)]
    check -- no --> fetch[/Read input/]
    fetch --> work[[Rebuild index]] --> out[\\Write output\\]
    out --> prep{{Prepare}} --> manual[\\Manual step/]
    db --> pill([Send reply]) --> done(((Done)))
    manual --> trap[/Collect\\] --> done
    db --> note>A flag] --> plain[Plain] --> soft(Rounded):::hot
    subgraph box [Styled group]
      plain
      soft
    end
    classDef hot fill:#f96,stroke:#333,stroke-width:3px,color:#fff
    style check fill:lightblue,stroke:navy
    style box fill:#223355
    linkStyle 0 stroke:red`);
  await p.waitForTimeout(700);
  const drawn = await p.$$eval('[data-shape]', (nodes) => nodes.map((n) => n.dataset.shape).sort());
  ok('every shape is drawn', drawn.length === 12 && new Set(drawn).size === 12, drawn);
  ok('nothing is reported as missing', (await p.locator('[data-testid=ignored-syntax]').count()) === 0);
  const style = (locator, name) => locator.evaluate((n, name) => getComputedStyle(n)[name], name);
  ok(
    'classDef colors',
    (await style(card('soft'), 'backgroundColor')) === 'rgb(255, 153, 102)' &&
      (await style(card('soft'), 'borderTopWidth')) === '3px',
  );
  ok('style colors on a shape', (await style(card('check').locator('path').first(), 'fill')) === 'rgb(173, 216, 230)');
  ok(
    'linkStyle color',
    (await p.$$eval('.react-flow__edge-path', (paths) => paths.map((n) => getComputedStyle(n).stroke))).includes(
      'rgb(255, 0, 0)',
    ),
  );
  const round = await card('start').boundingBox();
  ok('circles are round', Math.abs(round.width - round.height) < 1, round);
  const loose = await p.evaluate(() => {
    // Each text corner has to be inside the drawn outline.
    return [...document.querySelectorAll('[data-shape]')].flatMap((card) => {
      const path = card.querySelector('path');
      const inverse = path.getScreenCTM().inverse();
      const range = document.createRange();
      range.selectNodeContents(card.lastElementChild);
      return [...range.getClientRects()].flatMap((r) =>
        [
          [r.left, r.top + 5],
          [r.right, r.top + 5],
          [r.left, r.bottom - 5],
          [r.right, r.bottom - 5],
        ]
          .filter(
            ([x, y]) =>
              r.width > 0 &&
              r.width < card.getBoundingClientRect().width * 0.95 &&
              !path.isPointInFill(new DOMPoint(x, y).matrixTransform(inverse)),
          )
          .map(() => card.dataset.shape),
      );
    });
  });
  ok('text stays inside its shape', loose.length === 0, loose);
  await p.click('.react-flow__controls-fitview');
  await p.waitForTimeout(400);
  await shot('shapes');
  const before = await pos();
  await drag('check', 90, 20);
  ok('shapes can be dragged', before.check !== (await pos()).check);
  const inspector = p.getByRole('complementary', { name: 'Inspector' });
  ok(
    'inspector says where the look comes from',
    (await inspector.getByLabel('Style', { exact: true }).inputValue()) === '' &&
      (await inspector.textContent()).includes('come from the Mermaid code'),
  );
  await inspector.getByLabel('Style', { exact: true }).selectOption('orangeCard');
  await p.waitForTimeout(300);
  ok(
    'a Mermade style replaces the shape',
    (await card('check').getAttribute('data-shape')) === null &&
      (await style(card('check'), 'backgroundColor')) === 'rgb(255, 248, 240)',
  );
  await inspector.getByLabel('Style', { exact: true }).selectOption('');
  await p.waitForTimeout(300);
  ok('and can be taken off again', (await card('check').getAttribute('data-shape')) === 'diamond');
} else if (which === 'files') {
  const { readFileSync, writeFileSync } = await import('node:fs');
  const btn = (n) => p.getByRole('button', { name: n, exact: true }),
    text = () => editorText(p);
  const exp = async (n, f) => {
    await p.locator('summary', { hasText: 'File' }).click();
    const [d] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), btn(n).click()]);
    await d.saveAs(`${out}/${f}`);
    return d.suggestedFilename();
  };
  const imp = async (f) => {
    await p.setInputFiles('input[type=file]', f);
    await p.waitForTimeout(500);
    await placed();
  };
  const s0 = await text(),
    p0 = await pos();
  await p.click('[data-id=packing]');
  ok('png', (await exp('PNG image', 'out.png')) === 'diagram.png');
  ok('svg', (await exp('SVG image', 'out.svg')) === 'diagram.svg');
  await p.mouse.move(1000, 700);
  await p.mouse.wheel(0, -600);
  await p.waitForTimeout(300);
  await exp('PNG image', 'out-zoomed.png');
  const dim = (f) => {
    const b = readFileSync(`${out}/${f}`);
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  };
  ok(
    'image size ignores zoom',
    Math.abs(dim('out.png')[0] - dim('out-zoomed.png')[0]) <= 2 &&
      Math.abs(dim('out.png')[1] - dim('out-zoomed.png')[1]) <= 2 &&
      dim('out.png')[0] > 2000,
    [dim('out.png'), dim('out-zoomed.png')],
  );
  ok('workspace', (await exp('Workspace (.mermade.json)', 'w.mermade.json')) === 'diagram.mermade.json');
  await exp('Mermaid source (.mmd)', 's.mmd');
  await exp('Layout (.layout.json)', 'l.layout.json');
  ok('mmd is the source', readFileSync(`${out}/s.mmd`, 'utf8') === s0);
  await p.locator('summary', { hasText: 'Arrange' }).click();
  await btn('Tidy up').click();
  ok('menu closes after a choice', (await p.locator('details[open]').count()) === 0);
  await btn('Keep').click();
  await p.waitForTimeout(300);
  const p1 = await pos();
  ok('tidying up rearranges', p1.stock !== p0.stock);
  await shot('tidy');
  await btn('Undo').click();
  await p.waitForTimeout(200);
  ok('tidying up undone', JSON.stringify(await pos()) === JSON.stringify(p0));
  await src('flowchart LR\n other --> new_order');
  const p2 = await pos(),
    s2 = await text();
  for (const [f, body] of [
    ['bad.json', '{"version":1,"mermaid":"x"}'],
    ['bad.mmd', 'flowchart LR\n a -->'],
    ['junk.json', 'nope'],
  ]) {
    writeFileSync(`${out}/${f}`, body);
    await imp(`${out}/${f}`);
    ok(
      'refuses ' + f,
      (await p.getByRole('alert').first().textContent()).includes(f) &&
        (await text()) === s2 &&
        JSON.stringify(await pos()) === JSON.stringify(p2),
    );
  }
  await shot('refused');
  await imp(`${out}/w.mermade.json`);
  ok(
    'workspace import restores all',
    (await text()) === s0 && JSON.stringify(await pos()) === JSON.stringify(p0) && (await p.getByRole('alert').count()) === 0,
    [await pos(), p0],
  );
  await p.waitForTimeout(500);
  await p.reload();
  await p.waitForTimeout(700);
  ok('import survives reload', JSON.stringify(await pos()) === JSON.stringify(p0));
  await imp(`${out}/s.mmd`);
  const p3 = await pos();
  ok(
    'mmd import auto-lays out',
    p3.stock !== p0.stock &&
      (await p.locator('.react-flow__edge').count()) === 9 &&
      (await p.locator('.react-flow__node [data-style].opacity-0').count()) === 0,
    p3,
  );
  ok('no two nodes at one spot', new Set(Object.values(p3)).size === 8, p3);
  await imp(`${out}/l.layout.json`);
  ok('layout import restores positions', JSON.stringify(await pos()) === JSON.stringify(p0));
  await p.locator('summary', { hasText: 'Arrange' }).click();
  await p.getByRole('group', { name: 'Snap to grid' }).getByRole('button', { name: '32 px' }).click();
  await p.keyboard.press('Escape');
  await drag('packing', 70, 120);
  const c = await p.$eval('[data-id=packing]', (n) => {
    const [, x, y] = /translate\(([-\d.]+)px, ([-\d.]+)px/.exec(n.style.transform);
    return [+x + n.offsetWidth / 2, +y + n.offsetHeight / 2];
  });
  ok(
    'drag uses the chosen grid',
    c.every((v) => v % 32 === 0),
    c,
  );
  await src('flowchart LR\n a((x)) --o b\n click a "https://x.y"');
  ok(
    'ignored syntax notice',
    (await p.locator('[data-testid=ignored-syntax]').textContent()).includes('click, circle and cross arrowheads'),
    await p.locator('[data-testid=ignored-syntax]').textContent(),
  );
  await src('sequenceDiagram\n a->>b: hi');
  ok(
    'other diagram types explained',
    (await p.locator('[data-testid=syntax-error]').textContent()).includes('only supports flowcharts'),
  );
} else {
  await src(
    'flowchart TB\n subgraph S1[Outer group]\n  subgraph S2[Inner group]\n   a["Alpha<br/>first"] --> b\n  end\n  c\n end\n a -->|one| d\n a -.->|two| d\n d ==>|back| a\n S1 --> e\n e --- e\n subgraph S3[Empty]\n end\n S2 --> S3\n x["<img src=x onerror=alert(1)>"] <--> e',
  );
  await p.waitForSelector('.react-flow__node-container', { timeout: 4000 }).catch(() => {});
  await p.waitForTimeout(300);
  await until(async () => (await p.locator('.react-flow__edge').count()) === 8);
  ok('containers', (await p.locator('.react-flow__node-container').count()) === 2);
  ok('no injected html', (await p.locator('.react-flow__node img').count()) === 0);
  ok('8 edges', (await p.locator('.react-flow__edge').count()) === 8, await p.locator('.react-flow__edge').count());
  await shot('subgraphs');
  const w = await p.locator('[data-id="subgraph:S1"]').boundingBox();
  await drag('c', 120, 60);
  const w2 = await p.locator('[data-id="subgraph:S1"]').boundingBox();
  ok('container follows member', w2.width !== w.width || w2.height !== w.height, [w, w2]);
  const ends = async () =>
    p.evaluate(() => {
      const e = document.querySelector('[data-id="S1->e#0"] .react-flow__edge-path');
      const m = e.getScreenCTM();
      const q = e.getPointAtLength(0).matrixTransform(m);
      const r = document.querySelector('[data-id="subgraph:S1"]').getBoundingClientRect();
      return Math.min(Math.abs(q.x - r.left), Math.abs(q.x - r.right), Math.abs(q.y - r.top), Math.abs(q.y - r.bottom));
    });
  await until(async () => (await ends()) < 6);
  ok('container edge stays attached after resize', (await ends()) < 6, await ends());
  await shot('subgraphs2');
}
noProblems([...new Set(logs)]);
await b.close();
