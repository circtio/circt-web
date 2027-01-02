import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Page } from 'playwright';
import { historicIds, type Historical } from '../../app/components/processors/history';
import { historicalExperiments } from '../../app/components/processors/historical_models';
import { startBrowserTest } from './browser_test_harness';

const desktop = { width: 1420, height: 940 };

function failures(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(response.url()); });
  page.on('request', request => {
    if (request.method() !== 'GET') errors.push(request.method() + ' ' + request.url());
  });
  return errors;
}

async function open(page: Page, url: string, id: Historical, run = true) {
  const query = run ? '&demo=' + historicalExperiments[id].demo + '&speed=max' : '';
  await page.goto(url + '/?runner=' + id + query);
  const panel = page.locator('#processorDisplay');
  await panel.locator('[data-machine="' + id + '"]').waitFor();
  return panel;
}

async function metric(page: Page, signal: string, min: number) {
  await page.waitForFunction(({ signal, min }) => {
    const node = document.querySelector('[data-metric="' + signal + '"] strong');
    return node && Number(node.textContent?.replaceAll(',', '')) >= min;
  }, { signal, min }, { timeout: 90000 });
}

test('the gallery separates open gaming images and links to the matching hardware', { timeout: 60000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 375, height: 820 } });
  const errors = failures(page);
  await open(page, session.baseUrl, 'atari2600', false);
  await page.click('#showDemos');
  const gallery = page.locator('#demoGallery');
  const cards = gallery.locator('a[data-demo]');
  await gallery.getByRole('button', { name: /Historic/ }).click();
  assert.equal(await cards.count(), 12);
  await gallery.getByRole('button', { name: /Game ROMs/ }).click();
  assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(n => n.getAttribute('data-demo')).sort()),
    ['cove', 'grove', 'harvest', 'prism']);
  assert.equal(await gallery.evaluate(el => el.scrollWidth - el.clientWidth), 0);
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded();
    const width = await card.locator('img').evaluate(async image => {
      const node = image as HTMLImageElement;
      await node.decode();
      return node.naturalWidth;
    });
    assert.ok(width >= 160);
  }
  await gallery.locator('[data-demo=cove]').click();
  await page.waitForSelector('[data-machine=amiga]');
  await page.click('#showDemos');
  assert.ok((await cards.count()) > 12);
  assert.deepEqual(errors, []);
});

test('historical machines render real output and fit desktop and phone displays', { timeout: 300000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: desktop });
  const errors = failures(page);
  for (const id of historicIds) {
    await page.setViewportSize(desktop);
    const panel = await open(page, session.baseUrl, id);
    switch (id) {
      case 'hp35': await panel.locator('output').filter({ hasText: /^5\.$/ }).waitFor(); break;
      case 'apollo': await metric(page, 'rope_reads', 30); break;
      case 'pdp1': await metric(page, 'dots', 500); break;
      case 'altair8800': await metric(page, 'chars', 400); break;
      case 'atari2600':
      case 'amiga':
      case 'snes': await metric(page, 'frames', 3); break;
      case 'psx': await metric(page, 'frames', 2); break;
      default: await panel.locator('[data-status=passed]').waitFor();
    }
    const toggle = panel.locator('[data-toggle]');
    if (await toggle.innerText() === 'Pause') await toggle.click();
    await panel.locator('.hist-boot').waitFor({ state: 'hidden' });
    if (await panel.locator('canvas').count()) {
      const colors = await panel.locator('canvas').evaluate((node: HTMLCanvasElement) => {
        const data = node.getContext('2d')!.getImageData(0, 0, node.width, node.height).data;
        return new Set(new Uint32Array(data.buffer)).size;
      });
      assert.ok(colors >= 3, id + ' empty framebuffer');
    }
    if (id === 'cray1') {
      const values = panel.getByRole('listitem');
      assert.equal(await values.count(), 64);
      assert.match(await values.last().getAttribute('aria-label') ?? '', /^63 · \d+ → \d+$/);
    }
    if (id === 'pdp11') assert.equal((await panel.locator('pre').innerText()).trim().split('\n').length, 16);
    if (id === 'ym2151') await panel.getByRole('button', { name: /Play tone/ }).click();
    for (const viewport of [desktop, { width: 320, height: 710 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await toggle.scrollIntoViewIfNeeded();
      const overflow = await panel.evaluate(node =>
        [node.scrollWidth - node.clientWidth, node.scrollHeight - node.clientHeight,
          document.body.scrollWidth - window.innerWidth]);
      if (overflow.some(size => size > 1)) errors.push(id + ' ' + viewport.width + ' overflow ' + overflow.join('/'));
    }
    assert.equal(await panel.locator('[role=alert]').count(), 0, id);
  }
  assert.deepEqual(errors, []);
});

test('the 4004 can replay, stop on a superseding Reset, and step from zero', { timeout: 60000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: desktop });
  const errors = failures(page);
  const panel = await open(page, session.baseUrl, 'i4004');
  const done = panel.locator('[data-status=passed]');
  await done.waitFor();
  const terms = panel.locator('.nibbles .written');
  assert.equal(await terms.count(), 16);

  // Replay may finish between two browser paints. Wait on the actual
  // execution transitions so the previous result cannot satisfy this check.
  const states = await page.evaluate(() => new Promise<string[]>(resolve => {
    const el = document.getElementById('executionState')!;
    const seen: string[] = [];
    const observer = new MutationObserver(() => {
      const state = el.dataset.state!;
      seen.push(state);
      if (state === 'Complete') {
        observer.disconnect();
        resolve(seen);
      }
    });
    observer.observe(el, { attributes: true, attributeFilter: ['data-state'] });
    document.querySelector<HTMLButtonElement>('[data-machine] [data-toggle]')!.click();
  }));
  assert.deepEqual(states, ['Running', 'Complete']);
  assert.equal(await terms.count(), 16);
  const locked = await page.evaluate(() => {
    const board = document.querySelector<HTMLElement>('[data-machine]')!;
    const button = board.querySelector<HTMLButtonElement>('[data-toggle]')!;
    button.click();
    document.getElementById('resetBtn')!.click();
    return { board: board.inert, button: button.inert };
  });
  assert.deepEqual(locked, { board: false, button: true });
  const clock = page.locator('#cycleCount');
  await clock.filter({ hasText: /^0$/ }).waitFor();
  await page.locator('#executionState[data-state=Paused]').waitFor();
  await panel.locator('[data-machine]:not([inert])[data-status=ready] [data-toggle]:not([inert])').waitFor();
  assert.equal(await terms.count(), 0);
  await page.click('#stepBtn');
  await clock.filter({ hasText: /^1$/ }).waitFor();
  assert.equal(await terms.count(), 0);
  assert.deepEqual(errors, []);
});

test('the Atari schematic inset follows live frames, Pause and Reset', { timeout: 45000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: desktop });
  const errors = failures(page);
  await page.goto(session.baseUrl + '/?runner=atari2600&demo=harvest&speed=normal&view=schematic&inset=1');
  const frame = page.locator('#ioTab.is-inset [data-metric=frames] strong');
  await frame.waitFor({ timeout: 15000 });
  const read = async () => Number((await frame.innerText()).replaceAll(',', ''));
  const before = await read();
  await page.waitForFunction(n => {
    const value = document.querySelector('#ioTab.is-inset [data-metric=frames] strong')?.textContent;
    return Number(value?.replaceAll(',', '')) > n + 3;
  }, before, { timeout: 8000 });
  await page.click('#pauseBtn');
  await page.locator('#ioTab.is-inset .hist-heading strong').filter({ hasText: 'Paused' }).waitFor({ timeout: 5000 });
  assert.ok(await read() > before);
  // Hold a press out of the worker queue until the replacement snapshot
  // is visible. Otherwise its keyup can be lost when old control state clears.
  const blocked = await page.evaluate(() => {
    document.getElementById('resetBtn')!.click();
    const canvas = document.querySelector<HTMLElement>('#ioTab.is-inset #processorDisplay canvas')!;
    canvas.focus();
    return document.activeElement !== canvas;
  });
  assert.equal(blocked, true);
  await page.locator('#ioTab.is-inset .hist-boot').waitFor({ timeout: 5000 });
  const canvas = page.locator('#ioTab.is-inset #processorDisplay canvas');
  await canvas.focus();
  assert.equal(await canvas.evaluate(node => node === document.activeElement), true);
  assert.equal(await read(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('Atari stops on VSYNC, steps one clock and exposes the cartridge and HDL', { timeout: 60000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: desktop });
  const errors = failures(page);
  const panel = await open(page, session.baseUrl, 'atari2600', false);
  await page.click('#tab-vcdTab');
  await page.click('#traceSettingsBtn');
  await page.click('#traceStartBtn');
  await page.locator('#traceStatus').filter({ hasText: 'Trace enabled' }).waitFor();
  await page.keyboard.press('Escape');
  await page.fill('#bpSignal', 'frames');
  await page.fill('#bpValue', '1');
  await page.click('#addBpBtn');
  await page.click('#tab-ioTab');
  await page.click('#runBtn');
  await metric(page, 'frames', 1);
  await page.locator('#executionState[data-state=Paused]').waitFor();
  const clock = page.locator('#cycleCount');
  assert.equal((await clock.innerText()).replaceAll(',', ''), '9890');
  assert.equal(await panel.locator('[data-metric=frames] strong').innerText(), '1');
  await page.click('#stepBtn');
  await clock.filter({ hasText: /^9,?891$/ }).waitFor();

  await page.click('#tab-vcdTab');
  if (!await page.isVisible('#traceStopBtn')) await page.click('#traceSettingsBtn');
  await page.click('#traceStopBtn');
  const pending = page.waitForEvent('download');
  await page.click('#downloadVcdBtn');
  const vcd = readFileSync(await (await pending).path(), 'utf8');
  const pin = vcd.match(/\$var wire 32 (\S+) frames \$end/)?.[1];
  assert.ok(pin);
  assert.ok(vcd.includes('b' + '1'.padStart(32, '0') + ' ' + pin + '\n'));
  await page.keyboard.press('Escape');

  await page.click('#tab-memoryTab');
  await page.locator('#memoryDumpPre').filter({ hasText: /0000: 78 D8 A2 FF 9A A9 00 95/ }).waitFor();
  assert.equal(await page.isDisabled('#memoryWriteBtn'), true);
  await page.click('#tab-componentTab');
  const tree = page.locator('#componentTree');
  for (const name of ['CPU', 'Pia', 'Tia']) await tree.getByText(name, { exact: true }).first().waitFor();
  await page.click('#tab-componentGraphTab');
  await page.locator('#componentGraphTab.active #componentVisual canvas').first().waitFor();
  assert.deepEqual(errors, []);
});

test('cartridge input stays on the machine through reset and eject restores the open demo', { timeout: 60000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: desktop });
  const errors = failures(page);
  const panel = await open(page, session.baseUrl, 'atari2600');
  await metric(page, 'frames', 3);
  await panel.locator('[data-toggle]').click();
  // Pause can finish one in-flight video frame. Compare the cartridge
  // rejection with the committed clock, never a pending worker batch.
  await page.locator('#executionState[data-state=Paused]').waitFor();
  const upload = panel.locator('input[type=file]');
  const file = { name: 'loop.a26', mimeType: 'application/octet-stream', buffer: Buffer.alloc(4096, 0xea) };
  const before = await page.innerText('#cycleCount');
  await upload.setInputFiles({ ...file, buffer: Buffer.from([0]) });
  await panel.locator('[role=alert]').filter({ hasText: /cartridge/ }).waitFor();
  assert.equal(await page.innerText('#cycleCount'), before);
  file.buffer.set([0x4c, 0, 0xf0]);
  file.buffer.set([0, 0xf0], 4092);
  await upload.setInputFiles(file);
  await panel.getByText('loop.a26').waitFor();
  assert.equal(await panel.locator('[data-control]').count(), 7);
  assert.equal(await panel.locator('[data-metric=score]').count(), 0);
  assert.equal(await panel.locator('[data-metric=bank] strong').innerText(), '0');
  await page.setViewportSize({ width: 320, height: 710 });
  assert.equal(await panel.evaluate(el => el.scrollWidth - el.clientWidth), 0);
  await panel.locator('canvas').focus();
  await page.keyboard.down('s');
  assert.equal(await panel.locator('[data-control=Select]').getAttribute('aria-pressed'), 'true');
  await page.keyboard.up('s');
  await page.setViewportSize(desktop);
  await page.click('#resetBtn');
  await panel.getByText('loop.a26').waitFor();
  assert.equal(await panel.locator('[data-metric=frames] strong').innerText(), '0');
  assert.equal(page.url().includes('loop'), false);
  await panel.getByRole('button', { name: 'Eject' }).click();
  await metric(page, 'frames', 3);
  await panel.locator('canvas').focus();
  await page.keyboard.down('ArrowRight');
  await metric(page, 'skimmer', 80);
  await page.keyboard.down('Control');
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('Control');
  await page.keyboard.down('Z');
  assert.equal(await panel.locator('[data-control=Fire]').getAttribute('aria-pressed'), 'true');
  await page.keyboard.up('Z');
  assert.equal(await panel.locator('[aria-pressed=true]').count(), 0);
  assert.deepEqual(errors, []);
});

test('a manual calculation and a front panel memory edit pass through the worker', { timeout: 90000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: desktop });
  const errors = failures(page);
  const panel = await open(page, session.baseUrl, 'hp35', false);
  await panel.locator('.calc-body').focus();
  for (const key of ['7', 'Enter', '2', '+']) await page.keyboard.press(key);
  await panel.locator('output').filter({ hasText: /^9\.$/ }).waitFor();
  await panel.getByRole('button', { name: '√x' }).click();
  await panel.locator('output').filter({ hasText: /^3\.$/ }).waitFor();

  await open(page, session.baseUrl, 'altair8800');
  await metric(page, 'chars', 100);
  const box = panel.locator('.altair');
  const press = (name: string) => box.getByRole('button', { name, exact: true }).click();
  await press('Stop');
  await panel.locator('[data-stopped="1"]').waitFor();
  await press('A15');
  await press('Examine');
  await box.getByText('Address 8000').waitFor();
  await press('A5');
  await press('A0');
  await press('Deposit');
  await box.getByText(/Data 21/).waitFor();
  await press('Next');
  await box.getByText('Address 8001').waitFor();
  await press('Run');
  await panel.locator('[data-stopped="0"]').waitFor();
  assert.deepEqual(errors, []);
});
