import assert from 'node:assert/strict';
import test from 'node:test';
import { startBrowserTest, waitForApple2Startup } from './browser_test_harness';

test('live panels read Apple II screen RAM and watched pins while tracing is off',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1360, height: 940 } });
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(session.baseUrl + '/?runner=apple2&demo=keyboard&panels=display,sound,memory,waveforms');
    await waitForApple2Startup(page);
    await page.locator('#systemMemory table').waitFor();
    await page.locator('#systemWaveforms [role=listitem]').first().waitFor();
    assert.ok(await page.locator('#systemMonitors').evaluate(el => el.clientHeight < window.innerHeight));

    // The sound panel is a view. Closing it keeps the user's audio controls.
    const sound = page.getByRole('checkbox', { name: 'Enable speaker audio' });
    const volume = page.getByRole('slider', { name: 'Speaker volume' });
    await sound.check();
    await volume.fill('34');
    await page.getByRole('button', { name: 'Hide Sound' }).click();
    await page.check('#systemViews input[value=sound]');
    assert.equal(await sound.isChecked(), true);
    assert.equal(await volume.inputValue(), '34');
    await sound.uncheck();

    // Page to $0600, the echo program's first writable text cell. Its
    // position in the table varies with the responsive column and row count.
    const bytes = page.locator('#systemMemory td[data-address]');
    const echo = page.locator('#systemMemory td[data-address="1536"]');
    assert.equal(Number(await bytes.first().getAttribute('data-address')), 0x400);
    while (!await echo.count()) {
      const start = Number(await bytes.first().getAttribute('data-address'));
      assert.ok(start < 0x600);
      await page.getByRole('button', { name: 'Next memory page' }).click();
      await page.waitForFunction(n => Number(document.querySelector<HTMLElement>(
        '#systemMemory td[data-address]')?.dataset.address) > n, start);
    }
    assert.equal(await echo.innerText(), '00');
    await page.click('#apple2TextScreen');
    await page.keyboard.type('Q');
    await page.waitForFunction(() => document.querySelector('#apple2TextScreen')?.textContent?.split('\n')[4]?.startsWith('Q'));
    await page.waitForFunction(() => document.querySelector('#systemMemory td[data-address="1536"]')?.textContent?.trim() === 'D1');
    await page.waitForFunction(() => document.querySelector('#systemWaveforms .preview-range')?.textContent?.includes('–'));
    assert.match(await page.textContent('#traceStatus') ?? '', /^Trace disabled/);
    await page.click('#pauseBtn');
    await page.getByRole('button', { name: 'Previous memory page' }).click();
    await echo.waitFor({ state: 'detached' });

    // A user image replaces that pinned page. Its addresses match the
    // editor, and the same preview can switch back to live display bytes.
    await page.click('#tab-editorTab');
    await page.fill('#programSource', 'org $0800\n lda #$c1\n sta $0400\nspin: jmp spin');
    await page.click('#programBuild');
    await page.click('#programLoad');
    await page.locator('#editorProgram[data-loaded=true]').waitFor();
    await page.click('#tab-ioTab');
    await page.click('#runBtn');
    await page.locator('#systemMemory td[data-pc]').first().waitFor();
    assert.equal(await bytes.first().innerText(), 'A9');
    assert.equal(Number(await bytes.first().getAttribute('data-address')), 0x800);
    await page.locator('#systemMemory').getByRole('button', { name: 'Text', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#systemMemory td[data-address="1024"]')?.textContent?.trim() === 'C1');
    await page.click('#pauseBtn');
    for (const [label, tab] of [['Memory', 'memoryTab'], ['Waveforms', 'vcdTab']]) {
      await page.getByRole('button', { name: 'Expand ' + label }).click();
      await page.locator('#' + tab + '.active').waitFor();
      await page.click('#tab-ioTab');
      await page.getByRole('button', { name: 'Hide ' + label }).click();
      assert.equal(await page.isChecked('#systemViews input[value=' + label.toLowerCase() + ']'), false);
    }
    assert.deepEqual(errors, []);
    await page.close();
  });

test('a narrow Game Boy view monitors signed channel pins and a CPU8 has no audio controls',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 410, height: 840 } });
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(session.baseUrl + '/?runner=gameboy&demo=lcd&panels=sound,memory,waveforms');
    for (const name of ['audio_l', 'audio_r']) {
      const meter = page.getByRole('meter', { name });
      await meter.waitFor();
      assert.match(await meter.getAttribute('aria-valuetext') ?? '', /^audio_[lr] = -?\d+$/);
    }
    assert.equal(await page.locator('#toggleSound').isVisible(), false);
    await page.locator('#systemMemory td[data-address="32768"]').waitFor();
    assert.ok(await page.locator('#systemSound, #systemMemory').evaluateAll(
      panels => panels.every(el => el.scrollWidth <= el.clientWidth)));
    await page.goto(session.baseUrl + '/?runner=cpu&demo=glider&panels=sound,display');
    await page.locator('#ioTab[data-runner=cpu] #apple2TextScreen').waitFor();
    assert.equal(await page.locator('#systemViews input[value=sound]').isEnabled(), false);
    assert.equal(await page.locator('#systemSound').isVisible(), false);
    assert.deepEqual(errors, []);
    await page.close();
  });
