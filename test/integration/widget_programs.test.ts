import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowserTest } from './browser_test_harness';
import { books } from '../../widgets/books/catalog';
import { embedCode } from '../../widgets/options';
import type { Sample } from '../../widgets/protocol';

const options = { skip: process.env.RHDL_TEST_WIDGETS !== '1' && process.env.RHDL_TEST_WIDGETS_STANDALONE !== '1',
  timeout: 120_000 };

test('chapter checkpoints restore user controls, trace and probes through an iframe', options, async t => {
  const env = await startBrowserTest(t);
  assert.ok(env);
  const page = await env.browser.newPage({ viewport: { width: 1070, height: 960 } });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(12000);
  for (const book of books) {
    const base = env.baseUrl + '/embed/v1/';
    const point = book.checkpoints.at(-1)!;
    const markup = embedCode(base, book.demo, { preset: book.preset, checkpoint: point.id, view: 'inspect' }, 'iframe');
    await page.setContent('<!doctype html><body style="margin:0">' + markup);
    const ui = page.frameLocator('iframe');
    const at = (tick: number) => ui.locator('.program[data-ticks="' + tick + '"]').waitFor();
    const action = (name: string) => ui.locator('[data-action=' + name + ']').click();
    await at(point.tick);
    const signal = ui.getByLabel('Probe signal');
    assert.equal(await signal.inputValue(), point.probes[0]);
    await action('back');
    await at(point.tick - 1);
    await action('step');
    await at(point.tick);
    await ui.getByLabel('Jump to checkpoint').selectOption(book.checkpoints[0].id);
    await at(book.checkpoints[0].tick);
    assert.equal(await signal.inputValue(), book.checkpoints[0].probes[0]);
    await ui.getByRole('button', { name: 'Tests', exact: true }).click();
    await ui.locator('[data-suite="passed"]').waitFor();
    assert.ok((await ui.locator('tr[data-case]').allTextContents()).some(text => text.includes(book.checkpoints[0].label)));
    await ui.getByRole('button', { name: 'Waveforms', exact: true }).click();
    await signal.selectOption(book.checkpoints[0].probes[2]);
    await action('restore');
    await at(point.tick);
    assert.equal(await signal.inputValue(), point.probes[0]);
    await ui.getByRole('button', { name: 'Tests', exact: true }).click();
    await ui.locator('[data-suite="passed"]').waitFor();
    assert.ok((await ui.locator('tr[data-case]').allTextContents()).some(text => text.includes(point.label)));
    await at(point.tick);
    assert.equal(await ui.getByRole('alert').count(), 0);
  }
  assert.deepEqual(errors, []);
});

test('embeds accept early commands and share a replayable program, stimulus, clock and signal list', options, async t => {
  const env = await startBrowserTest(t);
  assert.ok(env);
  const page = await env.browser.newPage({ viewport: { width: 790, height: 960 } });
  page.setDefaultTimeout(10000);
  await page.route(env.baseUrl + '/chapter', route => route.fulfill({ contentType: 'text/html',
    body: `<!doctype html><script type=module src="/embed/v1/embed.js"></script>
      <circt-widget demo="cpu" preset="wrap" view="inspect" checkpoint="write"></circt-widget>
      <script>
        const unit = document.querySelector('circt-widget');
        unit.addEventListener('trace', e => { unit.rows = e.detail.rows });
        customElements.whenDefined('circt-widget').then(() => { unit.requestTrace(); unit.action('step') });
      </script>` }));
  await page.goto(env.baseUrl + '/chapter');
  const ui = page.frameLocator('iframe');
  const wait = (ticks: number, value: number) => page.waitForFunction(([tick, n]) => {
    const sample = document.querySelector<HTMLElement & {rows?: Sample[]}>('circt-widget')?.rows?.at(-1);
    return sample?.ticks === tick && sample.pins.ram14 === n;
  }, [ticks, value]);
  await wait(8, 42);
  const field = ui.getByLabel('Immediate', { exact: true });
  await field.fill('0xFF');
  await field.press('Enter');
  await wait(8, 255);
  const probe = ui.getByLabel('Probe signal');
  await probe.selectOption('mem_write_en');
  await ui.getByLabel('Expected value').fill('1');
  await ui.getByRole('button', { name: 'Check', exact: true }).click();
  assert.match(await ui.locator('.assert-result').innerText(), /^FAIL/);
  await ui.getByLabel('Expected value').fill('0');
  await ui.getByRole('button', { name: 'Check', exact: true }).click();
  assert.match(await ui.locator('.assert-result').innerText(), /^PASS/);
  await ui.locator('[data-action=embed]').click();
  const code = await ui.locator('dialog textarea').inputValue();
  assert.match(code, /checkpoint="write" tick="8" inputs="immediate=255"/);
  assert.match(code, /probe="mem_write_en"/);
  await ui.getByRole('button', { name: 'Close', exact: true }).click();
  await ui.locator('[data-action=restore]').click();
  await wait(7, 0);
  assert.equal(await field.inputValue(), '0x2A');
  await ui.getByLabel('Jump to checkpoint').selectOption('fetch');
  await wait(1, 0);
  await probe.selectOption('mem_write_en');
  await ui.getByLabel('Expected value').fill('1');
  await ui.getByRole('button', { name: 'Run until', exact: true }).click();
  await wait(7, 0);
  assert.match(await ui.locator('.assert-result').innerText(), /^Matched/);
});
