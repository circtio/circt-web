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

test('NVDLA classifies samples and a drawing with the same worker at phone width', { timeout: 180000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = failures(page);
  await page.goto(session.baseUrl + '/?runner=nvdla&demo=mnist');
  const panel = page.locator('#processorDisplay');
  const fits = async () => {
    assert.ok(await panel.evaluate(node => node.scrollHeight <= node.clientHeight + 1), 'MNIST panel fits');
  };
  const result = async (digit: string) => {
    await panel.locator('[data-status=passed] [data-prediction="' + digit + '"]').waitFor({ timeout: 60000 });
    await checkPanel(page);
    await fits();
    assert.equal((await page.innerText('#cycleCount')).replace(/,/g, ''), '39455');
    assert.equal(await panel.locator('[data-score]').count(), 10);
    assert.match(await panel.innerText(), /8,240/);
    assert.equal(await page.inputValue('#runSpeed'), 'max');
    assert.equal(await page.inputValue('#backendSelect'), 'verilator');
    await page.waitForSelector('#systemMap [data-block=display] .block-history path[d*="M"]', { state: 'attached' });
    assert.equal(await page.innerText('#systemMap [data-block=display] span'), '8,240 / 8,240');
  };
  await result('7');
  assert.match(await page.innerText('.map-info'), /highest score wins/i);
  assert.match((await page.getAttribute('#processorAssembly', 'href'))!, /mnist\.hpp\.txt$/);
  assert.equal(await panel.locator('[data-score="7"]').textContent(), '64');
  const origin = await page.evaluate(() => performance.timeOrigin);
  await panel.getByLabel('Feature maps', { exact: true }).selectOption('3-2');
  assert.equal(await panel.locator('.mnist-maps canvas').count(), 8);
  assert.equal(await panel.locator('.mnist-maps canvas').first().getAttribute('width'), '4');
  for (const [width, height] of [[1366, 768], [1024, 768], [320, 710]]) {
    await page.setViewportSize({ width, height });
    await fits();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.locator('a[data-variant="2"]').click();
  await result('2');
  assert.equal(new URL(page.url()).searchParams.get('variant'), '2');
  await panel.getByRole('button', { name: 'Draw', exact: true }).click();
  assert.equal(await panel.locator('[data-prediction]').count(), 0);
  await fits();
  const classify = panel.getByRole('button', { name: 'Classify', exact: true });
  assert.ok(await classify.isDisabled());
  const pad = panel.locator('canvas[data-pad]');
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  const move = (x: number, y: number) => page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 12 });
  await move(.24, .22);
  await page.mouse.down();
  await move(.77, .22);
  await move(.40, .82);
  await page.mouse.up();
  await classify.click();
  await result('7');
  assert.match(await panel.innerText(), /Your drawing/);
  assert.equal(new URL(page.url()).searchParams.has('variant'), false);
  await page.click('#resetBtn');
  await panel.locator('[data-status=ready]').waitFor();
  assert.equal(await panel.locator('[data-prediction]').count(), 0);
  assert.equal(await panel.locator('[data-score="7"]').textContent(), '—');
  assert.equal(await panel.locator('.mnist-maps canvas').count(), 0);
  await page.click('#stepBtn');
  await panel.getByText('Clearing buffer', { exact: true }).waitFor();
  await page.click('#runBtn');
  await result('7');
  await panel.getByRole('button', { name: 'Draw', exact: true }).click();
  await pad.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  assert.ok(await classify.isEnabled());
  await panel.getByRole('button', { name: 'Clear', exact: true }).click();
  assert.ok(await classify.isDisabled());
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  await result('7');
  const input = () => panel.locator('.mnist-image canvas').evaluate(node => (node as HTMLCanvasElement).toDataURL());
  const previous = await input();
  // Replace a custom image partway through replay. Both images use
  // the same variant ID, but the board and the display must change.
  await page.click('#stepBtn');
  await panel.getByText('Clearing buffer', { exact: true }).waitFor();
  await panel.getByRole('button', { name: 'Draw', exact: true }).click();
  await pad.focus();
  await page.keyboard.press('Space');
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Enter');
  await result('1');
  assert.notEqual(await input(), previous);
  await panel.getByRole('button', { name: 'Draw', exact: true }).click();
  await panel.locator('a[data-variant="0"]').click();
  await result('0');
  assert.equal(await page.evaluate(() => performance.timeOrigin), origin);
  assert.deepEqual(errors, []);
});

test('NVDLA pauses at a layer interrupt and exposes the final scores in memory', { timeout: 120000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = failures(page);
  await page.goto(session.baseUrl + '/?runner=nvdla');
  const panel = page.locator('#processorDisplay');
  await panel.locator('[data-status=ready]').waitFor();
  await page.click('#tab-vcdTab');
  await page.fill('#bpSignal', 'layers_done');
  await page.fill('#bpValue', '1');
  await page.click('#addBpBtn');
  await page.click('#tab-ioTab');
  await page.click('#runBtn');
  await panel.getByText(/1\/5 layers · 4,608\/8,240 bytes checked/).waitFor({ timeout: 60000 });
  await page.locator('#executionState[data-state=Paused]').waitFor();
  assert.equal((await page.innerText('#cycleCount')).replace(/,/g, ''), '25073');
  assert.equal(await panel.locator('.mnist-maps canvas').count(), 8);
  assert.equal(await panel.locator('[data-prediction]').count(), 0);
  assert.equal(await panel.locator('[data-score="7"]').textContent(), '—');

  await page.click('#tab-vcdTab');
  await page.click('#clearBpBtn');
  await page.click('#tab-ioTab');
  await page.click('#runBtn');
  await panel.locator('[data-status=passed] [data-prediction="7"]').waitFor();
  await page.click('#tab-memoryTab');
  await page.locator('#memoryDumpPre').filter({ hasText: /7000: E0 ED 09 05 CD D9 A4 40 F2 01/ }).waitFor();
  assert.equal(await page.isDisabled('#memoryWriteBtn'), true);
  assert.deepEqual(errors, []);
});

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

test('processor links keep an explicit speed on reload and across workloads', { timeout: 120000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  const errors = failures(page);
  await page.goto(session.baseUrl + '/?runner=nvdla&demo=filters&speed=normal');
  const panel = page.locator('#processorDisplay');
  const variant = panel.locator('a[data-variant=identity]');
  const linkSpeed = (href: string | null) => new URL(href!, session.baseUrl).searchParams.get('speed');
  assert.equal(linkSpeed(await variant.getAttribute('href')), 'normal');
  await variant.click();
  await panel.locator('[data-variant=identity][aria-current=page]').waitFor();
  await page.waitForURL(/variant=identity/);
  assert.equal(linkSpeed(page.url()), 'normal');
  await panel.locator('[data-status=passed]').waitFor({ timeout: 60000 });
  await page.selectOption('#runSpeed', 'slow');
  assert.equal(linkSpeed(await variant.getAttribute('href')), 'slow');
  await panel.getByRole('link', { name: 'MNIST demo' }).click();
  await panel.locator('a[data-variant="2"]').waitFor();
  assert.equal(await page.inputValue('#runSpeed'), 'slow');
  const filters = panel.getByRole('link', { name: 'Inspect filters' });
  assert.equal(linkSpeed(await filters.getAttribute('href')), 'slow');
  await page.selectOption('#runSpeed', 'max');
  assert.equal(linkSpeed(await filters.getAttribute('href')), 'max');
  assert.deepEqual(errors, []);
});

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
  await page.goto(session.baseUrl + '/?runner=sparc_t1&demo=barrier');
  await page.waitForSelector('#processorDisplay [data-status=ready]', { timeout: 90000 });
  assert.equal(await page.inputValue('#runSpeed'), 'max');
  // A full chip8 boot takes minutes. Report both the reset phase (no
  // monitored clocks yet) and later progress when running this test in CI.
  const report = setInterval(async () => {
    const line = await page.locator('#processorDisplay').innerText({ timeout: 5000 }).catch(() => '');
    if (line) console.info('chip8', line.split('\n')[1], line.trim().split('\n').at(-1));
  }, 60000);
  try {
    // Check the charts while the cores are working. At the end the
    // memory system can keep draining long after the cores have stopped.
    await page.click('#tab-componentTab');
    const blocks = page.locator('#componentTree [data-block^=sparc]');
    await page.waitForSelector('#componentTree [data-block^=sparc] .plot path[d*="M"]', {
      state: 'attached', timeout: 6900000
    });
    assert.equal(await blocks.count(), 8);
    await page.click('#tab-ioTab');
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
  await page.click('#tab-componentTab');
  await page.waitForSelector('#componentTree [data-block=sparc0]');
  const results = page.locator('#componentTree [data-block^=sparc] .sub');
  assert.deepEqual(await results.allTextContents(), Array(8).fill('4/4 passed'));
  assert.deepEqual(errors, []);
});
