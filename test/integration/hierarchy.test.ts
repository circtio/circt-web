import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowserTest, waitForApple2Startup } from './browser_test_harness';

test('Hierarchy navigates board, CPU, execution unit and the actual HDL without leaving the simulator', { timeout: 90000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1280, height: 850 } });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(session.baseUrl + '/?runner=ao486&demo=dos');
  await page.click('#tab-componentTab:enabled');
  const viewer = page.locator('#componentTree');
  await viewer.locator('[data-block=ao486]').waitFor({ timeout: 10000 });
  assert.equal(await viewer.locator('[data-block]').count(), 18);
  assert.equal(await viewer.locator('canvas, .map-wire').count(), 0);
  await viewer.locator('[data-block=ao486][data-count]').waitFor();
  const counter = viewer.locator('[data-block=ddr]');
  const before = Number(await counter.getAttribute('data-count'));
  await page.waitForFunction(n =>
    Number(document.getElementById('componentTree')?.shadowRoot?.querySelector('[data-block=ddr]')?.getAttribute('data-count')) > n, before);
  await viewer.locator('[data-block=ao486]').click();
  assert.match(await viewer.locator('.trail').innerText(), /AO486 CPU/);
  await viewer.getByRole('button', { name: 'Open Pipeline', exact: true }).click();
  await viewer.getByRole('button', { name: 'Open Execute', exact: true }).click();
  await viewer.locator('[data-block=execute_shift_inst]').click();
  await viewer.getByRole('region', { name: 'SystemVerilog source' }).waitFor();
  assert.match(await viewer.locator('.chosen').innerText(), /module execute_shift/);
  await viewer.getByRole('button', { name: 'Ruby', exact: true }).click();
  assert.match(await viewer.locator('.chosen').innerText(), /class ExecuteShift/);
  await viewer.getByRole('button', { name: 'Verilog', exact: true }).click();
  await viewer.getByRole('region', { name: 'Verilog source' }).waitFor();
  assert.match(await viewer.locator('.fileinfo').innerText(), /Reference/);
  assert.equal(await viewer.locator('.trail').count(), 1);
  assert.match(await viewer.locator('.fileinfo').innerText(), /execute_shift\.v/);
  await viewer.getByRole('button', { name: 'Instance', exact: true }).click();
  assert.match(await viewer.locator('.chosen').innerText(), /execute_shift execute_shift_inst/);
  await viewer.getByRole('button', { name: 'Definition', exact: true }).click();
  const line = viewer.getByLabel('Line number');
  await line.fill('354');
  await line.press('Enter');
  assert.match(await viewer.locator('.chosen').innerText(), /assign e_shift_result/);
  for (const width of [1280, 375, 320]) {
    await page.setViewportSize({ width, height: 820 });
    await page.evaluate(() => document.fonts.ready);
    const selected = viewer.locator('.chosen');
    await selected.waitFor();
    assert.ok(await viewer.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.clientHeight <= innerHeight),
      'the source file must scroll inside the panel at width ' + width);
    await page.waitForFunction(() => {
      const reader = document.querySelector('#componentTree')?.shadowRoot?.querySelector('rhdl-hierarchy-source')?.shadowRoot;
      const line = reader?.querySelector('.chosen')?.getBoundingClientRect();
      const code = reader?.querySelector('.code')?.getBoundingClientRect();
      return line && code && line.top >= code.top && line.top < code.bottom && line.top < innerHeight;
    }, null, { timeout: 3000 });
  }
  await viewer.getByRole('button', { name: 'Close source' }).click();
  await viewer.getByRole('button', { name: 'Show selected block in schematic' }).click();
  // The tab activates before its deferred schematic render sets the title.
  await page.waitForSelector('#componentGraphTab.active #componentVisual canvas');
  assert.match(await page.innerText('#componentGraphTitle'), /execute_shift_inst/);
  assert.deepEqual(errors, []);
});

test('Hierarchy exposes source and live signal blocks side by side on a Ruby-backed runner', { timeout: 90000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1280, height: 850 } });
  await page.goto(session.baseUrl + '/');
  await waitForApple2Startup(page);
  await page.click('#tab-componentTab');
  const viewer = page.locator('#componentTree');
  await viewer.getByLabel('Show component signals').click();
  await viewer.getByRole('region', { name: 'Component signals' }).waitFor();
  await viewer.getByLabel('Show component source').click();
  await viewer.getByRole('region', { name: 'Ruby source' }).waitFor();
  assert.match(await viewer.locator('.chosen').innerText(), /class Apple2/);
  await viewer.getByRole('button', { name: 'Verilog', exact: true }).click();
  assert.match(await viewer.locator('.chosen').innerText(), /module apple2_apple2/);
  await viewer.getByRole('button', { name: 'Close source' }).click();
  await viewer.getByLabel('Find instance, module or signal').click();
  await viewer.getByRole('searchbox').fill('keyboard');
  await viewer.locator('[data-block=keyboard]').click();
  assert.match(await viewer.locator('.selected-detail').innerText(), /keyboard/i);
});

test('System drills into DDR pins and the same CPU blocks and links directly to an output driver',
  { timeout: 90000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1340, height: 860 } });
    await page.goto(session.baseUrl + '/?runner=ao486&demo=dos');
    await page.waitForSelector('#loadRunnerBtn:enabled');
    assert.ok(await page.locator('#systemViews input[value=diagram]').isChecked());
    const map = page.locator('#systemMap');
    const diagram = page.locator('#systemDiagram');
    await map.locator('button[data-block=ddr]').click();
    await diagram.locator('[data-signal=DDRAM_ADDR]').waitFor();
    assert.equal(await diagram.getByLabel('Show component source').count(), 0);
    await diagram.getByLabel('Up one level').click();
    await map.locator('button[data-block=ao486]').click();
    await diagram.getByLabel('Show component source').waitFor();
    // Exercise the compact host independently of the optional panels around it.
    for (const [width, height] of [[470, 306], [640, 340], [850, 390], [850, 508]]) {
      const clipped = await diagram.evaluate((el, [w, h]) => {
        const host = el as HTMLElement;
        host.style.cssText = 'flex:none;min-height:0;width:' + w + 'px;height:' + h + 'px';
        const body = host.shadowRoot!.querySelector('.blocks')!;
        const bottom = body.getBoundingClientRect().bottom;
        return Array.from(body.querySelectorAll<HTMLButtonElement>('[data-block]'))
          .filter(b => b.getBoundingClientRect().bottom > bottom + 1 || b.scrollWidth > b.clientWidth + 1)
          .map(b => b.dataset.block);
      }, [width, height]);
      assert.deepEqual(clipped, [], 'visible CPU blocks at ' + width + '×' + height);
    }
    await diagram.evaluate(el => el.removeAttribute('style'));
    await diagram.getByLabel('Show component signals').click();
    await diagram.locator('[data-signal=avm_address][aria-pressed=true]').waitFor();
    await diagram.getByLabel('Show component signals').click();
    await diagram.locator('[data-block=execute_shift_inst]').click();
    await diagram.locator('[data-signal=e_shift_result]').click();
    await diagram.getByLabel('Show component source').click();
    const viewer = page.locator('#componentTree');
    await viewer.getByRole('region', { name: 'SystemVerilog source' }).waitFor();
    assert.match(await viewer.locator('.chosen').innerText(), /assign e_shift_result\s*=/);
    await viewer.getByRole('button', { name: 'Verilog', exact: true }).click();
    assert.equal(await viewer.locator('.chosen').getAttribute('data-line'), '354');
  });

test('the second W1 core reaches the individual register-file mux and its parent instance',
  { timeout: 90000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1280, height: 840 } });
    await page.goto(session.baseUrl + '/?runner=sparc64');
    await page.click('#tab-componentTab:enabled');
    const viewer = page.locator('#componentTree');
    await viewer.getByLabel('Show component source').waitFor();
    for (const name of ['sparc_1', 'exu', 'irf', 'bw_r_irf_core', 'register00', 'mux4_1']) {
      await viewer.locator('[data-block=' + name + ']').click();
    }
    await viewer.getByRole('region', { name: 'SystemVerilog source' }).waitFor();
    assert.match(await viewer.locator('.chosen').innerText(), /module bw_r_irf_72_4x1_mux/);
    assert.match(await viewer.locator('.trail').innerText(), /SPARC 1/);
    await viewer.getByRole('button', { name: 'Instance', exact: true }).click();
    assert.match(await viewer.locator('.chosen').innerText(), /mux4_1/);
    await viewer.getByRole('button', { name: 'Ruby', exact: true }).click();
    assert.match(await viewer.locator('.chosen').innerText(), /class BwRIrf/);
  });

test('expanding System preserves the selected interface, a browsable live inset and the return path',
  { timeout: 90000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1280, height: 820 } });
    await page.goto(session.baseUrl + '/?runner=apple2&demo=keyboard&view=system&focus=memory');
    const map = page.locator('#systemMap');
    const viewer = page.locator('#componentTree');
    const inset = page.locator('#ioTab.is-inset');
    await map.getByLabel('Open full Hierarchy').click();
    await viewer.locator('[data-signal=ram_addr][aria-pressed=true]').waitFor();
    await inset.locator('#apple2TextScreen').waitFor();
    await viewer.getByLabel('Show component source').click({ timeout: 4000 });
    for (const [width, height] of [[1280, 820], [815, 820], [844, 390], [768, 512], [390, 820], [390, 664], [320, 568]]) {
      await page.setViewportSize({ width, height });
      const next = viewer.getByLabel('Next source lines');
      await next.click({ trial: true, timeout: 4000 });
      assert.ok(await viewer.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      assert.ok(await viewer.evaluate(el => {
        const display = document.getElementById('ioTab')!.getBoundingClientRect();
        const reader = el.shadowRoot!.querySelector('rhdl-hierarchy-source')!;
        if (!reader.shadowRoot!.querySelector('.code')!.clientHeight) return false;
        const source = reader.getBoundingClientRect();
        const clip = el.shadowRoot!.querySelector('.hier-wrap')!.getBoundingClientRect();
        return Math.min(source.right, clip.right) <= display.left || Math.min(source.bottom, clip.bottom) <= display.top;
      }), 'the pinned display must leave the source clear at ' + width + '×' + height);
    }
    await page.setViewportSize({ width: 1280, height: 820 });
    await viewer.getByLabel('Focus in schematic').click();
    await page.locator('.schematic-probe [data-name]:text-is("ram_addr")').waitFor();
    await inset.locator('#returnToSystem').click();
    await map.locator('[data-block=memory][aria-pressed=true]').waitFor();
    await map.getByLabel('Clear selection').click();
    await map.getByLabel('Open full Hierarchy').click();
    await viewer.getByRole('region', { name: 'Block diagram' }).waitFor();
    assert.equal(await viewer.locator('[data-signal=ram_addr]').count(), 0);
  });

test('a compact diagram expands at the chosen pin and respects a hidden display',
  { timeout: 90000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1280, height: 820 } });
    await page.goto(session.baseUrl + '/?runner=apple2&view=system&panels=diagram');
    await page.locator('#systemMap .map-node[data-block=memory]').click();
    const diagram = page.locator('#systemDiagram');
    await diagram.locator('[data-signal=ram_do]').click();
    await page.locator('#diagramHeading').getByLabel('Open full Hierarchy').click();
    const viewer = page.locator('#componentTree');
    await viewer.locator('[data-signal=ram_do][aria-pressed=true]').waitFor();
    assert.equal(await page.isVisible('#ioTab'), false);
    await viewer.getByLabel('Show selected block in schematic').click();
    await page.locator('.schematic-probe [data-name]:text-is("ram_do")').waitFor();
    assert.equal(await page.isVisible('#ioTab'), false);
  });

test('the DDR host interface links to the actual system port through Schematic',
  { timeout: 90000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1320, height: 840 } });
    await page.goto(session.baseUrl + '/?runner=ao486&view=system&focus=ddr');
    await page.locator('#systemMap button[data-block=ddr]').click();
    await page.locator('#systemDiagram').getByLabel('Focus in schematic').click();
    await page.locator('.schematic-probe [data-name]:text-is("DDRAM_ADDR")').waitFor();
    await page.locator('.schematic-probe [data-source]').click();
    const viewer = page.locator('#componentTree');
    await viewer.getByRole('region', { name: 'Verilog source', exact: true }).waitFor();
    assert.match(await viewer.locator('.fileinfo').innerText(), /Reference · rtl\/system\.v/);
    assert.match(await viewer.locator('.chosen').innerText(), /output.*DDRAM_ADDR/);
    await page.locator('#returnToSystem').click();
    await page.locator('#systemMap button[data-block=ddr][aria-pressed=true]').waitFor();
  });

test('a large signal list keeps the selected pin visible through filtering and expansion',
  { timeout: 90000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1220, height: 820 } });
    await page.goto(session.baseUrl + '/?runner=riscv_pipeline&view=system');
    await page.locator('#systemMap button[data-block=memory]').click();
    const panel = page.locator('#systemDiagram');
    await panel.locator('[data-signal=data_addr][aria-pressed=true]').waitFor();
    assert.ok(await panel.locator('[data-signal]').count() <= 24, 'page large scopes before sampling their pins');
    const filter = panel.getByLabel('Filter signals');
    await filter.fill('data_wdata');
    await panel.locator('[data-signal=data_wdata]').click();
    await filter.fill('');
    await panel.locator('[data-signal=data_wdata][aria-pressed=true]').waitFor();
    await panel.getByLabel('Next signals').click();
    await panel.getByLabel('Previous signals').click();
    await page.locator('#diagramHeading').getByLabel('Open full Hierarchy').click();
    await page.locator('#componentTree [data-signal=data_wdata][aria-pressed=true]').waitFor();
  });

test('block histories survive pause and tab changes, and reset with the hardware', { timeout: 120000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  await page.goto(session.baseUrl + '/?runner=cpu&demo=glider');
  await page.waitForSelector('#systemMap .block-history path[d*="M"]', { state: 'attached' });
  await page.click('#pauseBtn');
  await page.waitForSelector('#executionState[data-state=Paused]');
  await page.click('#tab-componentTab');
  const viewer = page.locator('#componentTree');
  const history = viewer.locator('[data-block=pc_reg] .plot path');
  await history.waitFor({ state: 'attached' });
  const retained = await history.getAttribute('d');
  assert.match(retained || '', /M/);
  await page.click('#tab-ioTab');
  await page.click('#tab-componentTab');
  assert.equal(await history.getAttribute('d'), retained);
  await page.click('#resetBtn');
  await page.waitForFunction(() => document.getElementById('cycleCount')!.textContent === '0');
  assert.equal(await history.getAttribute('d'), '');
  await page.click('#runBtn');
  await viewer.locator('[data-block=pc_reg] .plot path[d*="M"]').waitFor({ state: 'attached' });
  await viewer.getByRole('switch', { name: 'Activity', exact: true }).click();
  assert.equal(await history.count(), 0);
  await page.click('#tab-ioTab');
  assert.equal(await page.isChecked('#sampleActivity'), false);
  await page.check('#sampleActivity');
  await page.waitForSelector('#systemMap .block-history path[d*="M"]', { state: 'attached' });
  assert.match((await page.textContent('#traceStatus'))!, /^Trace disabled/);
});

test('the full AO486 keeps all device histories visible at phone widths', { timeout: 90000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(session.baseUrl + '/?runner=ao486&demo=dos');
  await page.waitForSelector('#systemMap .device-history path[d*="M"]', { state: 'attached' });
  await page.click('#pauseBtn');
  await page.waitForSelector('#executionState[data-state=Paused]');
  await page.click('#tab-componentTab');
  const viewer = page.locator('#componentTree');
  await viewer.locator('.device .plot path[d*="M"]').first().waitFor({ state: 'attached' });
  for (const width of [390, 320, 540, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    const nodes = viewer.locator('.device');
    assert.equal(await nodes.count(), 18);
    const hidden = await nodes.evaluateAll(elements => elements.filter(el => {
      const { width, height } = el.querySelector('.plot')!.getBoundingClientRect();
      return width < 24 || height < 6 || el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    }).map(el => el.getAttribute('data-block')));
    assert.deepEqual(hidden, [], 'each device needs a readable plot and count at ' + width + 'px');
  }
});
