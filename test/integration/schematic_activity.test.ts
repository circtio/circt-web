import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExplorerStateLike } from '../../app/components/explorer/lib/types';
import { isProcessor } from '../../app/components/processors/experiments';
import { RUNNER_ORDER, RUNNER_PRESETS } from '../../app/components/runner/config/presets';
import { startBrowserTest } from './browser_test_harness';
import { isInteractiveHistorical } from './processor_runs';

type Simulator = Window & { __RHDL_UX_STATE__?: ExplorerStateLike };

// The complete matrix needs the packaged design and boot assets, including xv6.
for (const runner of RUNNER_ORDER.filter(id => !RUNNER_PRESETS[id].usesManualIr)) {
  test(`${runner} activity reaches the schematic and minimap`, {
    timeout: 240000, skip: process.env.RHDL_TEST_DIST_ONLY !== '1'
  }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1480, height: 986 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(session.baseUrl + '/?runner=' + runner + '&view=schematic');
    const fit = page.locator('#componentGraphTab.active [data-fit]:enabled');
    await fit.waitFor({ timeout: 90000 });
    assert.equal(await page.inputValue('#runSpeed'), 'max');
    assert.equal(await page.inputValue('#backendSelect'), 'verilator');

    // Game Boy can be running when the schematic first opens. Start from
    // a paused board with no accumulated activity in either layer.
    if (await page.innerText('#executionState') === 'Running') {
      await page.click('#pauseBtn');
      await page.waitForSelector('#executionState[data-state=Paused]');
      await page.click('#tab-ioTab');
      await page.uncheck('#sampleActivity');
      await page.check('#sampleActivity');
      await page.click('#tab-componentGraphTab');
      await fit.waitFor();
    }
    const capture = () => page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const { graph, activity } = (window as Simulator).__RHDL_UX_STATE__!.components;
      const board = graph!.board!;
      const groups = [...board.groups.values()].filter(g => g.bounds && activity?.active.has(g.path));
      const pixels = (layer: string) =>
        document.querySelector<HTMLCanvasElement>(`canvas[data-schematic-layer="${layer}"]`)!.toDataURL();
      return {
        viewport: graph!.viewport, active: groups.map(g => g.path),
        outlines: pixels('outlines'), minimap: pixels('overview')
      };
    });
    const cold = await capture();
    assert.deepEqual(cold.active, []);
    await page.click('#runBtn');
    if (isProcessor(runner) && runner !== 'sparc_t1' && !isInteractiveHistorical(runner)) {
      // Finite runs can have long gaps between transfers. Check the final
      // result while the controller retains the last observed changes.
      await page.waitForSelector('#executionState[data-state=Complete]', { timeout: 120000 });
    } else {
      await page.waitForFunction(() =>
        (window as Simulator).__RHDL_UX_STATE__!.components.activity?.active.size, null, { timeout: 60000 });
      await page.click('#pauseBtn');
      await page.waitForSelector('#executionState[data-state=Paused]');
    }
    const after = await capture();
    assert.ok(after.active.length, 'a sampled group must have visible bounds');
    assert.deepEqual(after.viewport, cold.viewport);
    assert.ok(after.outlines !== cold.outlines, 'active group marker on canvas');
    assert.ok(after.minimap !== cold.minimap, 'active group marker on minimap');
    assert.match(await page.innerText('#traceStatus'), /^Trace disabled/);
    assert.deepEqual(errors, []);
  });
}
