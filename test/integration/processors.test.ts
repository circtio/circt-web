import assert from 'node:assert/strict';
import test from 'node:test';
import type { Page } from 'playwright';
import { startBrowserTest } from './browser_test_harness';

function failures(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', resource => { if (resource.status() >= 400) errors.push(resource.url()); });
  return errors;
}

async function checkPanel(page: Page) {
  const root = page.locator('#processorDisplay');
  assert.equal(await root.isVisible(), true);
  assert.equal(await page.locator('#apple2TextScreen').isVisible(), false);
  assert.equal(await page.locator('#systemController').isVisible(), false);
  assert.equal(await root.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
  assert.match((await page.getAttribute('#processorSource', 'href'))!, /source\.tar\.gz$/);
}

for (const [runner, demo, cases] of [
  ['boom', 'pixels', [['mixed', 583, '26 recoveries'], ['alternating', 461, '12 recoveries'], ['grouped', 509, '19 recoveries']]],
  ['a2o', 'chains', [['split', 1190, '3 clocks'], ['serial', 1190, '15 clocks']]],
  ['sparc_t2', 'strands', [['all', 525, '97 dual picks'], ['same', 422, '0 dual picks'], ['split', 418, '6 dual picks']]]
] as const) {
  test(runner + ' runs the selected processor experiments on real worker snapshots', { timeout: 180000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1440, height: 940 } });
    const errors = failures(page);
    await page.goto(session.baseUrl + '/?runner=' + runner + '&demo=' + demo);
    const navigation = await page.evaluate(() => performance.timeOrigin);
    for (const [index, [variant, clocks, text]] of cases.entries()) {
      if (index) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.click('#processorDisplay a[data-variant="' + variant + '"]');
        await page.waitForSelector('#processorDisplay a[data-variant="' + variant + '"][aria-current=page]');
      }
      await page.waitForSelector('#processorDisplay [data-status=passed]', { timeout: 45000 });
      await checkPanel(page);
      assert.equal(await page.evaluate(() => performance.timeOrigin), navigation);
      assert.match((await page.getAttribute('#processorAssembly', 'href'))!, /\.s\.txt$/);
      const display = page.locator('#processorDisplay');
      assert.equal(await display.locator('a[data-variant] small').count(), index + 1);
      assert.ok((await display.innerText()).includes(text));
      assert.equal(await display.locator('a[aria-current=page]').getAttribute('data-variant'), variant);
      assert.equal((await page.innerText('#cycleCount')).replace(/,/g, ''), String(clocks));
      assert.equal(await page.getAttribute('#executionState', 'data-state'), 'Complete');
      if (index === 0) {
        await page.click('#resetBtn');
        await page.waitForSelector('#processorDisplay [data-status=ready]');
        await page.click('#stepBtn');
        await page.waitForFunction(() => document.querySelector('#cycleCount')?.textContent === '1');
      }
    }
    await page.click('#tab-memoryTab');
    assert.equal(await page.isDisabled('#memoryWriteBtn'), true);
    assert.deepEqual(errors, []);
  });
}

test('NVDLA shows signed outputs from three real convolutions on desktop and mobile', { timeout: 240000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = failures(page);
  await page.goto(session.baseUrl + '/?runner=nvdla&demo=filters');
  const navigation = await page.evaluate(() => performance.timeOrigin);
  const panel = page.locator('#processorDisplay');
  for (const [variant, sum, result] of [['edges', 184, 127], ['identity', 48, 48], ['sharpen', 136, 127]] as const) {
    if (variant !== 'edges') {
      await page.setViewportSize({ width: 360, height: 780 });
      await panel.locator('[data-variant=' + variant + ']').click();
      await panel.locator('[data-variant=' + variant + '][aria-current=page]').waitFor();
    }
    await panel.locator('[data-status=passed]').waitFor({ timeout: 65000 });
    await checkPanel(page);
    assert.equal(await panel.evaluate(node => node.scrollHeight <= node.clientHeight + 1), true);
    assert.equal(await page.evaluate(() => performance.timeOrigin), navigation);
    assert.equal(await page.innerText('#processorAssembly'), 'Layer code');
    assert.match((await page.getAttribute('#processorAssembly', 'href'))!, /layer\.hpp\.txt$/);
    assert.equal(await panel.locator('[data-pixel]').count(), 64);
    assert.equal(await panel.locator('[data-pending]').count(), 0);
    assert.match(await panel.innerText(), /512\/512/);
    assert.equal(await page.getAttribute('#executionState', 'data-state'), 'Complete');
    assert.equal((await page.innerText('#cycleCount')).replace(/,/g, ''), '9672');
    const pixel = panel.locator('[data-pixel="3"]');
    await pixel.click();
    assert.deepEqual(await panel.locator('.dla-readout b').allTextContents(), [String(sum), String(result)]);
    if (variant === 'edges') {
      const input = panel.getByLabel('Input channel', { exact: true });
      const output = panel.getByLabel('Output channel', { exact: true });
      await output.selectOption('1');
      await input.selectOption('6');
      assert.deepEqual(await panel.locator('.dla-readout b').allTextContents(), ['-17', '39', '39']);
      await output.selectOption('4');
      assert.deepEqual(await panel.locator('.dla-readout b').allTextContents(), ['0', '523', '127']);
      await input.selectOption('0');
      await output.selectOption('0');
      assert.equal((await page.innerText('#cycleCount')).replace(/,/g, ''), '9672');
    }
    await pixel.press('ArrowLeft');
    assert.equal(await panel.locator('[aria-pressed=true]').getAttribute('data-pixel'), '2');
    if (variant === 'edges') assert.equal(await panel.locator('.dla-readout b').last().innerText(), '-96');
  }
  await page.click('#resetBtn');
  await panel.locator('[data-status=ready]').waitFor();
  assert.equal(await panel.locator('[data-pending]').count(), 64);
  await page.click('#stepBtn');
  await page.waitForFunction(() => document.querySelector('#cycleCount')?.textContent === '1');
  assert.deepEqual(errors, []);
});

test('T1 keeps its scrubber separate from the chip8 worker', { timeout: 180000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = failures(page);
  await page.goto(session.baseUrl + '/?runner=sparc_t1');
  await page.waitForSelector('#processorDisplay [data-status=ready]', { timeout: 90000 });
  await checkPanel(page);
  await page.click('#processorDisplay [data-recorded]');
  const range = page.locator('#processorDisplay input[type=range]');
  await range.fill('27040');
  assert.match(await page.innerText('#processorDisplay'), /32 good traps/);
  assert.equal(await page.innerText('#cycleCount'), '0');
  await page.click('#processorDisplay [data-live]');
  await page.click('#runBtn');
  await page.waitForFunction(() => /[1-9][\d,]* pad events/.test(document.querySelector('#processorDisplay')?.textContent ?? ''),
    undefined, { timeout: 90000 });
  await page.click('#pauseBtn');
  await page.waitForSelector('#executionState[data-state=Paused]');
  await page.setViewportSize({ width: 375, height: 812 });
  await checkPanel(page);
  await page.click('#resetBtn');
  await page.waitForSelector('#processorDisplay [data-status=ready]');
  assert.deepEqual(errors, []);
});

test('T1 drains all stores and validates the final L2 lines in a live worker', {
  skip: !process.env.CIRCT_WEB_CHIP8_FULL, timeout: 7200000
}, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = failures(page);
  await page.goto(session.baseUrl + '/?runner=sparc_t1&demo=barrier&speed=max');
  await page.waitForSelector('#processorDisplay [data-status=ready]', { timeout: 90000 });
  assert.equal(await page.inputValue('#runSpeed'), 'max');
  // A full chip8 boot takes minutes. Report both the reset phase (no
  // monitored clocks yet) and later progress when running this test in CI.
  const report = setInterval(async () => {
    const line = await page.locator('#processorDisplay').innerText({ timeout: 5000 }).catch(() => '');
    if (line) console.info('chip8', line.split('\n')[1], line.trim().split('\n').at(-1));
  }, 60000);
  try {
    await page.waitForSelector('#processorDisplay [data-status]:not([data-status=ready])', { timeout: 7000000 });
  } finally {
    clearInterval(report);
  }
  assert.equal(await page.locator('#processorDisplay [data-status]').getAttribute('data-status'), 'passed');
  const display = await page.innerText('#processorDisplay');
  assert.match(display, /32 good traps/);
  assert.match(display, /128 stores/);
  assert.match(display, /passed all 129 byte checks/);
  assert.equal((await page.innerText('#cycleCount')).replace(/,/g, ''), '27168');
  assert.equal(await page.getAttribute('#executionState', 'data-state'), 'Complete');
  assert.deepEqual(errors, []);
});
