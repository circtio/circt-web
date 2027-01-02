import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Page } from 'playwright';
import { historicIds, type Historical } from '../../app/components/processors/history';
import { startBrowserTest } from './browser_test_harness';

const desktop = { width: 1480, height: 942 };
const clock = async (page: Page, selector = '#cycleCount') =>
  Number((await page.locator(selector).textContent())?.replaceAll(',', ''));
const archived = (page: Page, id: Historical) =>
  page.locator('#archiveDisplay [data-machine=' + id + ']').waitFor({ timeout: 25000 });
const simulator = (page: Page, id: string) =>
  page.locator('#ioTab.active[data-runner="' + id + '"]').waitFor({ timeout: 30000 });

async function enter(page: Page) {
  const button = page.locator('#openHardwareArchiveBtn');
  if (!await button.isVisible()) await page.keyboard.press('Control+k');
  await button.click();
  await page.locator('#hardwareArchive').waitFor();
}

async function stop(page: Page) {
  const toggle = page.locator('#archiveRun');
  await toggle.waitFor();
  await page.waitForFunction(() => !!document.querySelector('#archiveRun:enabled'));
  await toggle.evaluate((node) => {
    if (node.textContent?.trim() === 'Pause') (node as HTMLButtonElement).click();
  });
  await page.waitForFunction(() => /^(Run|Replay)$/.test(document.querySelector('#archiveRun')?.textContent?.trim() ?? ''));
  return clock(page, '#archiveClocks');
}

function record(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.method() !== 'GET') errors.push(request.url()); });
  return errors;
}

test('archive direct link opens the real simulator at exactly the paused clock', { timeout: 60000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: desktop });
  const errors = record(page);
  const workers: string[] = [];
  page.on('worker', w => workers.push(w.url()));
  await page.goto(session.baseUrl + '/#archive/pdp1');
  assert.equal(await page.locator('#hardwareArchive').count(), 1, 'Production shell provides the hardware archive');
  await archived(page, 'pdp1');
  await page.locator('#archiveClocks').filter({ hasText: /[1-9]/ }).waitFor();
  const start = await stop(page);
  assert.ok(start > 0);
  const count = () => workers.filter(w => w.includes('simulation_worker.js')).length;
  assert.equal(count(), 1);
  await page.click('#archiveStep');
  await page.waitForFunction(n => Number(document.getElementById('archiveClocks')?.textContent?.replaceAll(',', '')) === n, start + 1);
  await page.click('#archiveOpen');
  await simulator(page, 'pdp1');
  assert.equal(await clock(page), start + 1);
  assert.equal(count(), 1);
  assert.equal(new URL(page.url()).searchParams.get('runner'), 'pdp1');
  await page.click('#stepBtn');
  await page.waitForFunction(n => Number(document.getElementById('cycleCount')?.textContent) === n, start + 2);
  await page.goBack();
  await archived(page, 'pdp1');
  assert.equal(await stop(page), start + 2);
  await page.goForward();
  await simulator(page, 'pdp1');
  assert.equal(await clock(page), start + 2);
  assert.deepEqual(errors, []);
});

async function choose(page: Page, id: Historical) {
  const picker = page.locator('#archiveSelect');
  if (await picker.isVisible()) await picker.selectOption(id);
  else await page.locator('#archiveSystems a[data-archive-id=' + id + ']').click();
  await archived(page, id);
}

const waitForClocks = (page: Page, expected: number) => page.waitForFunction(n =>
  Number(document.getElementById('archiveClocks')?.textContent?.replaceAll(',', '')) === n, expected);

test('Back keeps a paused project, Open carries preview state into the debugger', { timeout: 65000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: desktop });
  const errors = record(page);
  const workers: string[] = [];
  page.on('worker', w => workers.push(w.url()));
  await page.goto(session.baseUrl + '/?runner=apollo&panels=none');
  await simulator(page, 'apollo');
  await page.click('#stepBtn');
  await page.waitForFunction(() => document.getElementById('cycleCount')?.textContent === '1');
  await page.click('#tab-memoryTab');
  await enter(page);
  await archived(page, 'apollo');
  assert.equal(await stop(page), 1);
  await choose(page, 'pdp1');
  await page.click('#archiveBack');
  await page.locator('#memoryTab.active').waitFor();
  assert.equal(await clock(page), 1);
  assert.equal(new URL(page.url()).hash, '');
  await enter(page);
  await choose(page, 'pdp1');
  await page.click('#archiveMax');
  await page.locator('#archiveClocks').filter({ hasText: /[1-9]/ }).waitFor();
  const paused = await stop(page);
  assert.ok(paused > 0);
  const count = () => workers.filter(w => w.includes('simulation_worker.js')).length;
  assert.equal(count(), 3);
  await page.click('#archiveOpen');
  await simulator(page, 'pdp1');
  assert.equal(await clock(page), paused);
  assert.equal(await page.inputValue('#runSpeed'), 'max');
  assert.equal(new URL(page.url()).searchParams.get('speed'), 'max');
  assert.equal(count(), 3, 'Open must reuse the live PDP-1');
  await page.locator('#processorDisplay [data-machine=pdp1]').waitFor();
  await page.click('#stepBtn');
  await page.waitForFunction(n => Number(document.getElementById('cycleCount')?.textContent) === n, paused + 1);
  await page.click('#tab-componentTab');
  await page.locator('#componentTab.active').waitFor();
  await page.click('#tab-vcdTab');
  await page.locator('#vcdTab.active').waitFor();
  await page.click('#tab-ioTab');
  await page.click('#resetBtn');
  await page.waitForFunction(() => document.getElementById('cycleCount')?.textContent === '0');
  await page.click('#runBtn');
  await page.waitForFunction(() => Number(document.getElementById('cycleCount')?.textContent) > 0);
  assert.deepEqual(errors, []);
});

test('a local cartridge follows its Atari worker across both views and Eject restores the demo',
  { timeout: 55000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: desktop });
    const errors = record(page);
    await page.goto(session.baseUrl + '/?runner=riscv_pipeline');
    await simulator(page, 'riscv_pipeline');
    await enter(page);
    await archived(page, 'atari2600');
    const name = 'private.a26';
    const buffer = readFileSync(new URL('../../assets/processors/atari2600/demo.bin', import.meta.url));
    await page.setInputFiles('#archiveDisplay input[type=file]', { name, buffer, mimeType: 'application/octet-stream' });
    await page.locator('#archiveDisplay .hist-hint').filter({ hasText: name }).waitFor();
    const paused = await stop(page);
    await page.click('#archiveOpen');
    await simulator(page, 'atari2600');
    assert.equal(await clock(page), paused);
    const hint = page.locator('#processorDisplay .hist-hint');
    assert.equal(await hint.textContent(), name);
    await enter(page);
    await archived(page, 'atari2600');
    assert.equal(await page.locator('#archiveDisplay .hist-hint').textContent(), name);
    await page.click('#archiveReset');
    await waitForClocks(page, 0);
    await page.locator('#archiveDisplay').getByRole('button', { name: 'Eject' }).click();
    await page.locator('#archiveDisplay .hist-hint').filter({ hasText: 'Catch the spark' }).waitFor();
    await page.click('#archiveOpen');
    await simulator(page, 'atari2600');
    await hint.filter({ hasText: 'Catch the spark' }).waitFor();
    assert.ok(!page.url().includes(name));
    assert.deepEqual(errors, []);
  });

test('all twelve archive entries boot real panels, pause, reset and single-step on a phone',
  { timeout: 110000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const errors = record(page);
    await page.goto(session.baseUrl + '/?runner=riscv_pipeline');
    await simulator(page, 'riscv_pipeline');
    await enter(page);
    assert.equal(await page.locator('#archiveSelect option').count(), historicIds.length);
    for (const id of historicIds) {
      await choose(page, id);
      await page.locator('#archiveClocks').filter({ hasText: /[1-9]/ }).waitFor();
      assert.equal(new URL(page.url()).hash, '#archive/' + id);
      assert.ok(await stop(page) > 0, id);
      await page.click('#archiveReset');
      await waitForClocks(page, 0);
      await page.click('#archiveStep');
      await waitForClocks(page, 1);
      assert.ok(await page.locator('#archiveInspect [data-archive-signal]').count(), id);
      assert.ok(await page.locator('#hardwareArchive').evaluate(el => el.scrollWidth <= el.clientWidth), id);
      assert.ok(page.workers().filter(worker => worker.url().includes('simulation_worker.js')).length <= 2, id);
    }
    await page.locator('#archiveBack').tap();
    await simulator(page, 'riscv_pipeline');
    assert.deepEqual(errors, []);
  });

test('a failed preview can retry, late loads cannot replace the selection, and Back resumes the original',
  { timeout: 50000 }, async t => {
    let failing = true;
    const session = await startBrowserTest(t, {
      override(path) {
        if (failing && path.endsWith('/apollo/ports.json')) return { status: 503, body: 'Board unavailable' };
      }
    });
    if (!session) return;
    const page = await session.browser.newPage({ viewport: desktop });
    const errors = record(page);
    await page.goto(session.baseUrl + '/?runner=pdp1');
    await simulator(page, 'pdp1');
    await page.click('#runBtn');
    await page.waitForFunction(() => Number(document.getElementById('cycleCount')?.textContent) > 0);
    await enter(page);
    await archived(page, 'pdp1');
    await page.click('#archiveSystems a[data-archive-id=apollo]');
    await page.getByRole('alert').filter({ hasText: /503|unavailable|failed|fetch/i }).waitFor();
    assert.ok(await page.isDisabled('#archiveOpen'));
    failing = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await archived(page, 'apollo');
    const held = await clock(page);
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/i4004/ports.json', async route => {
      await blocked;
      await route.continue();
    });
    const request = page.waitForRequest('**/i4004/ports.json');
    await page.click('#archiveSystems a[data-archive-id=i4004]');
    await request;
    await choose(page, 'hp35');
    const response = page.waitForResponse('**/i4004/ports.json');
    release();
    await response;
    await stop(page);
    assert.equal(await clock(page), held);
    assert.equal(await page.locator('#archiveDisplay [data-machine]').getAttribute('data-machine'), 'hp35');
    await page.keyboard.press('Escape');
    await simulator(page, 'pdp1');
    await page.waitForFunction(n => Number(document.getElementById('cycleCount')?.textContent) > n, held);
    assert.deepEqual(errors, []);
  });

test('Altair switch state follows the board and clears on a real reset', { timeout: 35000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: desktop });
  const errors = record(page);
  await page.goto(session.baseUrl + '/#archive/altair8800');
  await archived(page, 'altair8800');
  const sense = '[aria-label="A15"]';
  await page.locator('#archiveDisplay ' + sense).click();
  assert.equal(await page.locator('#archiveDisplay ' + sense).getAttribute('aria-pressed'), 'true');
  await page.click('#archiveOpen');
  await simulator(page, 'altair8800');
  const input = page.locator('#processorDisplay ' + sense);
  await input.waitFor();
  assert.equal(await input.getAttribute('aria-pressed'), 'true');
  await page.click('#resetBtn');
  await page.locator('#processorDisplay ' + sense + '[aria-pressed=false]').waitFor();
  await enter(page);
  await archived(page, 'altair8800');
  assert.equal(await page.locator('#archiveDisplay ' + sense).getAttribute('aria-pressed'), 'false');
  assert.deepEqual(errors, []);
});

test('a running board can replace a custom project without losing its editable draft', { timeout: 55000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: desktop });
  const errors = record(page);
  await page.goto(session.baseUrl + '/?runner=riscv_pipeline');
  await simulator(page, 'riscv_pipeline');
  await page.fill('#projectSearch', 'custom');
  await page.press('#projectSearch', 'Enter');
  const editor = page.locator('#controlsPanel #irJson');
  await editor.waitFor();
  const draft = (await editor.inputValue()).replace('{', '{\n     \n');
  await editor.fill(draft);
  await page.click('#backToProjectsBtn');
  await enter(page);
  await archived(page, 'atari2600');
  assert.equal(await editor.inputValue(), draft);
  await page.click('#archiveBack');
  await page.locator('#appShell:not([inert])').waitFor();
  assert.equal(await editor.inputValue(), draft);
  await enter(page);
  await choose(page, 'pdp1');
  await page.locator('#archiveClocks').filter({ hasText: /[1-9]/ }).waitFor();
  const current = await clock(page, '#archiveClocks');
  await page.click('#archiveOpen');
  await simulator(page, 'pdp1');
  await page.waitForFunction(n => Number(document.getElementById('cycleCount')?.textContent) > n, current);
  assert.equal(await page.getAttribute('#currentProjectName', 'data-runner'), 'pdp1');
  await page.fill('#projectSearch', 'custom');
  await page.press('#projectSearch', 'Enter');
  await editor.waitFor();
  assert.equal(await editor.inputValue(), draft);
  assert.deepEqual(errors, []);
});

test('history restores the live board after Open and keyboard controls retain focus', { timeout: 50000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: desktop });
  const errors = record(page);
  await page.goto(session.baseUrl + '/?runner=riscv_pipeline#archive/pdp1');
  await archived(page, 'pdp1');
  const toggle = page.locator('#archiveRun');
  await toggle.focus();
  await toggle.evaluate(button => button.addEventListener('blur', () => button.dataset.blurred = 'true', { once: true }));
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.querySelector('#archiveRun:enabled')?.textContent?.trim() === 'Run');
  assert.equal(await toggle.getAttribute('data-blurred'), null, 'Pausing must keep keyboard focus throughout');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'archiveRun');
  const paused = await clock(page, '#archiveClocks');
  await page.click('#archiveOpen');
  await simulator(page, 'pdp1');
  const url = page.url();
  await page.goBack();
  await archived(page, 'pdp1');
  assert.equal(await clock(page, '#archiveClocks'), paused);
  await choose(page, 'apollo');
  await page.click('#archiveBack');
  await simulator(page, 'pdp1');
  assert.equal(await clock(page), paused);
  assert.equal(page.url(), url);
  assert.deepEqual(errors, []);
});
