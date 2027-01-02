import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import type { Page } from 'playwright';
import { isHistorical } from '../../app/components/processors/history';
import { RUNNER_PRESETS } from '../../app/components/runner/config/presets';
import { demos } from '../../app/components/overview/lib/catalog';
import { isProcessor } from '../../app/components/processors/experiments';
import { optionalAssets, startBrowserTest, waitForApple2Startup } from './browser_test_harness';

async function running(page: Page) {
  await page.waitForFunction(() => document.querySelector('#executionState')?.textContent === 'Running'
    && Number(document.querySelector('#cycleCount')?.textContent?.replaceAll(',', '')) > 0);
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
  });
  return errors;
}

async function checkLiveHardware(page: Page, runner: string) {
  assert.equal(await page.inputValue('#runSpeed'), 'max', runner);
  assert.equal(await page.inputValue('#backendSelect'), 'verilator', runner);
  await page.waitForFunction(() => {
    const graph = document.querySelector('#systemActivity .activity-plot path[d*="M"]');
    const device = document.querySelector('#systemMap :is(.block-history,.device-history) path[d*="M"]');
    return !!graph && !!device;
  });
  await page.click('#tab-componentTab');
  // Even a finite experiment should have a history after it has stopped.
  await page.waitForSelector('#componentTree .plot path[d*="M"]', { state: 'attached' });
  await page.click('#tab-ioTab');
  assert.match((await page.textContent('#traceStatus'))!, /^Trace disabled/);
}

async function image(page: Page) {
  return page.locator('#apple2HiresCanvas').evaluate(canvas => (canvas as HTMLCanvasElement).toDataURL());
}

test('the overview follows screen RAM, pauses, and keeps the running screen while exploring a real module',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = watchErrors(page);
    await page.goto(session.baseUrl + '/?runner=apple2&demo=video');
    await waitForApple2Startup(page);
    await running(page);
    await checkLiveHardware(page, 'apple2');
    await page.waitForSelector('.region-cells i[title*="changed"]');
    assert.equal(await page.locator('.region-cells i').count(), 32);
    assert.equal(await page.locator('.map-node').count(), 5);
    assert.match(await page.innerText('.metric-label b'), /^\$[\dA-F]{4}$/);
    assert.equal(await page.isVisible('#controlsPanel'), false);
    assert.equal(await page.locator('.io-details').getAttribute('open'), null);
    // The video program polls the keyboard and changes bit 7 of the grid
    // bytes. Require green pixels inside the newly drawn horizontal lines.
    await page.locator('#apple2HiresCanvas').press('a');
    await page.waitForFunction(() => {
      const ctx = document.querySelector<HTMLCanvasElement>('#apple2HiresCanvas')!.getContext('2d')!;
      const grid = ctx.getImageData(0, 119, 280, 73).data;
      let green = 0;
      for (let i = 1; i < grid.length; i += 4) if (grid[i] === 255) green++;
      return green > 280;
    });
    await page.click('#pauseBtn');
    await page.locator('#executionState[data-state="Paused"]').waitFor();
    // Wait for the last accepted display read, then confirm no free-running animation.
    await page.waitForTimeout(250);
    const before = await image(page);
    await page.waitForTimeout(300);
    assert.equal(await image(page), before);
    await page.uncheck('#sampleActivity');
    assert.equal(await page.isVisible('#systemActivity'), false);
    assert.equal(await page.innerText('.map-node[data-block="cpu"] span'), '—');
    await page.check('#sampleActivity');
    assert.equal(await page.isVisible('#systemActivity'), true);
    await page.click('.map-node[data-block="cpu"]');
    assert.equal(await page.getAttribute('.map-node[data-block="cpu"]', 'aria-pressed'), 'true');
    await page.locator('#systemDiagram').getByLabel('Focus in schematic').click();
    await page.waitForSelector('#componentGraphTab.active #componentVisual canvas');
    await page.waitForSelector('#ioTab.is-inset #apple2HiresCanvas');
    await page.waitForFunction(() => /cpu/i.test(document.querySelector('#componentGraphTitle')!.textContent!));
    await page.click('#runBtn');
    await page.waitForFunction(prev =>
      document.querySelector<HTMLCanvasElement>('#apple2HiresCanvas')!.toDataURL() !== prev, before);
    await page.click('#returnToSystem');
    assert.equal(await page.isVisible('#systemMap'), true);
    assert.equal(await page.isVisible('#hideInset'), false);
    await page.click('#exploreBlock');
    await page.click('#hideInset');
    assert.equal(await page.isVisible('#ioTab'), false);
    await page.click('#tab-ioTab');
    assert.match((await page.textContent('#traceStatus'))!, /Trace disabled \| changes 0/);
    assert.deepEqual(errors, []);
    await page.close();
  });

test('hardware demos boot the selected board without external game media and accept physical keyboard input',
  { timeout: 300000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage();
    const errors = watchErrors(page);
    const backends = new Set<string>();
    page.on('response', response => {
      if (response.ok() && response.url().endsWith('.wasm')) backends.add(new URL(response.url()).pathname);
    });
    await page.route(/\/(pop\.gb|dmg_boot\.bin|karateka_mem\.[^.]+|appleiigo\.rom)$/, route => {
      errors.push('Unexpected media request ' + route.request().url());
      return route.abort();
    });
    await page.goto(session.baseUrl + '/?runner=apple2&demo=video');
    await page.waitForSelector('#showDemos:enabled');
    await checkLiveHardware(page, 'apple2');
    assert.ok(backends.has('/assets/pkg/apple2_verilator.wasm'));
    await page.click('#showDemos');
    assert.equal(await page.locator('#demoGallery a[data-demo]').count(), demos.length);
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#demoGallery'), false);
    for (const demo of demos.filter(d => d.id !== 'video')) {
      if (demo.id === 'xv6' && process.env.RHDL_TEST_DIST_ONLY !== '1' &&
          !optionalAssets.xv6.files.every(file => existsSync(join(session.webRoot, 'assets', file)))) {
        t.diagnostic('The optional xv6 kernel and disk are missing. Skipping this gallery entry.');
        continue;
      }
      backends.clear();
      await page.click('#showDemos');
      await page.click(`a[data-demo="${demo.id}"]`);
      await page.waitForSelector(`#ioTab.active[data-runner="${demo.runner}"] .map-node[data-block="${demo.block}"][aria-pressed="true"]`);
      // Interactive devices keep clocking after the demonstration. Batch
      // diagnostics still need to report a verified terminal condition.
      const interactive = isHistorical(demo.runner) &&
        !['cray1', 'i4004', 'ym2151', 'pdp11'].includes(demo.runner);
      if (interactive) {
        await page.waitForSelector('#processorDisplay [data-machine="' + demo.runner + '"]');
        await running(page);
      } else if (demo.id === 'barrier') {
        // The chip8 board advances physical pad events before the first
        // monitored clock. Its complete boot is checked in processors.test.
        await page.waitForFunction(() => /[1-9][\d,]* pad events/.test(
          document.querySelector('#processorDisplay')?.textContent ?? ''
        ), undefined, { timeout: 90000 });
      } else if (isProcessor(demo.runner)) {
        // A short guest can already be complete at the first observation.
        await page.waitForSelector('#processorDisplay [data-status=passed]', { timeout: 65000 });
      } else {
        await running(page);
      }
      await checkLiveHardware(page, demo.runner);
      const binary = new URL(RUNNER_PRESETS[demo.runner].simulators.verilator.path, session.baseUrl);
      assert.ok(backends.has(binary.pathname), demo.id + ' must load ' + binary.pathname);
      assert.ok((await page.innerText('.map-info')).includes(demo.title));
      if (isProcessor(demo.runner)) {
        assert.equal(await page.isVisible('#processorDisplay'), true);
        assert.equal(await page.getAttribute('#executionState', 'data-state'),
          demo.id === 'barrier' || interactive ? 'Running' : 'Complete');
        if (demo.id === 'barrier') {
          assert.match(await page.innerText('.activity-plot[data-block=cpu]'), /Pad events|W-stage samples/);
        }
      } else if (demo.id === 'keyboard') {
        await page.click('#apple2TextScreen');
        await page.keyboard.type('circt 123!');
        await page.waitForFunction(() => document.querySelector('#apple2TextScreen')!.textContent!.split('\n')[4].startsWith('CIRCT 123!'));
        await page.waitForFunction(() => document.querySelector('#apple2KeyStatus')!.textContent!.endsWith('0'));
      } else if (demo.id === 'glider') {
        await page.waitForSelector('#gliderDetail span:not(:empty)');
        assert.equal(await page.getByRole('group', { name: 'Text display', exact: true }).count(), 1);
        await page.uncheck('#sampleActivity');
        // Both views must represent the same RAM read, even if the guest is
        // between erasing one pattern and drawing the next.
        const [crop, zoom] = await page.evaluate(() => {
          const screen = document.querySelector('#apple2TextScreen')!.textContent!.split('\n');
          const rows = [...screen.slice(-4), ...screen.slice(0, 10)];
          return [
            rows.map(row => row.slice(-7) + row.slice(0, 13)).join(''),
            Array.from(document.querySelectorAll('#gliderDetail span'), el => el.textContent || ' ').join('')
          ];
        });
        assert.equal(zoom.length, 20 * 14);
        assert.equal(zoom, crop);
        await page.click('#gliderZoom');
        assert.equal(await page.isVisible('#gliderDetail'), false);
        assert.equal(await page.isVisible('#apple2TextScreen'), true);
        await page.click('#gliderZoom');
        await page.waitForSelector('#gliderDetail span:not(:empty)');
      } else if (demo.id === 'mandelbrot') {
        assert.equal(await page.isVisible('#gliderZoom'), false);
        await page.waitForFunction(() => document.querySelector('#apple2TextScreen')!.textContent!.startsWith('########'));
        await page.setViewportSize({ width: 1121, height: 820 });
        assert.equal(await page.locator('#apple2TextScreen').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
        await page.setViewportSize({ width: 1280, height: 720 });
      } else if (demo.id === 'cycles') {
        await page.waitForFunction(() => /^[A-Z]{40}$/.test(document.querySelector('#apple2TextScreen')!.textContent!.split('\n')[4]));
      } else if (demo.id === 'lcd') {
        const lcd = page.locator('rhdl-gameboy canvas');
        await page.waitForFunction(() => Number(document.querySelector('rhdl-gameboy')!.shadowRoot!
          .querySelector('.frame')!.textContent!.replace(/\D/g, '')) >= 2);
        const frame = await lcd.evaluate(el => (el as HTMLCanvasElement).toDataURL());
        await page.waitForFunction(before => document.querySelector('rhdl-gameboy')!.shadowRoot!
          .querySelector('canvas')!.toDataURL() !== before, frame);
        // The sky at y = 0 has a constant shade while the skyline scrolls.
        const color = await lcd.evaluate(el => (el as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 1, 1).data[1]);
        await lcd.focus();
        await page.keyboard.down('ArrowRight');
        await page.waitForFunction(previous => document.querySelector('rhdl-gameboy')!.shadowRoot!
          .querySelector('canvas')!.getContext('2d')!.getImageData(0, 0, 1, 1).data[1] !== previous, color);
        await page.keyboard.up('ArrowRight');
        const panel = page.locator('rhdl-gameboy');
        const picker = panel.locator('input[type=file]');
        await picker.setInputFiles({ name: 'local.gb', mimeType: 'application/octet-stream', buffer: Buffer.alloc(32768) });
        await panel.getByRole('heading', { name: 'local.gb' }).waitFor();
        await panel.getByRole('button', { name: 'Moonlit skyline', exact: true }).click();
        await panel.getByRole('heading', { name: 'Moonlit skyline' }).waitFor();
      } else if (demo.id === 'triangle') {
        await page.waitForSelector('#sparcDisplay [data-core="1"]');
        assert.equal(await page.isVisible('#apple2TextScreen'), false);
        assert.equal(await page.isVisible('#apple2KeyInput'), false);
        await page.waitForSelector('.map-node[data-block="bus"] span:text-matches("[0-9]+ ACK")');
      } else if (demo.id === 'pipeline') {
        await page.waitForSelector('#pipelineDisplay [data-stage="EX"]');
        assert.equal(await page.isVisible('#sparcDisplay'), false);
        assert.equal(await page.isVisible('#dosBoot'), false);
        await page.waitForFunction(() => document.querySelector('#apple2TextScreen')!.textContent!.includes('Echo >'));
      } else if (demo.id === 'dos-cpu') {
        assert.equal(await page.inputValue('#runSpeed'), 'max');
        assert.equal(await page.locator('#dosHardware').isVisible(), false);
        assert.equal(await page.locator('#systemMap .map-node').count(), 5);
        await page.waitForFunction(() => document.querySelector('#apple2TextScreen')!.textContent!.includes('Starting MS-DOS'),
          null, { timeout: 60000 });
      } else if (demo.id === 'dos') {
        assert.equal(await page.inputValue('#runSpeed'), 'max');
        // The full BIOS executes more than 11 million clocks before its
        // first floppy request. Check its live bus while POST is running.
        await page.waitForFunction(() => Number(document.querySelector('#ddrTransfers')?.textContent) > 0);
        await page.click('#pauseBtn');
        assert.equal(await page.innerText('.map-node[data-block="floppy"] span'), 'Idle');
        assert.equal(await page.innerText('.drive-stats'), '0 sectors read · Read-only');
        assert.match(await page.innerText('.activity-plot[data-block="cpu"] .metric-label b'), /^\$[\dA-F]{8}$/);
        assert.match(await page.innerText('.region-strip .metric-label b'), /^\$B8000 – \$B8F9F$/);
        await page.setViewportSize({ width: 320, height: 820 });
        await page.waitForFunction(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('#apple2HiresCanvas')!;
          return canvas.width === 720 && canvas.height === 400 && canvas.clientWidth > 0 &&
            canvas.clientWidth <= canvas.parentElement!.clientWidth + 1 &&
            [...document.querySelectorAll('#systemActivity, #systemMap, .map-node span')]
              .every(el => el.scrollWidth <= el.clientWidth + 1);
        });
        await page.setViewportSize({ width: 1280, height: 720 });
      } else if (demo.id === 'xv6') {
        await page.waitForFunction(() => document.querySelector('#apple2TextScreen')!.textContent!.includes('xv6'));
        await page.click('#pauseBtn');
        await page.setViewportSize({ width: 320, height: 820 });
        await page.waitForFunction(() => {
          const screen = document.querySelector('#apple2TextScreen')!;
          const activity = document.querySelector('#systemActivity')!;
          return screen.textContent!.includes('xv6') && screen.scrollWidth <= screen.clientWidth + 1 &&
            activity.scrollWidth <= activity.clientWidth + 1;
        });
        await page.getByRole('button', { name: 'Send line' }).waitFor();
        await page.setViewportSize({ width: 1280, height: 720 });
      } else {
        assert.equal(demo.id, 'linux');
        await page.waitForFunction(() => document.querySelector('#eventLog')!.textContent!.includes('linux_bootstrap.bin'));
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  });

test('shared links preserve a dismissed inset, a cleared demo selection and Components exploration',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
    const errors = watchErrors(page);
    const follow = async () => {
      await page.click('#shareView');
      await page.waitForSelector('#shareStatus');
      const link = await page.evaluate(() => navigator.clipboard.readText());
      await page.goto(link);
      await running(page);
    };
    await page.goto(session.baseUrl + '/?runner=apple2&demo=keyboard&view=schematic&focus=input');
    await page.waitForSelector('#ioTab.is-inset #apple2TextScreen');
    await page.click('#tab-componentTab');
    await page.waitForSelector('#componentTab.active');
    await follow();
    await page.waitForSelector('#componentTab.active');
    await page.waitForSelector('#ioTab.is-inset #apple2TextScreen');
    assert.match(await page.innerText('#componentTree .selected-detail'), /keyboard/i);
    await page.click('#tab-componentGraphTab');
    await page.waitForSelector('#componentGraphTab.active #componentVisual canvas');
    await page.click('#hideInset');
    await follow();
    await page.waitForSelector('#componentGraphTab.active #componentVisual canvas');
    assert.equal(await page.isVisible('#ioTab'), false);
    assert.match(await page.innerText('#componentGraphTitle'), /keyboard/i);
    await page.click('#tab-ioTab');
    await page.waitForSelector('.map-node[data-block="input"][aria-pressed="true"]');
    await page.click('#clearBlock');
    await follow();
    await page.waitForSelector('#ioTab.active .map-node');
    assert.equal(await page.locator('.map-node[aria-pressed="true"]').count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
  });

test('presentation respects Escape during entry and still works when native fullscreen is denied',
  { timeout: 60000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage();
    const errors = watchErrors(page);
    await page.goto(session.baseUrl + '/?runner=generic');
    await page.waitForSelector('#presentView:enabled');
    // Deliver Escape before the browser grants the pending fullscreen request.
    await page.evaluate(() => {
      const shell = document.getElementById('appShell')!;
      const request = shell.requestFullscreen.bind(shell);
      shell.requestFullscreen = async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await request();
        shell.dataset.entered = 'true';
      };
    });
    await page.click('#presentView');
    await page.waitForSelector('#appShell[data-entered=true]:not(.presenting)');
    await page.waitForFunction(() => !document.fullscreenElement);
    assert.equal(await page.getAttribute('#presentView', 'aria-pressed'), 'false');

    await page.evaluate(() => {
      document.getElementById('appShell')!.requestFullscreen = async () => { throw new TypeError('Blocked'); };
    });
    await page.click('#presentView');
    await page.waitForSelector('#appShell.presenting');
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), false);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#appShell:not(.presenting)');
    assert.deepEqual(errors, []);
    await page.close();
  });

test('view links preserve board, focus and speed, omit private state, and respect reduced motion',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({
      viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write']
    });
    const errors = watchErrors(page);
    await page.goto(session.baseUrl + '/?runner=generic&view=system&speed=slow&inputs=private#trace');
    await page.waitForSelector('#portDisplay .port-list');
    assert.equal(await page.inputValue('#runSpeed'), 'slow');
    assert.equal(await page.locator('.map-node').count(), 3);
    assert.equal(await page.locator('.map-pulse').first().evaluate(el => getComputedStyle(el).transitionDuration), '0s');
    // The bundled Generic IR sample has stable reset and data-out signals.
    // Its state register and address port should still show the CPU running.
    await page.click('#runBtn');
    await page.waitForFunction(() => ['cpu', 'display'].every(block =>
      document.querySelector(`.activity-plot[data-block="${block}"] path`)?.getAttribute('d')));
    await page.click('#pauseBtn');
    await page.waitForSelector('#executionState[data-state="Paused"]');
    const [port, value] = await page.locator('.activity-plot[data-block="display"] .metric-label')
      .evaluate(el => Array.from(el.children, child => child.textContent));
    assert.ok(port && value);
    const row = page.locator('#portDisplay .port-list > div').filter({ hasText: port });
    assert.equal(await row.locator('b').innerText(), value);
    await page.locator('.map-node[data-block="display"]').press('Enter');
    await page.click('#shareView');
    await page.waitForSelector('#shareStatus');
    const link = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(link, session.baseUrl + '/?runner=generic&view=system&focus=display&speed=slow');
    await page.goto(link);
    await page.waitForSelector('.map-node[data-block="display"][aria-pressed="true"]');
    for (const width of [320, 390, 760, 915, 1024, 1270]) {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(() => {
        const selectors = ['.workspace-header', '.viewer-header', '#ioTab', '#systemMap', '#systemActivity'];
        return selectors.filter(s => {
          const el = document.querySelector(s)!;
          return el.scrollWidth > el.clientWidth + 1;
        });
      });
      assert.deepEqual(overflow, [], `${width} px overflow in ${overflow}`);
    }

    // Chromium cannot resize its window while the native fullscreen change
    // is pending. Exercise that transition after checking the mobile layouts.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('#presentView');
    await page.waitForFunction(() => document.fullscreenElement === document.getElementById('appShell'));
    await page.waitForSelector('#appShell.presenting');
    assert.equal(await page.isVisible('#runBtn'), true);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.fullscreenElement && !document.querySelector('#appShell.presenting'));
    assert.deepEqual(errors, []);
    await page.close();
  });
