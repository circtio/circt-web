import test from 'node:test';
import assert from 'node:assert/strict';

import { GENERATED_RUNNER_PRESETS } from '../../app/components/runner/config/generated_presets';
import { startBrowserTest, waitForProjectReady } from './browser_test_harness';

const EXPECTED_RUNNERS = ['cpu', 'mos6502', 'apple2', 'gameboy', 'riscv', 'riscv_linux'] as const;
const DEFAULT_MEMORY_LENGTH = 768;
const DEFAULT_TRACE_ENABLED_ON_LOAD = false;

test('bundled presets start on Verilator at Max with tracing off', { timeout: 120000 }, async (t) => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const { browser, baseUrl } = session;

  const page = await browser.newPage();
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on('pageerror', (err) => {
    const message = String(err?.message || err);
    pageErrors.push(message);
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') {
      return;
    }
    const text = msg.text();
    if (text.includes('Failed to load resource: the server responded with a status of 404')) {
      return;
    }
    consoleErrors.push(text);
  });

  await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
  await waitForProjectReady(page);
  await page.keyboard.press('Control+k');
  await page.locator('#projectSearch').waitFor();
  for (const id of EXPECTED_RUNNERS) {
    await page.locator(`#project-option-${id}`).waitFor();
  }

  assert.equal(await page.inputValue('#backendSelect'), 'verilator');
  assert.equal(await page.inputValue('#runSpeed'), 'max');

  // The browser only receives the bundled app. Read the generated config in Bun.
  for (const runnerId of EXPECTED_RUNNERS) {
    const preset = GENERATED_RUNNER_PRESETS[runnerId];
    const traceEnabled = preset.traceEnabledOnLoad;
    assert.equal(preset?.preferredBackend, 'verilator', `${runnerId} preferred backend`);
    assert.equal(preset?.io?.memory?.dumpLength, DEFAULT_MEMORY_LENGTH, `${runnerId} memory dump length`);
    assert.equal(traceEnabled, DEFAULT_TRACE_ENABLED_ON_LOAD, `${runnerId} trace enabled on load`);
  }

  assert.deepEqual(pageErrors, [], `Unhandled page errors: ${pageErrors.join(' | ')}`);
  assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join(' | ')}`);
});
