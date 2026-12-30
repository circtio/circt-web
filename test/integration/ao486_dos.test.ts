import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import type { Page } from 'playwright';
import { ao486Preset } from '../../app/components/ao486/preset';
import { hasBundledAo486 } from '../../tools/bundled_simulators';
import { webRoot } from '../../tools/paths';
import { firmware, mediaPath } from '../../app/components/ao486/media';
import { startBrowserTest } from './browser_test_harness';

const route = '/?runner=ao486&demo=dos';
const stage = '#dosBoot [aria-current=step]';

async function waitForDosPrompt(page: Page) {
  // Match the native DOS runner's 12M cycle limit. A busy CI worker can take
  // longer to simulate the same cycles, but a stopped clock fails promptly.
  const limit = 12_000_000;
  let cycle = 0;
  while (cycle < limit) {
    const checkpoint = Math.min(cycle + 100_000, limit);
    const result = await page.waitForFunction(({ selector, checkpoint }) => {
      const step = document.querySelector(selector)?.textContent?.trim();
      const cycles = Number(document.querySelector('#cycleCount')?.textContent);
      return step === 'Prompt' || cycles >= checkpoint ? { step, cycles } : false;
    }, { selector: stage, checkpoint }, { timeout: 60_000, polling: 250 });
    const sample = await result.jsonValue();
    await result.dispose();
    assert.ok(sample && Number.isFinite(sample.cycles));
    if (sample.step === 'Prompt' && sample.cycles <= limit) return;
    cycle = sample.cycles;
  }
  assert.fail(`DOS missed its ${limit} cycle budget at cycle ${cycle}. ${await page.innerText('.drive-stats')}`);
}

test('the packaged AO486 requires the verified model and disk', { skip: process.env.RHDL_TEST_DIST_ONLY !== '1' }, t => {
  const source = join(webRoot, 'dist');
  const { simIrPath, simulators: { verilator } } = ao486Preset;
  const dist = mkdtempSync(join(tmpdir(), 'ao486-bundle-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  for (const file of [verilator.path, 'assets/ao486', mediaPath]) {
    mkdirSync(dirname(join(dist, file)), { recursive: true });
    cpSync(join(source, file), join(dist, file), { recursive: true });
  }
  const verify = () => hasBundledAo486(webRoot, dist);
  assert.equal(verify(), true);
  cpSync(join(webRoot, 'tools/ao486'), join(dist, 'tools/ao486'), { recursive: true });
  assert.equal(hasBundledAo486(dist, dist), true);
  for (const path of ['tools/ao486/adapter.cpp', 'tools/ao486/build.rb']) {
    writeFileSync(join(dist, path), 'stale');
    assert.equal(hasBundledAo486(dist, dist), false, path);
    cpSync(join(webRoot, path), join(dist, path));
  }
  for (const path of ['assets/ao486/provenance.json', ao486Preset.explorerIrPath]) {
    writeFileSync(join(dist, path), '{}');
    assert.equal(hasBundledAo486(dist, dist), false, 'a stale ' + path + ' in both copies');
    cpSync(join(source, path), join(dist, path));
    assert.equal(verify(), true);
  }
  const file = join(dist, mediaPath, 'msdos622_boot.img');
  const disk = readFileSync(file);
  disk[1024] ^= 1;
  writeFileSync(file, disk);
  assert.equal(verify(), false, 'a same-size but different disk');
  cpSync(join(source, mediaPath, 'msdos622_boot.img'), file);
  assert.equal(verify(), true);
  writeFileSync(join(dist, simIrPath), '{}');
  assert.equal(verify(), false);
  cpSync(join(webRoot, simIrPath), join(dist, simIrPath));
  writeFileSync(join(dist, verilator.path), 'stale');
  assert.equal(verify(), false);
});

test('the DOS demo loads the shipped floppy and both ROMs without a file chooser', { timeout: 90000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 360, height: 760 } });
  const files: string[] = [];
  const errors: string[] = [];
  page.on('filechooser', () => errors.push('Unexpected file chooser'));
  page.on('pageerror', err => errors.push(err.message));
  page.on('request', req => {
    const url = new URL(req.url());
    if (req.postDataBuffer()) errors.push('Unexpected upload ' + url.pathname);
    if (url.pathname.startsWith('/assets/fixtures/ao486/')) files.push(url.pathname.split('/').pop()!);
  });
  await page.goto(session.baseUrl + route);
  await page.waitForSelector('#ioTab.active[data-runner=ao486] .map-node[data-block=floppy]');
  assert.equal(await page.locator('#dosMedia, dialog[open] input[type=file]').count(), 0);
  await page.waitForFunction(() => document.getElementById('apple2TextScreen')!.textContent!.includes('Starting MS-DOS'),
    null, { timeout: 60000 });
  assert.deepEqual(files.sort(), firmware.map(f => f.name).sort());
  assert.deepEqual(errors, []);
  await page.close();
});

test('a corrupt BIOS is rejected and Load retries the packaged files without prompting', { timeout: 90000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  await page.route('**/fixtures/ao486/boot0.rom', r => r.fulfill({ body: Buffer.alloc(65536) }), { times: 1 });
  await page.goto(session.baseUrl + route);
  await page.locator('#systemMap').filter({ hasText: 'boot0.rom digest mismatch' }).waitFor();
  assert.equal(await page.locator('#dosMedia').count(), 0);
  await page.click('#loadRunnerBtn');
  await page.waitForSelector('#ioTab.active[data-runner=ao486] .map-node[data-block=floppy]');
  assert.doesNotMatch(await page.innerText('#systemMap'), /digest mismatch/);
  await page.close();
});

test('the AO486 boots the workspace floppy and runs VER and ECHO through the VGA console',
  { timeout: 1_320_000, skip: process.env.CIRCT_TEST_DOS_BOOT !== '1' }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1440, height: 952 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', req => { if (req.postDataBuffer()) errors.push('Unexpected upload ' + req.url()); });
    await page.goto(session.baseUrl + route);
    assert.equal(await page.locator('#dosMedia').count(), 0);
    await page.waitForSelector('#ioTab.active[data-runner=ao486] .map-node[data-block=floppy]');
    assert.equal(await page.inputValue('#backendSelect'), 'verilator');
    assert.equal(await page.inputValue('#runSpeed'), 'max');
    const display = page.locator('#apple2HiresCanvas');
    assert.ok(await display.isVisible());
    await page.waitForFunction(() => document.getElementById('apple2TextScreen')!.textContent!.includes('Starting MS-DOS'),
      null, { timeout: 90000 });
    await waitForDosPrompt(page);
    assert.equal(await page.innerText(stage), 'Prompt');
    assert.match((await page.textContent('#apple2TextScreen'))!.trim(), /Booting MS-DOS 6\.22[\s\S]*A:\\>$/);
    assert.match(await page.innerText('.drive-stats'), /^[1-9]\d+ sectors read · Read-only$/);
    await display.click();
    await page.keyboard.type('VER');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /MS-DOS Version 6\.22\s+A:\\>\s*$/.test(
      document.getElementById('apple2TextScreen')!.textContent!), null, { timeout: 90000 });
    await page.fill('#apple2KeyInput', 'ECHO CIRCT');
    await page.click('#apple2SendKeyBtn');
    await page.waitForFunction(() => /\nCIRCT\s+A:\\>\s*$/.test(
      document.getElementById('apple2TextScreen')!.textContent!), null, { timeout: 90000 });
    await page.click('#pauseBtn');
    await page.waitForSelector('#executionState[data-state=Paused]');
    const cycle = Number(await page.textContent('#cycleCount'));
    await page.click('#stepBtn');
    await page.waitForFunction(n => Number(document.getElementById('cycleCount')!.textContent) === n + 1, cycle);
    await page.click('#resetBtn');
    await page.waitForFunction(() => Number(document.getElementById('cycleCount')!.textContent) === 0
      && !document.getElementById('apple2TextScreen')!.textContent!.trim());
    assert.equal(await page.innerText(stage), 'BIOS');
    assert.deepEqual(errors, []);
    await page.close();
  });
