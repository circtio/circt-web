import test from 'node:test';
import assert from 'node:assert/strict';
import type { createVerificationPanel } from '../../app/components/editor/ui/verification_panel';
import { SHELL_BASE_STYLE } from '../../app/components/shell/ui/styles/base_style';
import { SHELL_THEME_STYLE } from '../../app/components/shell/ui/styles/theme_style';
import { startBrowserTest } from './browser_test_harness';

declare global {
  interface Window {
    verificationPanel: ReturnType<typeof createVerificationPanel>;
  }
}

test('editor verification links measured samples, failed bits and keyboard selection', { timeout: 60000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  // Exercise panel inputs independently of the mruby worker, including
  // malformed results that the editor normally rejects before rendering.
  const build = await Bun.build({
    entrypoints: [session.webRoot + '/app/components/editor/ui/verification_panel.ts'],
    target: 'browser'
  });
  assert.ok(build.success, build.logs.join('\n'));
  const page = await session.browser.newPage({ viewport: { width: 1080, height: 620 } });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setContent(`<!doctype html><html lang="en"><head><title>Panel test</title>
    <style>${SHELL_BASE_STYLE}${SHELL_THEME_STYLE}main{padding:12px}</style></head>
    <body class="theme-shenzhen"><main><h1>Editor</h1><section class="subpanel"></section></main></body></html>`);
  await page.evaluate(async source => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const module = await import(url);
    window.verificationPanel = module.createVerificationPanel(document.querySelector('section'));
    URL.revokeObjectURL(url);
  }, await build.outputs[0].text());

  const state = () => page.getAttribute('section', 'data-state');
  const expectNoResults = async () => {
    assert.equal(await page.locator('table').isVisible(), false);
    assert.equal(await page.locator('.verification-detail').isVisible(), false);
    assert.equal(await page.locator('[data-message]').isVisible(), true);
    assert.equal(await page.locator('svg, [data-vector]').count(), 0);
  };
  const cursor = () => page.getAttribute('.cursor', 'data-cycle');
  const select = page.locator('[data-selected] button');
  const show = (rows: number[][]) => page.evaluate(v => window.verificationPanel.show(v), rows);
  const valid = [[0, 0, 0, 0], [0, 1, 1, 0], [1, 0, 1, 0], [1, 1, 0, 1]];
  assert.equal(await state(), 'empty');
  await expectNoResults();
  await show(valid);
  assert.ok(await page.locator('table').isVisible());
  assert.equal(await page.innerText('[data-summary]'), '4 of 4 passed');
  assert.equal(await state(), 'passed');
  assert.equal(await page.locator('svg [data-sample]').count(), 16);
  assert.equal(await page.locator('[data-mismatch]').count(), 0);
  await page.click('[data-signal=a] [data-sample="1"]');
  assert.equal(await cursor(), '2');
  assert.equal(await select.textContent(), '2');
  await select.press('ArrowDown');
  assert.equal(await cursor(), '3');
  assert.equal(await page.locator('button:focus').textContent(), '3');
  await select.press('Home');
  assert.equal(await cursor(), '1');
  await select.press('End');
  assert.equal(await cursor(), '4');

  // A swapped output fails both bit checks. The waveform must display
  // what was measured, with the failing vector initially selected.
  await show([valid[0], valid[1], [1, 0, 0, 1], valid[3]]);
  assert.equal(await state(), 'failed');
  assert.equal(await page.innerText('[data-summary]'), '3 of 4 passed');
  assert.equal(await cursor(), '3');
  assert.equal(await page.locator('[data-vector="2"] [data-mismatch]').count(), 2);
  assert.equal(await page.locator('svg [data-sample="2"][data-mismatch]').count(), 2);
  assert.match(await page.textContent('svg desc') || '', /sum = 0, carry = 1/);
  assert.match(await page.innerText('[data-expectation]'), /sum = 1, carry = 0/);
  await page.click('[data-vector="0"] td');
  assert.equal(await cursor(), '1');
  assert.equal(await page.locator('svg [data-mismatch]').count(), 2);

  await page.evaluate(() => document.body.classList.remove('theme-shenzhen'));
  await page.setViewportSize({ width: 320, height: 780 });
  await page.waitForFunction(() => document.querySelector('svg')!.viewBox.baseVal.width < 320);
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth &&
    document.querySelector('svg')!.getBoundingClientRect().top > document.querySelector('table')!.getBoundingClientRect().bottom));

  // sum=2 and carry=0 would add to the right number with invalid bits.
  await show([...valid.slice(0, 3), [1, 1, 2, 0]]);
  assert.equal(await state(), 'failed');
  assert.equal(await page.locator('[data-signal=sum] .unknown').count(), 1);
  await show([...valid.slice(0, 3), valid[0]]);
  assert.match(await page.innerText('[data-message]'), /3 of 4 input pairs/);
  assert.notEqual(await state(), 'passed');
  await page.evaluate(() => window.verificationPanel.pending());
  assert.equal(await state(), 'pending');
  await expectNoResults();
  await show([]);
  assert.equal(await state(), 'error');
  await show([[1, 0, 1]]);
  assert.equal(await state(), 'error');
  await page.evaluate(() => window.verificationPanel.fail('Ruby rejected <input>'));
  await expectNoResults();
  assert.equal(await page.getAttribute('[data-message]', 'aria-live'), 'polite');
  assert.equal(await page.innerText('[data-message]'), 'Ruby rejected <input>');
  assert.equal(await page.locator('input').count(), 0);
  await page.evaluate(() => window.verificationPanel.clear());
  assert.equal(await state(), 'empty');
  await expectNoResults();
  assert.deepEqual(errors, []);
});
