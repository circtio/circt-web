import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, embedCode, frameHeight } from '../../widgets/options';
import { isView } from '../../widgets/protocol';
import { startBrowserTest } from './browser_test_harness';

test('standalone iframe snippets fit every catalog preset without the auto-resizing element',
  { skip: process.env.RHDL_TEST_WIDGETS !== '1', timeout: 180_000 }, async t => {
    const env = await startBrowserTest(t);
    assert.ok(env, 'The widget suite requires Playwright and Chromium');
    const base = process.env.RHDL_TEST_WIDGET_URL || env.baseUrl + '/embed/v1/';
    const page = await env.browser.newPage({ hasTouch: true, reducedMotion: 'reduce' });
    const failures: string[] = [];
    for (const { demo, presets, height } of catalog) {
      assert.equal(height, frameHeight(demo), demo + ' catalog default');
      for (const preset of ['', ...Object.keys(presets)]) {
        for (const view of ['compact', 'inspect', 'cutaway'] as const) {
          if (!isView(demo, view) || (view === 'cutaway' && preset)) continue;
          const code = embedCode(base, demo, { view, preset }, 'iframe');
          await page.setContent('<!doctype html><body style="margin:0">' + code);
          const frame = page.frameLocator('iframe');
          const root = frame.locator('#widget[aria-busy=false]');
          await root.waitFor();
          assert.equal(await frame.getByRole('alert').count(), 0, demo);
          if (preset === 'store') {
            // Enabling Sv32 adds both page-table entries to the readout.
            await frame.getByRole('button', { name: 'Read only', exact: true }).click();
            await frame.locator('[data-rv=pte0]').waitFor();
          }
          for (const width of [300, 375, 470, 720, 950]) {
            await page.setViewportSize({ width, height: 960 });
            const { overX, overY } = await root.evaluate(async widget => {
              await document.fonts.ready;
              await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
              let overX = 0, overY = 0;
              const measure = () => {
                overX = Math.max(overX, document.documentElement.scrollWidth - innerWidth);
                overY = Math.max(overY, Math.ceil(widget.getBoundingClientRect().height) - innerHeight);
              };
              measure();
              for (const mode of widget.querySelectorAll<HTMLButtonElement>('.inspect-mode button')) {
                mode.click();
                measure();
              }
              return { overX, overY };
            });
            if (overX > 1 || overY > 1) {
              failures.push([demo, preset, view].filter(Boolean).join('/') + ' at ' + width +
                'px overflows by ' + overX + 'px horizontally and ' + overY + 'px vertically');
            }
          }
        }
      }
    }
    assert.deepEqual(failures, []);
  });
