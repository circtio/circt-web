import assert from 'node:assert/strict';
import test from 'node:test';
import type { Page } from 'playwright';
import { startBrowserTest } from './browser_test_harness';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
  return errors;
}

test('both W1 cores publish their totals and the System view stops on the final mailbox write',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1440, height: 952 } });
    const errors = watchErrors(page);
    const completed = async () => {
      await page.waitForSelector('#executionState[data-state=Complete]');
      await page.waitForSelector('#sparcDisplay .sp-board[data-status=passed]');
      assert.equal(await page.innerText('#cycleCount'), '3663');
      assert.equal(await page.innerText('.sp-result b'), '1,027');
      assert.equal(await page.locator('.sp-inputs [data-read=true]').count(), 8);
      assert.deepEqual(await page.locator('.sp-work b[data-stored=true]').allTextContents(), ['87', '940']);
      assert.deepEqual(await page.locator('.sp-total b').allTextContents(), ['1,027', '1,027']);
      assert.match((await page.textContent('#traceStatus'))!, /^Trace disabled/);
    };
    await page.goto(session.baseUrl + '/?runner=sparc64&demo=squares');
    await page.waitForSelector('#sparcDisplay .sp-board[data-status=pending]');
    await page.waitForSelector('.sp-inputs [data-read=true]');
    await completed();
    assert.equal(await page.innerText('.map-node[data-block=bus] span'), '835 ACK');
    assert.equal(await page.innerText('.map-node[data-block=display] span'), '1,027');
    await page.click('#tab-memoryTab');
    assert.ok(await page.isDisabled('#memoryWriteBtn'));
    assert.match(await page.innerText('#memoryDumpStatus'), /SPARC64 memory is read-only/);
    await page.click('#tab-ioTab');
    await page.setViewportSize({ width: 360, height: 810 });
    assert.ok(await page.locator('.sp-board').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.uncheck('#sampleActivity');
    await page.selectOption('#runSpeed', 'max');
    await page.click('#runBtn');
    await page.waitForSelector('.sp-board[data-status=pending]');
    await completed();
    await page.click('#stepBtn');
    await page.waitForFunction(() => document.querySelector('#cycleCount')!.textContent === '1');
    assert.equal(await page.locator('.sp-inputs [data-read=true]').count(), 0);
    await page.click('#resetBtn');
    await page.waitForFunction(() => document.querySelector('#cycleCount')!.textContent === '0');
    assert.equal(await page.innerText('.sp-result b'), '—');
    await page.click('.map-node[data-block=cpu1]');
    await page.click('#exploreBlock');
    await page.waitForSelector('#componentGraphTab.active #componentVisual canvas');
    assert.match(await page.innerText('#componentGraphTitle'), /sparc_1/);
    assert.deepEqual(errors, []);
    await page.close();
  });

test('the five RV32 stages follow clocked fetches, stalls and flushes, and the UART echoes mixed-case input',
  { timeout: 90000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage();
    const errors = watchErrors(page);
    await page.goto(session.baseUrl + '/?runner=riscv_pipeline&demo=pipeline');
    await page.waitForFunction(() => document.querySelector('#apple2TextScreen')!.textContent!.includes('Echo >'));
    assert.equal(await page.inputValue('#backendSelect'), 'interpreter');
    assert.equal(await page.locator('#pipelineDisplay .pipe-row > [data-stage]').count(), 5);
    await page.fill('#apple2KeyInput', 'Hello, RV32!');
    await page.click('#apple2SendKeyBtn');
    await page.waitForFunction(() => /Echo > Hello, RV32!\s+Echo >/.test(document.querySelector('#apple2TextScreen')!.textContent!));
    await page.click('#pauseBtn');
    await page.waitForSelector('#executionState[data-state=Paused]');
    await page.click('#resetBtn');
    await page.waitForFunction(() => document.querySelector('#cycleCount')!.textContent === '0');
    assert.equal(await page.textContent('[data-stage=IF] .pipe-pc'), '80000000');
    assert.equal(await page.innerText('.map-node[data-block=cpu] span'), '$80000000');
    await page.uncheck('#sampleActivity');
    for (let i = 1; i <= 8; i++) {
      await page.click('#stepBtn');
      await page.waitForFunction(step => Number(document.querySelector('#cycleCount')!.textContent) === step, i);
      if (i === 4) {
        assert.equal(await page.locator('.pipe-row [data-state=active]').count(), 5);
        assert.equal(await page.textContent('[data-stage=WB] .pipe-pc'), '80000000');
      }
      if (i === 5) assert.equal(await page.locator('.pipe-row [data-state=flush]').count(), 2);
    }
    assert.match(await page.innerText('.pipe-status'), /Stall/);
    await page.setViewportSize({ width: 320, height: 820 });
    assert.ok(await page.locator('.pipe-row').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.check('#sampleActivity');
    assert.equal(await page.innerText('.map-node[data-block=cpu] span'), '$' + await page.textContent('[data-stage=IF] .pipe-pc'));
    await page.click('#exploreBlock');
    await page.waitForSelector('#componentGraphTab.active #componentVisual canvas');
    assert.match(await page.innerText('#componentGraphTitle'), /pc_reg/);
    assert.equal(await page.isVisible('#pipelineDisplay'), false);
    assert.deepEqual(errors, []);
    await page.close();
  });
