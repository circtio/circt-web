import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { ao486CpuPreset, ao486Preset } from '../../app/components/ao486/preset';
import { systemComponents } from '../../app/components/ao486/system_activity';
import { hasBundledAo486 } from '../../tools/bundled_simulators';
import { webRoot } from '../../tools/paths';
import { firmware, mediaPath } from '../../app/components/ao486/media';
import { startBrowserTest } from './browser_test_harness';

const route = '/?runner=ao486&demo=dos';
const stage = '#dosBoot [aria-current=step]';
const devices = '#systemMap .device';

test('the packaged AO486 requires the verified model and disk', { skip: process.env.RHDL_TEST_DIST_ONLY !== '1' }, t => {
  const source = join(webRoot, 'dist');
  const { simIrPath, simulators: { verilator } } = ao486Preset;
  const dist = mkdtempSync(join(tmpdir(), 'ao486-bundle-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  for (const file of [verilator.path, ao486CpuPreset.simulators.verilator.path, 'assets/ao486', mediaPath]) {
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
  for (const path of [ao486CpuPreset.simulators.verilator.path, 'assets/ao486/system_source.tar.gz', 'assets/ao486/system_licenses/NOTICE.txt']) {
    writeFileSync(join(dist, path), 'stale');
    assert.equal(verify(), false);
    cpSync(join(source, path), join(dist, path));
  }
  assert.equal(verify(), true);
  writeFileSync(join(dist, simIrPath), '{}');
  assert.equal(verify(), false);
  cpSync(join(webRoot, simIrPath), join(dist, simIrPath));
  writeFileSync(join(dist, verilator.path), 'stale');
  assert.equal(verify(), false);
});

test('the DOS demo auto-mounts both ROMs and floppy and shows live hardware before the first VGA text', { timeout: 90000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage({ viewport: { width: 360, height: 760 } });
  const files: string[] = [];
  const models: string[] = [];
  const errors: string[] = [];
  page.on('filechooser', () => errors.push('Unexpected file chooser'));
  page.on('pageerror', err => errors.push(err.message));
  page.on('request', req => {
    const url = new URL(req.url());
    if (req.postDataBuffer()) errors.push('Unexpected upload ' + url.pathname);
    if (url.pathname.startsWith('/assets/fixtures/ao486/')) files.push(url.pathname.split('/').pop()!);
    if (url.pathname.includes('/assets/pkg/ao486')) models.push(url.pathname);
  });
  await page.goto(session.baseUrl + route);
  await page.waitForSelector('#ioTab.active[data-runner=ao486] .map-node[data-block=floppy]');
  assert.equal(await page.locator('#dosMedia, dialog[open] input[type=file]').count(), 0);
  await page.waitForFunction(() => Number(document.getElementById('ddrTransfers')?.textContent) > 0);
  assert.ok(await page.locator('#dosStartup').isVisible());
  const map = page.locator(devices);
  assert.deepEqual(await map.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-block'))),
    systemComponents.map(c => c.id));
  await page.waitForFunction(() => ['ao486', 'cache', 'ddr'].every(id => {
    const node = document.querySelector(`#systemMap button[data-block="${id}"]`);
    return Number(node?.getAttribute('data-count')) > 0 && !!node?.querySelector('path')?.getAttribute('d');
  }));
  assert.equal(await page.innerText(stage), 'BIOS');
  assert.match(await page.innerText('.map-info'), /Floppy controller port accesses/);
  assert.match(await page.innerText('#dosHardware'), /VGA frames/);
  assert.equal(await page.getAttribute('#dosHardware [data-keyboard]', 'data-startup-key'), '0');
  assert.equal(await page.getAttribute('#dosHardware a[download]', 'href'), './assets/ao486/system_source.tar.gz');
  assert.deepEqual(models, ['/assets/pkg/ao486_system.wasm']);
  assert.equal(await page.locator('#memoryWriteBtn').isDisabled(), true);
  await page.click('#pauseBtn');
  await page.waitForSelector('#executionState[data-state=Paused]');
  const counts = () => map.evaluateAll(nodes => nodes.map(el => el.getAttribute('data-count')));
  const paused = await counts();
  assert.ok(paused.every(n => n != null));
  assert.equal(paused[2], await page.textContent('#ddrTransfers'));
  assert.ok(await map.evaluateAll(nodes => nodes.every(node => {
    const { width, height, left, right } = node.getBoundingClientRect();
    return width >= 44 && height >= 44 && left >= 0 && right <= innerWidth && node.scrollWidth <= node.clientWidth + 1;
  })));
  await page.uncheck('#sampleActivity');
  assert.equal(await page.locator(devices + '[data-count]').count(), 0);
  await page.check('#sampleActivity');
  assert.deepEqual(await counts(), paused);
  await page.click('#resetBtn');
  await page.waitForFunction(() => document.getElementById('ddrTransfers')?.textContent === '0');
  assert.ok((await counts()).every(n => n === '0'));
  assert.equal(await page.locator('.device-history path:not([d=""])').count(), 0);
  assert.equal(await page.textContent('#cycleCount'), '0');
  assert.deepEqual(files.sort(), firmware.map(f => f.name).sort());
  assert.deepEqual(errors, []);
  await page.close();
});

test('System selects both AO486 machines and follows a live controller into the schematic', { timeout: 90000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.goto(session.baseUrl + '/?runner=ao486_system&view=system&focus=dma');
  await page.waitForSelector('.device[data-block=dma][aria-pressed=true]');
  assert.equal(await page.inputValue('#runnerSelect'), 'ao486');
  assert.match(await page.innerText('.map-info'), /DMA controller/);
  await page.click('.device[data-block=pit]');
  await page.click('#exploreBlock');
  await page.waitForSelector('#componentGraphTab.active #componentVisual canvas');
  await page.waitForFunction(() => /pit/i.test(document.getElementById('componentGraphTitle')!.textContent!));
  await page.click('#returnToSystem');
  await page.waitForSelector('.device[data-block=pit][aria-pressed=true]');
  await page.click('.device[data-block=ps2]');
  assert.match(await page.innerText('.map-info'), /keyboard interrupts/);
  await page.selectOption('#runnerSelect', 'ao486_cpu');
  await page.click('#loadRunnerBtn');
  await page.waitForSelector('#ioTab[data-runner=ao486_cpu] .map-node[data-block=input]');
  assert.equal(await page.locator(devices).count(), 0);
  assert.equal(await page.locator('#systemMap .map-node').count(), 5);
  assert.equal(await page.locator('#dosHardware').isVisible(), false);
  await page.selectOption('#runnerSelect', 'ao486');
  await page.click('#loadRunnerBtn');
  await page.waitForSelector('#ioTab[data-runner=ao486] .device[data-block=ddr]');
  assert.equal(await page.locator(devices).count(), 18);
  assert.equal(await page.locator('#dosHardware').isVisible(), true);
  assert.deepEqual(errors, []);
  await page.close();
});

test('board=cpu keeps the original CPU-only DOS runner available', { timeout: 90000 }, async t => {
  const session = await startBrowserTest(t);
  if (!session) return;
  const page = await session.browser.newPage();
  const models: string[] = [];
  page.on('request', req => {
    const path = new URL(req.url()).pathname;
    if (path.includes('/assets/pkg/ao486')) models.push(path);
  });
  await page.goto(session.baseUrl + route + '&board=cpu');
  await page.waitForFunction(() => document.getElementById('apple2TextScreen')!.textContent!.includes('Starting MS-DOS'),
    null, { timeout: 60000 });
  assert.deepEqual(models, ['/assets/pkg/ao486_verilator.wasm']);
  assert.equal(await page.locator('#dosHardware').isVisible(), false);
  assert.equal(await page.locator('#memoryWriteBtn').isDisabled(), false);
  await page.close();
});

test('the CPU-only DOS demo honors the startup key setting and runs VER and ECHO',
  { timeout: 900000, skip: process.env.CIRCT_TEST_DOS_BOOT !== '1' }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage();
    const autoStartup = process.env.CIRCT_DOS_STARTUP_KEY !== 'off';
    await page.goto(session.baseUrl + '/?runner=ao486_cpu&demo=dos-cpu' + (autoStartup ? '' : '&startupKey=off'));
    await page.waitForSelector('#ioTab.active[data-runner=ao486_cpu] .map-node[data-block=input]');
    await page.locator(stage).filter({ hasText: 'Prompt' }).waitFor({ timeout: 720000 });
    const keyboard = page.locator('.map-node[data-block=input]');
    assert.equal((await keyboard.getAttribute('title'))?.includes('automatic Backspace'), autoStartup);
    assert.match((await page.textContent('#apple2TextScreen'))!.trim(), /PROMPT \$P\$G\s+A:\\>$/);
    await page.fill('#apple2KeyInput', 'VER');
    await page.click('#apple2SendKeyBtn');
    await page.waitForFunction(() => /MS-DOS Version 6\.22\s+A:\\>\s*$/.test(
      document.getElementById('apple2TextScreen')!.textContent!), null, { timeout: 120000 });
    await page.fill('#apple2KeyInput', 'ECHO CIRCT');
    await page.click('#apple2SendKeyBtn');
    await page.waitForFunction(() => /\nCIRCT\s+A:\\>\s*$/.test(
      document.getElementById('apple2TextScreen')!.textContent!), null, { timeout: 120000 });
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
  { timeout: 7200000, skip: process.env.CIRCT_TEST_DOS_BOOT !== '1' }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 1440, height: 952 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', req => { if (req.postDataBuffer()) errors.push('Unexpected upload ' + req.url()); });
    const autoStartup = process.env.CIRCT_DOS_STARTUP_KEY !== 'off';
    await page.goto(session.baseUrl + route + (autoStartup ? '' : '&startupKey=off'));
    assert.equal(await page.locator('#dosMedia').count(), 0);
    await page.waitForSelector('#ioTab.active[data-runner=ao486] .map-node[data-block=floppy]');
    assert.equal(await page.inputValue('#backendSelect'), 'verilator');
    assert.equal(await page.inputValue('#runSpeed'), 'max');
    const display = page.locator('#apple2HiresCanvas');
    assert.ok(await display.isVisible());
    await page.waitForFunction(() => document.getElementById('apple2TextScreen')!.textContent!.includes('Starting MS-DOS'),
      null, { timeout: 1200000 });
    assert.equal(await page.locator('#dosStartup').isVisible(), false);
    assert.ok(Number(await page.textContent('#dmaBytes')) > 0);
    assert.ok(Number(await page.getAttribute('#dosHardware [data-floppy]', 'data-floppy')) > 0);
    const wait = page.locator('#dosWait');
    await wait.waitFor({ timeout: 600000 });
    assert.match(await wait.innerText(), autoStartup ? /Backspace over PS\/2/ : /simulated time remain/);
    await page.locator(stage).filter({ hasText: 'Prompt' }).waitFor({ timeout: 5400000 });
    assert.equal(await page.locator('#dosWait').count(), 0);
    const keyboardIrqs = async () => Number(await page.getAttribute('#dosHardware [data-keyboard]', 'data-keyboard'));
    assert.equal(await keyboardIrqs(), autoStartup ? 2 : 0);
    assert.equal(await page.getAttribute('#dosHardware [data-keyboard]', 'data-startup-key'), autoStartup ? '1' : '0');
    assert.match((await page.textContent('#apple2TextScreen'))!.trim(), /Booting MS-DOS 6\.22[\s\S]*A:\\>$/);
    assert.match(await page.innerText('.last-sector'), /^LBA \d+$/);
    for (const id of ['ao486', 'cache', 'ddr', 'iobus', 'pic', 'pit', 'rtc', 'ps2', 'vga', 'floppy', 'dma']) {
      assert.ok(Number(await page.getAttribute(`.device[data-block="${id}"]`, 'data-count')) > 0, id);
    }
    const keys = page.locator('.device[data-block=ps2]');
    const previous = Number(await keys.getAttribute('data-count'));
    assert.match(await page.innerText('.drive-stats'), /^[1-9]\d+ sectors read · Read-only$/);
    await display.click();
    await page.keyboard.type('VER');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /MS-DOS Version 6\.22\s+A:\\>\s*$/.test(
      document.getElementById('apple2TextScreen')!.textContent!), null, { timeout: 180000 });
    assert.ok(await keyboardIrqs() > 0);
    assert.ok(Number(await keys.getAttribute('data-count')) > previous);
    await page.fill('#apple2KeyInput', 'ECHO CIRCT');
    await page.click('#apple2SendKeyBtn');
    await page.waitForFunction(() => /\nCIRCT\s+A:\\>\s*$/.test(
      document.getElementById('apple2TextScreen')!.textContent!), null, { timeout: 180000 });
    await page.click('#pauseBtn');
    await page.waitForSelector('#executionState[data-state=Paused]');
    const cycle = Number(await page.textContent('#cycleCount'));
    await page.click('#stepBtn');
    await page.waitForFunction(n => Number(document.getElementById('cycleCount')!.textContent) === n + 1, cycle);
    await page.click('#resetBtn');
    await page.waitForFunction(() => Number(document.getElementById('cycleCount')!.textContent) === 0
      && !document.getElementById('apple2TextScreen')!.textContent!.trim());
    assert.equal(await page.innerText(stage), 'BIOS');
    await page.waitForFunction(() => document.querySelector('#dosHardware [data-keyboard]')!
      .getAttribute('data-startup-key') === '0');
    assert.equal(await keyboardIrqs(), 0);
    assert.deepEqual(errors, []);
    await page.close();
  });
