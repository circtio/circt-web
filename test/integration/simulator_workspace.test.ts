import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { openSettings, startBrowserTest, waitForApple2Startup } from './browser_test_harness';

async function inView(page: Page, selector: string) {
  const dimensions = page.viewportSize()!;
  const box = await page.locator(selector).boundingBox();
  assert.ok(box, selector + ' should be visible');
  assert.ok(box.x >= 0 && box.x + box.width <= dimensions.width + 1 &&
    box.y >= 0 && box.y + box.height <= dimensions.height + 1,
    selector + ' outside viewport: ' + JSON.stringify(box));
}

async function checkBoardLayout(page: Page) {
  await inView(page, '#apple2HiresCanvas');
  const bounds = await page.evaluate(() => {
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    return {
      controls: rect('.io-toggle-row').bottom,
      top: rect('#apple2HiresCanvas').top,
      bottom: rect('#apple2HiresCanvas').bottom,
      panel: rect('.io-display-panel').bottom
    };
  });
  assert.ok(bounds.top >= bounds.controls && bounds.bottom <= bounds.panel, JSON.stringify(bounds));
}

test('a Pages cold start waits for isolation before loading the first board', { timeout: 60000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  // Serve the entry point with the same header limitations as GitHub Pages.
  const url = session.baseUrl + '/index.html?runner=apple2';
  await page.route(url, async route => {
    const response = await route.fetch();
    const headers = response.headers();
    delete headers['cross-origin-opener-policy'];
    delete headers['cross-origin-embedder-policy'];
    await route.fulfill({ response, headers });
  });
  await page.addInitScript(() => {
    const loads = JSON.parse(sessionStorage.getItem('loads') ?? '[]');
    sessionStorage.setItem('loads', JSON.stringify([...loads, window.crossOriginIsolated]));
    if (!window.crossOriginIsolated) {
      const workers = navigator.serviceWorker;
      const register = workers.register.bind(workers);
      workers.register = async (...args) => {
        // Let the test observe the page during a slow worker installation.
        await new Promise(resolve => window.addEventListener('install-worker', resolve, { once: true }));
        return register(...args);
      };
    }
  });
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(() => !!customElements.get('rhdl-app-shell'));
  const ranEarly = await page.evaluate(() => {
    const started = '__RHDL_UX_STATE__' in window;
    window.dispatchEvent(new Event('install-worker'));
    return started;
  });
  assert.equal(ranEarly, false);
  await page.waitForFunction(() => window.crossOriginIsolated);
  await waitForApple2Startup(page);
  assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.getItem('loads')!)), [false, true]);
  assert.equal(page.url(), url);
  await page.close();
});

test('simulator keeps the runner, clock controls and board accessible across viewport changes',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const { browser, baseUrl } = session;
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(baseUrl);
    await waitForApple2Startup(page);
    await inView(page, '#runBtn');
    await inView(page, '#projectSearch');
    await inView(page, '#currentProjectBtn');
    await inView(page, '#settingsToggleBtn');
    await checkBoardLayout(page);
    await page.locator('#stepBtn').click();
    await page.waitForFunction(() => Number(document.querySelector('#cycleCount')?.textContent) > 0);
    await page.locator('#runBtn').click();
    await page.locator('#executionState').getByText('Running', { exact: true }).waitFor();
    await page.locator('#pauseBtn').click();
    await page.locator('#executionState').getByText('Paused', { exact: true }).waitFor();
    assert.equal(await page.locator('#controlsPanel').isVisible(), false);
    await openSettings(page);
    await page.locator('#themeSelect').selectOption('original');
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).colorScheme), 'light');
    await page.locator('#themeSelect').selectOption('shenzhen');
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).colorScheme), 'dark');

    await page.setViewportSize({ width: 375, height: 812 });
    await page.locator('#controlsPanel').waitFor({ state: 'hidden' });
    await checkBoardLayout(page);
    for (const selector of ['#runBtn', '#resetBtn', '#currentProjectBtn', '#sidebarToggleBtn', '#settingsToggleBtn']) {
      await inView(page, selector);
    }
    await page.locator('#settingsToggleBtn').click();
    await inView(page, '#backendSelect');
    assert.equal(await page.getByRole('main').count(), 1);
    assert.equal(await page.locator('#tab-ioTab').evaluate(tab => !!tab.closest('[inert]')), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#controlsPanel').isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'settingsToggleBtn');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator('#projectsPanel').waitFor();
    await page.close();
  });

test('mobile navigation exposes every tool and keyboard selection follows the active panel',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const { browser, baseUrl } = session;
    const page = await browser.newPage({ viewport: { width: 320, height: 730 }, isMobile: true, hasTouch: true });
    await page.goto(baseUrl);
    await waitForApple2Startup(page);
    await checkBoardLayout(page);
    const tabs = page.getByRole('tab');
    assert.equal(await tabs.count(), 6);
    for (const id of ['ioTab', 'vcdTab', 'memoryTab', 'componentGraphTab', 'componentTab', 'editorTab']) {
      const selector = '[data-tab="' + id + '"]';
      await inView(page, selector);
      await page.locator(selector).tap();
      await page.locator('#' + id + '.active').waitFor();
      assert.equal(await page.locator(selector).getAttribute('aria-selected'), 'true');
      assert.ok(await page.locator('#' + id).evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1), id);
      if (id === 'editorTab') {
        assert.equal(await page.locator('#programSource').isVisible(), true);
        const source = await page.locator('.program-source').boundingBox();
        const output = await page.locator('.program-output').boundingBox();
        assert.ok(source && output && source.y + source.height <= output.y);
      }
    }
    await tabs.last().press('Home');
    await page.locator('#ioTab.active').waitFor();
    await tabs.first().press('ArrowRight');
    await page.locator('#componentTab.active').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-controls')), 'componentTab');
    await page.locator('#terminalToggleBtn').tap();
    await inView(page, '#terminalOutput');
    const canvas = page.locator('#terminalOutput canvas');
    await canvas.waitFor();
    assert.ok(await canvas.evaluate(el => {
      const host = el.closest('#terminalOutput')!;
      return host.scrollWidth <= host.clientWidth && host.scrollHeight <= host.clientHeight;
    }), 'Terminal should fit its drawer without a second scrollbar');
    await page.locator('#terminalToggleBtn').tap();
    await page.locator('#terminalPanel').waitFor({ state: 'hidden' });
    await page.close();
  });

test('trace setup, signal suggestions and breakpoints use the active model on a phone',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const { browser, baseUrl } = session;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.goto(baseUrl);
    await waitForApple2Startup(page);
    await page.locator('#tab-vcdTab').tap();
    await page.locator('#traceSettingsBtn').tap();
    await inView(page, '#traceStartBtn');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'traceStartBtn');
    await page.locator('#traceStartBtn').tap();
    await page.locator('#traceStatus').filter({ hasText: 'Trace enabled' }).waitFor();
    await page.locator('#viewWaveformsBtn').tap();
    await page.locator('#controlsPanel').waitFor({ state: 'hidden' });
    await page.locator('#stepBtn').tap();
    await page.locator('#waveformStatus').filter({ hasText: /Trace enabled .*changes [1-9]/ }).waitFor();
    await page.fill('#watchSignal', 'opcode');
    assert.equal(await page.locator('#signalOptions option[value="opcode_debug"]').count(), 1);
    await page.fill('#watchSignal', 'opcode_debug');
    await page.press('#watchSignal', 'Enter');
    assert.match(await page.innerText('#watchError'), /already/);
    await page.fill('#watchSignal', 'ram_we');
    await page.getByRole('button', { name: 'Remove watch ram_we', exact: true }).tap();
    await page.press('#watchSignal', 'Enter');
    await page.getByRole('button', { name: 'Remove watch ram_we', exact: true }).waitFor();
    await page.fill('#bpSignal', 'pc_debug');
    await page.fill('#bpValue', '0x100');
    await page.press('#bpValue', 'Enter');
    await page.locator('#bpList li').filter({ hasText: 'pc_debug=0x100' }).waitFor();
    await page.getByRole('button', { name: 'Remove breakpoint pc_debug', exact: true }).tap();
    await page.locator('#bpList li').waitFor({ state: 'detached' });
    await page.close();
  });

test('the project search waits for Enter and Follow PC finds the decoded instruction',
  { timeout: 120000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const { browser, baseUrl } = session;
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(baseUrl);
    await waitForApple2Startup(page);
    await page.fill('#projectSearch', 'mos6502');
    assert.equal(await page.getAttribute('#project-option-mos6502', 'aria-selected'), 'true');
    assert.equal(await page.getAttribute('#currentProjectName', 'data-runner'), 'apple2');
    assert.match(await page.innerText('#runnerStatus'), /Apple II/);
    await page.press('#projectSearch', 'Enter');
    await page.locator('#currentProjectName[data-runner="mos6502"]').waitFor();
    await page.locator('#projectSearch:enabled').waitFor();
    assert.match(await page.innerText('#runnerStatus'), /MOS 6502/);
    await page.click('.io-details summary');
    const pc = await page.locator('#apple2DebugBody tr').filter({ hasText: 'reg_pc' }).locator('td').last().innerText();
    assert.match(pc, /^0x[A-F0-9]{4}$/);
    await page.click('#tab-memoryTab');
    await page.locator('#memoryDumpPre').filter({ hasText: /[0-9A-F]{4}:/ }).waitFor();
    await page.check('#memoryFollowPc');
    await page.click('#memoryRefreshBtn');
    const instruction = page.locator('#memoryDisasmPre .asm-marker');
    await instruction.waitFor();
    assert.ok((await instruction.innerText()).startsWith('>> ' + pc.slice(2) + ':'));
    const line = await instruction.boundingBox();
    const panel = await page.locator('#memoryDisasmPre').boundingBox();
    assert.ok(line && panel && line.y >= panel.y && line.y + line.height <= panel.y + panel.height);
    await page.click('#tab-vcdTab');
    await page.fill('#bpSignal', 'reg_pc');
    assert.equal(await page.locator('#signalOptions option[value="reg_pc"]').count(), 1);
    assert.equal(await page.locator('#signalOptions option[value="pc_debug"]').count(), 0);
    await page.close();
  });

test('phone waveforms separate values from traces and Follow PC reflows the hex dump', {
  timeout: 120000
}, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 375, height: 730 }, isMobile: true, hasTouch: true });
  await page.goto(session.baseUrl);
  await waitForApple2Startup(page);
  await page.tap('#tab-vcdTab');
  await page.tap('#traceSettingsBtn');
  await page.tap('#traceStartBtn');
  await page.tap('#viewWaveformsBtn');
  await page.locator('#controlsPanel').waitFor({ state: 'hidden' });
  // A tap submits work to the simulation worker. Wait for each reported
  // edge, including the seventh, before triggering the instrumented click.
  for (let cycle = 1; cycle <= 7; cycle++) {
    await page.tap('#stepBtn');
    await page.locator('#cycleCount').getByText(String(cycle), { exact: true }).waitFor();
  }
  await page.locator('#stepBtn:enabled').waitFor();

  // Observe the actual canvas calls for one frame. Grid lines span the
  // entire panel. The waveform should stop before the first value glyph.
  const bounds = await page.locator('#canvasWrap canvas').evaluate(async (canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d')!;
    const { fillText, lineTo } = ctx;
    let end = 0, firstValue = Infinity, lastLabel = 0, time = 0;
    try {
      await new Promise<void>(resolve => {
        ctx.lineTo = function(x, y) {
          if (x < canvas.clientWidth) end = Math.max(end, x);
          lineTo.call(this, x, y);
        };
        ctx.fillText = function(text, x, y, maxWidth) {
          if (/^(0x[0-9a-f]+|[01])$/i.test(text)) firstValue = Math.min(firstValue, x);
          if (text.endsWith(']')) lastLabel = Math.max(lastLabel, y);
          if (text.startsWith('t=')) { time = y; resolve(); }
          fillText.call(this, text, x, y, maxWidth);
        };
        document.querySelector<HTMLButtonElement>('#stepBtn')!.click();
      });
      return { end, firstValue, lastLabel, time, height: canvas.parentElement!.clientHeight };
    } finally {
      ctx.lineTo = lineTo;
      ctx.fillText = fillText;
    }
  });
  assert.ok(bounds.end > 0 && Number.isFinite(bounds.firstValue) && bounds.end < bounds.firstValue, JSON.stringify(bounds));
  assert.ok(bounds.lastLabel > 0 && bounds.lastLabel < bounds.time && bounds.time < bounds.height, JSON.stringify(bounds));

  await page.locator('#cycleCount').getByText('8', { exact: true }).waitFor();
  await page.tap('#tab-memoryTab');
  const dump = page.locator('#memoryDumpPre');
  await dump.filter({ hasText: /[0-9A-F]{4}:/ }).waitFor();
  // Apple II enables Follow PC on the first memory render. Clicking the
  // checkbox while that read is in flight can turn it off.
  await page.locator('#memoryFollowPc:checked').waitFor();
  const instruction = page.locator('#memoryDisasmPre .asm-marker');
  await instruction.waitFor();
  const [, pc, opcode] = (await instruction.innerText()).match(/^>> ([0-9A-F]+): ([0-9A-F]{2})/)!;
  for (const width of [375, 320, 1600]) {
    await page.setViewportSize({ width, height: 730 });
    await page.waitForFunction(() => {
      const pre = document.querySelector('#memoryDump')?.shadowRoot?.querySelector('#memoryDumpPre');
      const byte = pre?.querySelector('.pc-byte')?.getBoundingClientRect();
      if (!pre || !byte) return false;
      const panel = pre.getBoundingClientRect();
      return byte.left >= panel.left && byte.right <= panel.right && byte.top >= panel.top && byte.bottom <= panel.bottom;
    });
    const row = (await dump.innerText()).split('\n').find(line => line.startsWith('>> '))!;
    const [, base, cells] = row.match(/^>> ([0-9A-F]+): (.*?)  /)!;
    const index = parseInt(pc, 16) - parseInt(base, 16);
    assert.equal(cells.split(' ')[index], opcode, row);
    assert.equal(await dump.locator('.pc-byte').innerText(), opcode, row);
  }
  await page.close();
});
