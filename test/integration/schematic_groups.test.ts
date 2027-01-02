import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExplorerStateLike } from '../../app/components/explorer/lib/types';
import { startBrowserTest, waitForApple2Startup } from './browser_test_harness';

type Simulator = Window & { __RHDL_UX_STATE__?: ExplorerStateLike };

test('the schematic retains one routed board through outline toggles, minimap travel and drill-down', { timeout: 120000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1320, height: 910 } });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  let layouts = 0;
  page.on('worker', worker => { if (worker.url().endsWith('/elk-worker.min.js')) layouts++; });
  await page.goto(session.baseUrl + '/index.html');
  await waitForApple2Startup(page);
  await page.click('[data-tab=componentGraphTab]');
  await page.waitForFunction(() =>
    (window as Simulator).__RHDL_UX_STATE__?.components.graphLayoutEngine === 'elk', null, { timeout: 60000 });
  const layers = page.locator('[data-schematic-layer=outlines]');
  const map = page.locator('[data-schematic-layer=overview]');
  assert.ok(await layers.isVisible());
  const geometry = () => page.evaluate(() => {
    const { graph } = (window as Simulator).__RHDL_UX_STATE__!.components;
    const list = graph!.renderList!;
    return [graph!.viewport!, list.symbols.map(s => [s.id, s.x, s.y]), list.wires.map(w => w.bendPoints)];
  });
  const before = await geometry();
  assert.ok(await page.evaluate(() => {
    const graph = (window as Simulator).__RHDL_UX_STATE__!.components.graph!;
    const groups = graph.board!.groups;
    return groups.size >= 10 && graph.renderList!.wires.every(w => (w.bendPoints?.length || 0) >= 2)
      && [...groups.values()].every(group => {
        const b = group.bounds!;
        return [...group.local.symbols, ...group.local.nets].every(s =>
          s.x! - s.width! / 2 >= b.left - .5 && s.x! + s.width! / 2 <= b.right + .5 &&
          s.y! - s.height! / 2 >= b.top - .5 && s.y! + s.height! / 2 <= b.bottom + .5);
      });
  }), 'all circuits fit within their owning groups');
  const hasOutlines = () => layers.evaluate((el: HTMLCanvasElement) =>
    el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data.some((v, i) => i % 4 === 3 && v > 0));
  assert.ok(await hasOutlines());
  const toggle = page.getByRole('switch', { name: 'Group outlines' });
  await toggle.click();
  assert.equal(await hasOutlines(), false);
  assert.ok(await map.isVisible());
  assert.deepEqual(await geometry(), before, 'hiding outlines does not move the camera or change routes');
  await toggle.click();
  assert.ok(await hasOutlines());
  await page.locator('[data-outline=system]').click();
  assert.equal(await page.locator('[data-outline=micro]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-outline=micro]').click();
  assert.equal(await hasOutlines(), false);
  await toggle.click();
  await page.selectOption('.schematic-modules', { label: 'keyboard' });
  await page.locator('#componentGraphTitle:text-matches("keyboard")').waitFor();
  await page.click('[data-fit]');
  assert.equal(layouts, 1);
  await page.setViewportSize({ width: 390, height: 850 });
  assert.ok(await map.isVisible(), 'the minimap stays available on narrow screens at fit');
  await page.click('#componentGraphZoomInBtn');
  const old = (await geometry())[0];
  await map.click({ position: { x: 16, y: 18 } });
  assert.notDeepEqual((await geometry())[0], old);
  assert.deepEqual(errors, []);
});

test('System and Schematic share the same routed canvas and outline controls', { timeout: 90000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1440, height: 940 } });
  await page.goto(session.baseUrl + '/?runner=apple2');
  await waitForApple2Startup(page);
  await page.check('#systemViews [aria-controls=systemSchematic]');
  const panel = page.locator('#systemSchematic [data-embedded-schematic]');
  await panel.locator('[data-fit]:enabled').waitFor();
  const canvas = await panel.locator('[data-schematic-layer=drawing]').elementHandle();
  const toggle = panel.getByRole('switch', { name: 'Group outlines' });
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-checked'), 'false');
  assert.ok(await panel.locator('[data-schematic-layer=overview]').isVisible());
  assert.equal(await panel.locator('.schematic-search').isVisible(), false);
  await page.getByRole('button', { name: 'Open full Schematic' }).click();
  await page.locator('#componentGraphTab.active .schematic-search').waitFor();
  assert.ok(await canvas!.evaluate(el => !!el.closest('#componentGraphTab')));
  assert.equal(await page.locator('#componentGraphTab .schematic-toggle').getAttribute('aria-checked'), 'false');
  await page.click('#tab-ioTab');
  await toggle.waitFor();
  assert.ok(await canvas!.evaluate(el => !!el.closest('[data-embedded-schematic]')));
});

for (const runner of ['ao486', 'sparc64']) {
  test(`the complete ${runner} schematic routes nested hardware and retains live samples`, { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1280, height: 840 } });
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(session.baseUrl + '/?runner=' + runner + '&view=schematic');
    await page.locator('#componentGraphTab.active [data-fit]:enabled').waitFor({ timeout: 90000 });
    const result = await page.evaluate(() => {
      const c = (window as Simulator).__RHDL_UX_STATE__!.components;
      const board = c.graph!.board!;
      const groups = [...board.groups.values()];
      return {
        instances: [...c.model!.nodes.values()].filter(n => n.kind !== 'signal-group').length,
        groups: groups.length, wires: board.list.wires.length,
        levels: [...new Set(groups.map(g => g.level))].sort(),
        routed: board.list.wires.every(w => (w.bendPoints?.length || 0) >= 2 &&
          board.list.byId.has(w.sourceId!) && board.list.byId.has(w.targetId!)),
        sampled: board.list.nets.some(n => n.displayValue != null),
        contained: groups.every(g => {
          const b = g.bounds!;
          return g.children.every(({ bounds: child }) => child && child.left > b.left && child.right < b.right &&
            child.top > b.top && child.bottom < b.bottom) &&
            [...g.local.symbols, ...g.local.nets, ...g.local.pins].every(s => s.x! - s.width! / 2 >= b.left &&
              s.x! + s.width! / 2 <= b.right && s.y! - s.height! / 2 >= b.top && s.y! + s.height! / 2 <= b.bottom);
        })
      };
    });
    assert.ok(result.instances >= (runner === 'sparc64' ? 8000 : 500));
    assert.equal(result.groups, result.instances);
    assert.ok(result.wires > 10000 && result.routed && result.sampled && result.contained, JSON.stringify(result));
    assert.deepEqual(result.levels, ['micro', 'system']);
    const map = page.locator('[data-schematic-layer=overview]');
    await page.click('#componentGraphZoomInBtn');
    await map.click({ position: { x: 25, y: 22 } });
    await page.click('.schematic-actions [data-fit]');
    if (runner === 'ao486') {
      await page.fill('.schematic-search input', 'e_shift_result');
      await page.click('.schematic-search button');
      assert.match(await page.innerText('#componentGraphTitle'), /execute_shift_inst/);
      await page.click('.schematic-probe [data-source]');
      const viewer = page.locator('#componentTree');
      await viewer.getByRole('region', { name: 'SystemVerilog source' }).waitFor();
      assert.match(await viewer.locator('.chosen').innerText(), /assign e_shift_result\s*=/);
    }
    assert.deepEqual(errors, []);
  });
}

test('sampled block activity reaches the schematic without moving any wires or recording a trace', {
  timeout: 120000
}, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1440, height: 960 } });
  await page.goto(session.baseUrl + '/?runner=cpu&view=schematic');
  await page.locator('#componentGraphTab.active [data-fit]:enabled').waitFor({ timeout: 60000 });
  const overlay = page.locator('[data-schematic-layer=outlines]');
  const geometry = () => page.evaluate(() => {
    const graph = (window as Simulator).__RHDL_UX_STATE__!.components.graph!;
    return [graph.viewport, graph.renderList!.wires.map(w => w.bendPoints)];
  });
  const before = await geometry();
  const marker = () => overlay.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const cold = await marker();
  await page.click('#runBtn');
  await page.waitForFunction(() => (window as Simulator).__RHDL_UX_STATE__!.components.activity?.active.has('pc_reg'));
  await page.click('#pauseBtn');
  await page.waitForSelector('#executionState[data-state=Paused]');
  assert.ok(await marker() !== cold, 'the sampled PC block is visible in the outline layer');
  assert.deepEqual(await geometry(), before);
  assert.match(await page.innerText('#traceStatus'), /^Trace disabled/);
  await page.click('#resetBtn');
  await page.waitForFunction(() => document.getElementById('cycleCount')!.textContent === '0');
  assert.ok(await marker() === cold, 'reset removes activity without a layout pass');
});

test('T1 pad activity is visible on the package before any core has a clock', { timeout: 180000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1440, height: 960 } });
  await page.goto(session.baseUrl + '/?runner=sparc_t1&view=schematic');
  await page.locator('#componentGraphTab.active [data-fit]:enabled').waitFor({ timeout: 90000 });
  const pixels = () => page.evaluate(() => ['outlines', 'overview'].map(name =>
    document.querySelector<HTMLCanvasElement>(`canvas[data-schematic-layer="${name}"]`)!.toDataURL()));
  const [outlines, minimap] = await pixels();
  await page.click('#runBtn');
  await page.waitForFunction(() => (window as Simulator).__RHDL_UX_STATE__!.components.activity?.active.has('top'));
  await page.click('#pauseBtn');
  await page.waitForSelector('#executionState[data-state=Paused]');
  assert.equal(await page.innerText('#cycleCount'), '0');
  const [activeOutlines, activeMap] = await pixels();
  assert.ok(activeOutlines !== outlines, 'visible board activity marker');
  assert.ok(activeMap !== minimap, 'visible board activity marker on minimap');
  assert.match(await page.innerText('.schematic-probe [data-info]'), /package/i);
});
