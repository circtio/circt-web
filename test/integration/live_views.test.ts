import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowserTest, waitForApple2Startup } from './browser_test_harness';

test('System enables seven independent live panels and keeps the same running machine',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1360, height: 960 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(session.baseUrl + '/?runner=apple2&demo=keyboard');
    await waitForApple2Startup(page);
    assert.deepEqual((await page.locator('.tabs [role=tab]').allTextContents()).map(s => s.trim()),
      ['System', 'Hierarchy', 'Schematic', 'Memory', 'Waveforms', 'Editor']);
    const panels = ['controller', 'display', 'sound', 'diagram', 'schematic', 'memory', 'waveforms'];
    const cycle = () => page.locator('#cycleCount').evaluate(el => Number(el.textContent));
    const before = await cycle();
    for (const name of panels) {
      const toggle = page.locator('#systemViews input[value="' + name + '"]');
      assert.equal(await toggle.isEnabled(), true);
      await toggle.check();
      await page.locator('#ioTab [data-panel="' + name + '"]').waitFor();
    }
    await page.locator('[data-embedded-schematic] #componentVisual canvas').first().waitFor();
    for (const name of panels) {
      const bounds = await page.locator('#ioTab [data-panel="' + name + '"]').boundingBox();
      assert.ok(bounds && bounds.y + bounds.height <= 960, name + ' fits with the other live panels');
    }
    for (const name of panels) {
      const toggle = page.locator('#systemViews input[value="' + name + '"]');
      await toggle.uncheck();
      assert.equal(await page.locator('#ioTab [data-panel="' + name + '"]').isVisible(), false);
    }
    await page.waitForFunction(n => Number(document.querySelector('#cycleCount')?.textContent) > n, before);
    await page.check('#systemViews input[value=diagram]');
    await page.click('#systemMap [data-block=cpu]');
    await page.locator('#systemDiagram .trail').waitFor();
    await page.click('#tab-componentGraphTab');
    await page.locator('#componentGraphTab #componentVisual canvas').first().waitFor();
    assert.equal(await page.locator('#componentVisual').count(), 1);
    await page.click('#pauseBtn');
    assert.deepEqual(errors, []);
    await page.close();
  });
