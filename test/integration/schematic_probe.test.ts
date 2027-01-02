import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExplorerStateLike } from '../../app/components/explorer/lib/types';
import { openSettings, startBrowserTest, waitForApple2Startup } from './browser_test_harness';

type Simulator = Window & { __RHDL_UX_STATE__?: ExplorerStateLike };

test('the live display leaves schematic selection controls clickable at desktop and phone widths', { timeout: 120000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  await page.goto(session.baseUrl + '/?runner=apple2&demo=video&view=schematic&focus=memory');
  const inset = page.locator('#ioTab.is-inset #apple2HiresCanvas');
  const probe = page.locator('.schematic-probe');
  const clear = probe.locator('[data-clear]');
  await inset.waitFor();
  await probe.locator('[data-name]:text-is("ram_addr")').waitFor();
  for (const [width, height] of [[1280, 780], [760, 815], [390, 850], [320, 720]]) {
    await page.setViewportSize({ width, height });
    await probe.locator('[data-center]').click({ timeout: 5000 });
    await clear.click({ trial: true, timeout: 5000 });
  }
  await clear.click();
  await clear.waitFor({ state: 'hidden' });
  assert.ok(await inset.isVisible());
  assert.equal(await page.getAttribute('#executionState', 'data-state'), 'Running');
});

test('a Game Boy display link opens sampled LCD pins and clearing focus returns to the full board', { timeout: 120000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1360, height: 900 } });
  await page.goto(session.baseUrl + '/index.html?runner=gameboy&view=schematic&focus=display', {
    waitUntil: 'domcontentloaded'
  });
  const routed = (path: string) => page.waitForFunction(expected => {
    const components = (window as Simulator).__RHDL_UX_STATE__?.components;
    // A tab change schedules the new drawing on the next animation frame.
    // The previous LCD layout may still be routed while focus is already top.
    return components?.graphLayoutEngine === 'elk' &&
      components.model?.nodes.get(components.graphFocusId!)?.path === expected &&
      components.graph?.canvas?.getAttribute('aria-label')?.startsWith(`Schematic for ${expected}.`);
  }, path, { timeout: 60000 });
  await routed('gb_core.video_unit');
  assert.ok(await page.locator('#ioTab.is-inset').isVisible());
  const { pins, routedAll } = await page.evaluate(() => {
    const { nets, wires } = (window as Simulator).__RHDL_UX_STATE__!.components.graph!.renderList!;
    return {
      pins: nets.filter(n => n.displayValue != null).map(n => n.signalName),
      routedAll: wires.length > 0 && wires.every(w => (w.bendPoints?.length ?? 0) >= 2)
    };
  });
  assert.ok(routedAll, 'each LCD wire has a complete route');
  for (const pin of ['lcd_data', 'lcd_data_gb', 'lcd_vsync']) assert.ok(pins.includes(pin), pin);
  assert.equal(await page.locator('.schematic-actions [data-trace]').getAttribute('aria-pressed'), 'false');
  await page.click('#returnToSystem');
  await page.click('#tab-componentGraphTab');
  await page.click('#componentGraphTopBtn');
  await routed('top');
  const modules = page.getByRole('combobox', { name: 'Open child module' });
  await modules.waitFor();
  assert.ok(await modules.locator('option:enabled').count(), 'the full board offers a child module');
});

test('changing net values keep an opaque background even when the drawing worker falls behind', { timeout: 120000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  // Hold the background layer still while the Apple II video circuit runs.
  // A value and the fill that determines its contrast must paint together.
  await page.route('**/schematic_render_worker.js', route => route.fulfill({
    headers: { 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Opener-Policy': 'same-origin' },
    contentType: 'application/javascript',
    body: "self.onmessage = e => { if (e.data.type === 'init') self.postMessage({type:'ready',backend:'canvas2d'}); }"
  }));
  await page.goto(session.baseUrl + '/index.html?runner=apple2&demo=video&view=schematic&focus=display');
  await page.waitForFunction(() => {
    const components = (window as Simulator).__RHDL_UX_STATE__?.components;
    return components?.graphLayoutEngine === 'elk' && components.graphRenderBackend === 'canvas2d' &&
      components.graph?.renderList?.nets.some(net => net.toggled);
  }, null, { timeout: 60000 });
  const checkContrast = async () => {
    const covered = await page.evaluate(() => {
      const graph = (window as Simulator).__RHDL_UX_STATE__!.components.graph!;
      const v = graph.viewport!;
      const canvas = document.querySelector<HTMLCanvasElement>('[data-schematic-layer=labels]')!;
      const ctx = canvas.getContext('2d')!;
      const ratio = canvas.width / canvas.clientWidth;
      return graph.renderList!.nets.flatMap(net => {
        if (!net.displayValue) return [];
        const x = Math.round((v.x + net.x! * v.scale) * ratio);
        const y = Math.round((v.y + net.y! * v.scale) * ratio);
        if (x < 6 || y < 2 || x + 6 >= canvas.width || y + 2 >= canvas.height) return [];
        const pixels = ctx.getImageData(x - 6, y - 2, 12, 4).data;
        return [pixels.every((value, i) => i % 4 !== 3 || value === 255)];
      });
    });
    assert.ok(covered.length >= 3 && covered.every(Boolean), 'every visible value has a solid fill under its text');
  };
  await checkContrast();
  await openSettings(page);
  await page.selectOption('#themeSelect', 'original');
  await page.click('#closeSettingsBtn');
  await checkContrast();
});

test('probe the running Apple II, fit its routes and enter the timing hierarchy on mobile', { timeout: 180000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1340, height: 970 }, hasTouch: true, deviceScaleFactor: 2 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  let layouts = 0;
  page.on('worker', worker => { if (worker.url().endsWith('/elk-worker.min.js')) layouts++; });
  await page.goto(session.baseUrl + '/index.html', { waitUntil: 'domcontentloaded' });
  await waitForApple2Startup(page);
  await page.click('[data-tab=componentGraphTab]');
  const routed = () => page.waitForFunction(() =>
    (window as Simulator).__RHDL_UX_STATE__!.components.graphLayoutEngine === 'elk',
  null, { timeout: 120000 });
  await routed();
  const canvas = page.locator('#componentVisual [data-schematic-layer=drawing]');
  const name = page.locator('.schematic-probe [data-name]');
  const value = page.locator('.schematic-probe [data-value]');
  const search = async (query: string) => {
    await page.fill('.schematic-search input', query);
    await page.click('.schematic-search button');
    assert.equal(await name.textContent(), query);
  };
  const viewport = () => page.evaluate(() => (window as Simulator).__RHDL_UX_STATE__!.components.graph!.viewport!);

  // Click a routed segment away from both the net label and module pin.
  const pcConnections = await page.locator('#componentConnectionBody tbody tr')
    .filter({ hasText: /net=(pc_debug|cpu\.debug_pc) / }).allTextContents();
  assert.ok(pcConnections.some(row => row.includes('assign_target')));
  assert.ok(pcConnections.some(row => row.includes('assign_source')));
  assert.ok(pcConnections.every(row => row.includes('w=16')));
  assert.ok(await page.evaluate(() => {
    const layout = (window as Simulator).__RHDL_UX_STATE__!.components.graph!.renderList!;
    const routes = layout.wires.filter(w => w.signalName === 'pc_debug' || w.signalName === 'cpu.debug_pc');
    return routes.length > 0 && routes.every(w => w.signalWidth === 16 && w.bus);
  }));
  await search('pc_debug');
  // Some browsers consume Enter in the native datalist without submitting
  // the form. The same search must work with and without a native submit.
  const find = page.locator('.schematic-search input');
  await find.fill('a_debug');
  await find.dispatchEvent('keydown', { key: 'Enter' });
  await find.dispatchEvent('keyup', { key: 'Enter' });
  assert.equal(await name.textContent(), 'a_debug');
  await find.fill('pc_debug');
  await find.press('Enter');
  assert.equal(await name.textContent(), 'pc_debug');
  await page.click('.schematic-probe [data-clear]');
  const point = await page.evaluate(() => {
    const graph = (window as Simulator).__RHDL_UX_STATE__!.components.graph!;
    const view = graph.viewport!;
    const middle = graph.renderList!.wires.find(w => w.signalName === 'pc_debug' && w.bendPoints!.length === 2)!.bendPoints!;
    return {
      x: view.x + (middle[0].x + middle[1].x) * view.scale / 2,
      y: view.y + (middle[0].y + middle[1].y) * view.scale / 2
    };
  });
  await canvas.click({ position: point });
  assert.equal(await name.textContent(), 'pc_debug');
  assert.equal(await page.textContent('.schematic-probe [data-info]'), '16 bits');
  const before = await value.textContent();
  assert.match(before!, /^0x[0-9A-F]{4}$/);
  const trace = page.locator('.schematic-actions [data-trace]');
  assert.equal(await trace.getAttribute('aria-pressed'), 'false');
  assert.equal(await page.evaluate(() =>
    (window as Simulator).__RHDL_UX_STATE__!.components.graph!.renderList!.wires.some(w => w.toggled)), false);
  await page.click('#stepBtn');
  await page.waitForFunction(previous => {
    const layout = (window as Simulator).__RHDL_UX_STATE__!.components.graph!.renderList!;
    const net = layout.nets.find(n => n.signalName === 'pc_debug');
    const reading = document.querySelector('.schematic-probe [data-value]')?.textContent;
    return net?.selected && net.toggled && net.displayValue === reading && reading !== previous &&
      layout.wires.some(w => w.selected && w.toggled && w.signalName === 'pc_debug');
  }, before);
  assert.equal(await trace.getAttribute('aria-pressed'), 'false', 'stepping should not start a recording');
  assert.match(await page.innerText('#traceStatus'), /Trace disabled/);
  assert.equal(await page.textContent('#componentLiveSignals .highlight .value'), await value.textContent());
  const sampled = await value.textContent();
  await trace.click();
  await page.waitForSelector('.schematic-actions [aria-pressed=true]');
  await trace.click();
  await page.waitForSelector('.schematic-actions [aria-pressed=false]');
  assert.equal(await value.textContent(), sampled);
  assert.ok(await page.evaluate(() =>
    (window as Simulator).__RHDL_UX_STATE__!.components.graph!.renderList!.nets.some(n => n.selected && n.displayValue)),
    'stopping the recording preserves the selected live net');
  await page.getByRole('button', { name: 'a_debug', exact: true }).click();
  assert.equal(await name.textContent(), 'a_debug');
  const centered = await viewport();
  await canvas.press('ArrowRight');
  assert.equal((await viewport()).x, centered.x - 64);
  await page.click('.schematic-probe [data-center]');
  assert.deepEqual(await viewport(), centered);

  await openSettings(page);
  await page.selectOption('#themeSelect', 'original');
  await page.click('#closeSettingsBtn');
  await page.click('#stepBtn');
  assert.deepEqual(await viewport(), centered);
  await canvas.press('f');
  assert.ok((await viewport()).scale < centered.scale);
  await page.setViewportSize({ width: 390, height: 850 });
  await page.waitForFunction(() => {
    const graph = (window as Simulator).__RHDL_UX_STATE__!.components.graph!;
    const v = graph.viewport!;
    const canvas = graph.canvas!;
    return canvas.clientWidth < 390 && graph.renderList!.wires.every(w => w.bendPoints?.every(p => {
      const x = v.x + v.scale * p.x, y = v.y + v.scale * p.y;
      return x >= 0 && y >= 0 && x <= canvas.clientWidth && y <= canvas.clientHeight;
    }));
  });
  assert.ok(await page.evaluate(() => {
    const labels = document.querySelector<HTMLCanvasElement>('[data-schematic-layer=labels]')!;
    const panel = document.querySelector('#componentGraphTab')!;
    const probe = document.querySelector('.schematic-probe')!.getBoundingClientRect();
    const table = document.querySelector('.component-live-panel')!.getBoundingClientRect();
    return labels.width === labels.clientWidth * 2 && panel.scrollWidth <= panel.clientWidth && probe.bottom <= table.top;
  }), 'high-resolution labels, controls and inspector rows must fit on a phone');
  assert.equal(layouts, 1, 'probing, tracing, resizing and switching themes reuse the layout');

  await search('timing');
  await page.tap('.schematic-probe [data-open]');
  await routed();
  assert.match(await page.innerText('#componentGraphTitle'), /timing/);
  assert.ok(await page.locator('#componentLiveSignals button').count(), 'routed child signals are inspectable');
  await page.tap('#componentGraphUpBtn');
  await routed();
  assert.match(await page.innerText('#componentGraphTitle'), /top/);
  await page.selectOption('.schematic-modules', { label: 'keyboard' });
  await routed();
  assert.match(await page.innerText('#componentGraphTitle'), /keyboard/);
  assert.equal(await page.evaluate(() =>
    (window as Simulator).__RHDL_UX_STATE__!.components.graph!.renderList!.wires.some(w => w.toggled)), false,
    'navigation establishes an activity baseline for the new schematic');
  await page.tap('#componentGraphTopBtn');
  await routed();

  await page.setViewportSize({ width: 1360, height: 920 });
  const scroll = async (name: string) => {
    const region = page.getByRole('region', { name, exact: true });
    assert.equal(await region.getAttribute('tabindex'), '0');
    await region.press('PageDown');
    await page.waitForFunction(el => el!.scrollTop > 0, await region.elementHandle());
  };
  await scroll('Wire and port connections');
  await page.click('[data-tab=componentTab]');
  await page.click('#componentTree [aria-label="Show component signals"]');
  // A whole page of signals fits at desktop size. Check keyboard paging
  // there and PageDown on a narrower screen where the cards wrap.
  const pins = page.getByRole('region', { name: 'Component signals', exact: true });
  const first = pins.locator('[data-signal]').first();
  const initialPin = await first.getAttribute('data-signal');
  await page.getByRole('button', { name: 'Next signals' }).press('Enter');
  assert.notEqual(await first.getAttribute('data-signal'), initialPin);
  await page.getByRole('button', { name: 'Previous signals' }).press('Enter');
  assert.equal(await first.getAttribute('data-signal'), initialPin);
  await page.setViewportSize({ width: 390, height: 730 });
  await scroll('Component signals');
  await page.setViewportSize({ width: 1360, height: 920 });
  await page.click('#componentTree [aria-label="Show component source"]');
  await scroll('Ruby source');
  assert.deepEqual(errors, []);
});
