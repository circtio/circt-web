import test from 'node:test';
import assert from 'node:assert/strict';
import type { GameBoySession } from '../../app/components/gameboy/lib/session';
import { startBrowserTest } from './browser_test_harness';

test('CPU8 changes speed while running and keeps exact Step and Reset sizes', { timeout: 120000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(session.baseUrl + '/index.html?runner=cpu', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#runSpeed:enabled');
  assert.equal(await page.getAttribute('#currentProjectName', 'data-runner'), 'cpu');
  assert.equal(await page.inputValue('#runSpeed'), 'max');
  assert.equal(await page.textContent('#executionState'), 'Paused');

  const cycles = async () => Number((await page.textContent('#cycleCount'))?.replace(/,/g, ''));
  const waitForCycles = (minimum: number) => page.waitForFunction(n =>
    Number(document.querySelector('#cycleCount')?.textContent?.replace(/,/g, '')) >= n, minimum);
  assert.equal(await cycles(), 0);
  await page.selectOption('#runSpeed', 'slow');
  const start = await page.evaluate(() => performance.now());
  await page.click('#runBtn');
  await waitForCycles(4);
  const slow = await cycles();
  const elapsed = await page.evaluate(() => performance.now()) - start;
  // The first cycle is immediate. Check the upper bound only, so a busy
  // CI worker can run slower without invalidating the test.
  assert.ok(slow <= 1 + elapsed / 125, `Slow ran ${slow} cycles in ${elapsed} ms`);
  assert.match(await page.innerText('#achievedSpeed'), /[1-9]/);

  for (const speed of ['normal', 'max']) {
    const before = await cycles();
    await page.selectOption('#runSpeed', speed);
    await waitForCycles(before + 2000);
    assert.equal(await page.textContent('#executionState'), 'Running');
  }
  await page.click('#pauseBtn');
  await page.click('#resetBtn');
  await page.waitForFunction(() => document.querySelector('#cycleCount')?.textContent === '0');
  assert.equal(await page.textContent('#executionState'), 'Paused');
  assert.equal(await page.inputValue('#runBatch'), '2000');
  assert.equal(await page.inputValue('#stepTicks'), '100');
  await page.selectOption('#runSpeed', 'slow');
  await page.click('#stepBtn');
  await waitForCycles(100);
  assert.equal(await cycles(), 100);
  assert.equal(await page.textContent('#executionState'), 'Paused');
  assert.deepEqual(errors, []);
});

type GameBoyPanel = HTMLElement & { board: GameBoySession };

test('Game Boy speed switches preserve every dot of the LCD demo', { timeout: 120000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(session.baseUrl + '/index.html?runner=gameboy&demo=lcd', { waitUntil: 'domcontentloaded' });
  const panel = page.locator('rhdl-gameboy');
  await panel.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  assert.equal(await page.inputValue('#runSpeed'), 'max');
  for (const speed of ['max', 'slow', 'normal', 'max']) {
    await page.selectOption('#runSpeed', speed);
    const frame = await panel.evaluate(el => (el as GameBoyPanel).board.sim.runner_frame_count());
    await page.waitForFunction(({ frame, mode }) => {
      const { board } = document.querySelector<GameBoyPanel>('rhdl-gameboy')!;
      return !board.usingFallback && board.workerMode === mode && board.sim.runner_frame_count() >= frame + 2;
    }, { frame, mode: speed === 'normal' ? 'paced' : 'exact' });
  }
  await page.click('#pauseBtn');
  // Replay the displayed clock count from the same power-on state in a
  // single call. Compare all registers, RAM, mapper bytes and LCD pixels.
  const matches = await panel.evaluate(el => {
    const { board } = el as GameBoyPanel;
    const dots = Number(document.querySelector('#cycleCount')?.textContent?.replace(/,/g, '')) - board.startDots;
    const snapshot = () => board.sim.runnerMemRead(11, 0, 262144);
    const played = snapshot();
    board.restart();
    const direct = board.sim.runner_run_cycles(dots);
    const replay = snapshot();
    return direct?.cycles_run === dots && played.length > 23040 && played.length === replay.length &&
      played.every((value, i) => replay[i] === value);
  });
  assert.ok(matches, 'switching clocks dropped or duplicated Game Boy state');
  assert.deepEqual(errors, []);
});
