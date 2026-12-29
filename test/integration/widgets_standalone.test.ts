import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { catalog } from '../../widgets/options';
import { startBrowserTest } from './browser_test_harness';

// The independent build has no link to the board example repositories.
test('standalone distribution runs the teaching programs without a cartridge', {
  skip: process.env.RHDL_TEST_WIDGETS_STANDALONE !== '1', timeout: 90_000
}, async t => {
  const env = await startBrowserTest(t);
  assert.ok(env, 'The widget suite requires Playwright and Chromium');
  const assets = await readdir(join(env.webRoot, 'dist/embed/v1/data'));
  assert.deepEqual(assets.filter(name => /(?:\.gb|dmg_boot\.bin|\.checkpoints)$/.test(name)), []);
  const page = await env.browser.newPage({ viewport: { width: 375, height: 880 } });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const base = env.baseUrl + '/embed/v1/index.html?demo=';
  for (const { demo, presets } of catalog) {
    for (const preset of ['', ...Object.keys(presets)]) {
      await page.goto(base + demo + '&view=inspect&preset=' + preset);
      await page.locator('#widget[aria-busy=false]').waitFor();
      if (demo === 'gameboy' && !preset) {
        assert.match(await page.getByRole('alert').innerText(), /does not include Game Boy media/);
        assert.equal(page.workers().length, 0);
      } else {
        assert.equal(await page.getByRole('alert').count(), 0, demo + '/' + preset);
        await page.locator('.inspect-code').waitFor();
        assert.equal(page.workers().length, 1);
      }
    }
  }
  assert.deepEqual(errors, []);
});
