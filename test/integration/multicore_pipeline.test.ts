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

test('both W1 cores draw alternating rows and stop on the final mailbox write',
  { timeout: 240000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1440, height: 952 } });
    const errors = watchErrors(page);
    const board = page.locator('#sparcDisplay .sp-board');
    const colors = () => board.locator('canvas').evaluate(canvas => {
      const ctx = (canvas as HTMLCanvasElement).getContext('2d')!;
      const pixels = ctx.getImageData(0, 0, 256, 128).data;
      const lit = [0, 0];
      const palette = new Set<string>();
      for (let i = 0; i < pixels.length; i += 4) {
        if (!pixels[i + 3]) continue;
        lit[(i >> 10) & 1]++;
        palette.add(pixels.slice(i, i + 3).join(','));
      }
      return { lit, colors: palette.size };
    });
    const complete = async () => {
      await page.waitForSelector('#executionState[data-state=Complete]', { timeout: 100000 });
      await page.waitForSelector('#sparcDisplay .sp-board[data-status=passed]');
      assert.equal((await page.innerText('#cycleCount')).replace(/,/g, ''), '94039');
      assert.deepEqual(await board.locator('.sp-core strong').allTextContents(), ['64/64', '64/64']);
      assert.deepEqual(await colors(), { lit: [729, 1458], colors: 2 });
      assert.match((await page.textContent('#traceStatus'))!, /^Trace disabled/);
    };
    await page.goto(session.baseUrl + '/?runner=sparc64&demo=triangle');
    await page.waitForSelector('#sparcDisplay .sp-board[data-status=pending]');
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll<HTMLProgressElement>('#sparcDisplay progress'))
        .filter(p => p.value > 0 && p.value < p.max).length === 2);
    await page.click('#pauseBtn');
    await page.waitForSelector('#executionState[data-state=Paused]');
    const partial = await colors();
    assert.ok(partial.lit[0] > 0 && partial.lit[1] > 0);
    assert.ok(partial.lit[0] + partial.lit[1] < 2187);
    await page.click('#runBtn');
    await complete();
    assert.equal(await page.innerText('.map-node[data-block=bus] span'), '22859 ACK');
    assert.equal(await page.innerText('.map-node[data-block=display] span'), '128');
    assert.match(await page.innerText('.region-strip'), /\$2000 .*\$2FFF/);
    await page.click('#tab-memoryTab');
    assert.ok(await page.isDisabled('#memoryWriteBtn'));
    assert.match(await page.innerText('#memoryDumpStatus'), /SPARC64 memory is read-only/);
    await page.click('#tab-ioTab');
    await page.setViewportSize({ width: 360, height: 810 });
    assert.ok(await board.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1));
    await page.uncheck('#sampleActivity');
    await page.selectOption('#runSpeed', 'max');
    await page.click('#runBtn');
    await page.waitForSelector('#sparcDisplay .sp-board[data-status=pending]');
    await complete();
    await page.click('#stepBtn');
    await page.waitForFunction(() => document.querySelector('#cycleCount')!.textContent === '1');
    assert.deepEqual(await colors(), { lit: [0, 0], colors: 0 });
    await page.click('#resetBtn');
    await page.waitForFunction(() => document.querySelector('#cycleCount')!.textContent === '0');
    assert.deepEqual(await board.locator('.sp-core strong').allTextContents(), ['0/64', '0/64']);
    await page.click('.map-node[data-block=cpu1]');
    await page.locator('#systemDiagram').getByLabel('Focus in schematic').click();
    await page.waitForSelector('#componentGraphTab.active #componentVisual canvas');
    assert.match((await page.innerText('#componentGraphTitle')), /sparc_1/);
    await page.goto(session.baseUrl + '/?runner=sparc64&demo=squares');
    await page.waitForSelector('#sparcDisplay .sp-board canvas');
    await page.waitForFunction(() => Number(document.getElementById('cycleCount')?.textContent) > 0);
    assert.equal(await page.innerText('#screenName'), 'Sierpiński triangle');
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
    await page.click('#componentGraphTab [data-source]');
    const tree = page.locator('#componentTree');
    await tree.getByRole('region', { name: 'Ruby source' }).waitFor();
    assert.match(await tree.locator('.fileinfo').innerText(), /program_counter\.rb/);
    await tree.getByRole('button', { name: 'Verilog', exact: true }).click();
    await tree.getByRole('region', { name: 'Verilog source' }).waitFor();
    assert.match(await tree.locator('.fileinfo').innerText(), /riscv_program_counter\.v/);
    assert.deepEqual(errors, []);
    await page.close();
  });
