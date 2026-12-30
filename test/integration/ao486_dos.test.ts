import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { ao486Preset } from '../../app/components/ao486/preset';
import { hasBundledAo486 } from '../../tools/bundled_simulators';
import { webRoot } from '../../tools/paths';
import { firmware, mediaPath } from '../../app/components/ao486/media';
import { startBrowserTest } from './browser_test_harness';

const route = '/?runner=ao486&demo=dos';
const stage = '#dosBoot [aria-current=step]';

test('the packaged AO486 requires the verified model and disk', { skip: process.env.RHDL_TEST_DIST_ONLY !== '1' }, t => {
  const source = join(webRoot, 'dist');
  const { simIrPath, simulators: { verilator } } = ao486Preset;
  const dist = mkdtempSync(join(tmpdir(), 'ao486-bundle-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  for (const file of [verilator.path, simIrPath, ao486Preset.explorerIrPath, 'assets/ao486/LICENSE', mediaPath]) {
    mkdirSync(dirname(join(dist, file)), { recursive: true });
    cpSync(join(source, file), join(dist, file), { recursive: true });
  }
  const verify = () => hasBundledAo486(webRoot, dist);
  assert.equal(verify(), true);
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
  { timeout: 900000, skip: process.env.CIRCT_TEST_DOS_BOOT !== '1' }, async t => {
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
    await page.locator(stage).filter({ hasText: 'Prompt' }).waitFor({ timeout: 540000 });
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
