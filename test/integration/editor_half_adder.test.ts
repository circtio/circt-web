import test from 'node:test';
import assert from 'node:assert/strict';
import type { Worker } from 'playwright';
import { HALF_ADDER_SOURCE } from '../../app/components/editor/lib/half_adder';
import { openSettings, startBrowserTest, waitForApple2Startup } from './browser_test_harness';

test('half-adder regression measures edited Ruby in isolated interpreters', { timeout: 180000 }, async t => {
  const session = await startBrowserTest(t, { assets: 'mirb' });
  if (!session) return;
  const { browser, baseUrl } = session;
  const page = await browser.newPage({ viewport: { width: 1280, height: 780 } });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const closed: Promise<Worker>[] = [];
  const observeWorker = (worker: Worker) => {
    if (worker.url().endsWith('/mirb_worker.js')) closed.push(worker.waitForEvent('close'));
  };
  page.on('worker', observeWorker);

  const source = page.getByLabel('half_adder.rb', { exact: true }).and(page.locator('textarea'));
  const run = page.getByRole('button', { name: 'Run tests', exact: true });
  const results = page.locator('#editorVerification');
  const rows = () => results.locator('tbody tr').evaluateAll(trs =>
    trs.map(tr => Array.from(tr.querySelectorAll('td')).slice(0, 4).map(td => Number(td.textContent))));
  const waitFor = (state: string) => page.locator(`#editorVerification[data-state="${state}"]`).waitFor();
  const fixed = HALF_ADDER_SOURCE.replace('a | b', 'a ^ b');

  // The only input accepted from the URL is the packaged exercise name.
  const query = new URLSearchParams({ source: "raise 'url source'", code: "raise 'url code'" });
  await page.goto(`${baseUrl}/?example=half-adder&${query}`, { waitUntil: 'domcontentloaded' });
  await waitForApple2Startup(page);
  await page.locator('#editorTab.active').waitFor();
  await waitFor('failed');
  assert.equal(await source.inputValue(), HALF_ADDER_SOURCE);
  assert.equal(await results.locator('[data-summary]').textContent(), '3 of 4 passed');
  assert.deepEqual(await rows(), [[0,0,0,0], [0,1,1,0], [1,0,1,0], [1,1,1,1]]);
  assert.equal(await results.locator('tr[data-selected]').getAttribute('data-vector'), '3');
  assert.equal(await results.locator('[data-signal="sum"] [data-sample="3"][data-mismatch]').count(), 1);
  assert.equal(await page.locator('#editorRunnerTrace').isVisible(), false);
  const runnerTrace = await page.textContent('#traceStatus');

  await source.fill(fixed);
  await waitFor('empty');
  assert.deepEqual(await rows(), []);
  assert.equal(await results.locator('[data-sample]').count(), 0);
  await source.press('Control+Enter');
  await waitFor('passed');
  assert.equal(await results.locator('[data-summary]').textContent(), '4 of 4 passed');
  assert.deepEqual(await rows(), [[0,0,0,0], [0,1,1,0], [1,0,1,0], [1,1,0,1]]);

  // A reused VM would still have the previous HalfAdder definition.
  for (const [ruby, expected] of [
    ["require 'circt/dsl'", /uninitialized constant HalfAdder/],
    ['class HalfAdder', /SyntaxError in half_adder\.rb line 1/]
  ] as const) {
    await source.fill(ruby);
    await run.click();
    await waitFor('error');
    assert.match(await results.locator('[data-message]').innerText(), expected);
    assert.equal(await results.locator('table').isVisible(), false);
    assert.deepEqual(await rows(), []);
  }

  // Test a different circuit to distinguish measured output from a fixed
  // demonstration of the OR-to-XOR edit.
  await source.fill(fixed.replace('a & b', 'a | b'));
  await run.click();
  await waitFor('failed');
  assert.deepEqual(await rows(), [[0,0,0,0], [0,1,1,1], [1,0,1,1], [1,1,0,1]]);
  assert.equal(await results.locator('[data-expectation]').textContent(), 'Expected carry = 0');

  // Edits during an in-flight run invalidate its entire result.
  await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>('#exerciseRun')!.click();
    const field = document.querySelector<HTMLTextAreaElement>('#exerciseSource')!;
    field.value += '\n';
    field.dispatchEvent(new Event('input'));
  });
  await page.locator('#exerciseRun:enabled').waitFor();
  await waitFor('empty');
  assert.deepEqual(await rows(), []);

  await openSettings(page);
  await page.selectOption('#themeSelect', 'original');
  await page.setViewportSize({ width: 320, height: 740 });
  await page.getByRole('button', { name: 'Reset source' }).click();
  await waitFor('failed');
  assert.equal(await source.inputValue(), HALF_ADDER_SOURCE);
  for (const selector of ['#editorTab', '#exerciseSource', '#editorVerification']) {
    assert.equal(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth), true, selector);
  }
  await source.fill(fixed);
  await run.click();
  await waitFor('passed');
  assert.equal(await page.textContent('#traceStatus'), runnerTrace);
  assert.equal(await page.textContent('#cycleCount'), '0');
  assert.equal(closed.length, 8);
  await Promise.all(closed);
  page.off('worker', observeWorker);

  // Vim, its terminal and the runner's VCD remain a separate workspace.
  await page.setViewportSize({ width: 1280, height: 780 });
  await page.click('#editorWorkspaceBtn');
  await page.waitForFunction(() => document.querySelector('#editorStatus')?.textContent === 'vim.wasm ready');
  assert.equal(await results.isVisible(), false);
  assert.equal(await page.locator('#editorRunnerTrace').isVisible(), true);
  await page.click('#editorExecuteBtn');
  await page.waitForFunction(() => document.querySelector<HTMLElement>('#editorTerminalOutput')
    ?.dataset.terminalText?.includes('=> [[0, 0, 0, 0], [0, 1, 1, 0], [1, 0, 1, 0], [1, 1, 0, 1]]'));
  await page.click('#editorExerciseBtn');
  await waitFor('passed');
  assert.equal(await source.inputValue(), fixed);

  await page.goto(`${baseUrl}/?example=unknown&${query}`, { waitUntil: 'domcontentloaded' });
  await waitForApple2Startup(page);
  assert.equal(await page.locator('#ioTab.active').isVisible(), true);
  assert.equal(await page.locator('#editorExercise').isVisible(), false);
  assert.deepEqual(errors, []);
});
