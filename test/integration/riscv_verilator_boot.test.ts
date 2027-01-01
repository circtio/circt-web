import assert from 'node:assert/strict';
import test from 'node:test';
import { startBrowserTest } from './browser_test_harness';

// Run the real gallery paths through the serial prompt. The short atomic
// regression in riscv_linux_fetch.test.ts also runs without guest media.
for (const [runner, demo] of [['riscv', 'xv6'], ['riscv_linux', 'linux']]) {
  test(`${demo} boots at Max on Verilator and accepts a shell command`, {
    timeout: 3_900_000, skip: process.env.CIRCT_TEST_RISCV_BOOT !== '1'
  }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(session.baseUrl + '/?runner=' + runner + '&demo=' + demo);
    await page.waitForSelector(`#ioTab.active[data-runner="${runner}"] .map-node[data-block=cpu]`);
    assert.equal(await page.inputValue('#backendSelect'), 'verilator');
    assert.equal(await page.inputValue('#runSpeed'), 'max');

    async function waitForShell(requireResult = false) {
      await page.waitForFunction(({ linux, requireResult }) => {
        const text = document.getElementById('apple2TextScreen')!.textContent!.trim().replaceAll('\r', '');
        if (/Kernel panic|panic:|BUG: scheduling/.test(text)) throw Error(text);
        const prompt = linux ? /(?:^|\n)\s*(?:rhdl-sh\$|\/ #|#)$/ : /(?:^|\n)\s*\$$/;
        return prompt.test(text) && (!requireResult || /(?:^|\n)\s*42\s*\n/.test(text));
      }, { linux: demo === 'linux', requireResult }, {
        polling: 1000, timeout: requireResult ? 180_000 : 3_600_000
      });
    }

    await waitForShell();
    await page.fill('#apple2KeyInput', 'echo 42');
    await page.click('#apple2SendKeyBtn');
    await waitForShell(true);
    await page.click('#pauseBtn');
    await page.waitForSelector('#executionState[data-state=Paused]');
    assert.ok(await page.locator('#systemActivity .activity-plot path[d*="M"]').count());
    assert.deepEqual(errors, []);
  });
}
