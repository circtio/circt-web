import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import type { Page } from 'playwright';
import { ao486CpuPreset, ao486Preset } from '../../app/components/ao486/preset';
import { systemComponents } from '../../app/components/ao486/system_activity';
import { hasBundledAo486 } from '../../tools/bundled_simulators';
import { webRoot } from '../../tools/paths';
import { firmware, mediaPath } from '../../app/components/ao486/media';
import { startBrowserTest } from './browser_test_harness';

const route = '/?runner=ao486&demo=dos';
const stage = '#dosBoot [aria-current=step]';
const devices = '#systemMap .device';

// Keep the simulated cycle limit independent of CI load. Check progress
// every 100,000 clocks so a stopped worker fails within a minute.
async function waitForDos(page: Page, limit: number, screen?: RegExp) {
  let cycle = 0;
  while (cycle < limit) {
    const checkpoint = Math.min(cycle + 100_000, limit);
    const result = await page.waitForFunction(({ selector, checkpoint, pattern }) => {
      const ready = pattern
        ? new RegExp(pattern).test(document.getElementById('apple2TextScreen')!.textContent!)
        : document.querySelector(selector)?.textContent?.trim() === 'Prompt';
      const cycles = Number(document.querySelector('#cycleCount')?.textContent);
      return ready || cycles >= checkpoint ? { ready, cycles } : false;
    }, { selector: stage, checkpoint, pattern: screen?.source }, { timeout: 60_000, polling: 250 });
    const sample = await result.jsonValue();
    await result.dispose();
    assert.ok(sample && Number.isFinite(sample.cycles));
    if (sample.ready && sample.cycles <= limit) return;
    cycle = sample.cycles;
  }
  const text = await page.textContent('#apple2TextScreen');
  assert.fail(`DOS missed ${screen ?? 'Prompt'} by cycle ${limit} at ${cycle}. VGA text\n${text}`);
}

async function waitForCommand(page: Page, command: 'VER' | 'ECHO') {
  // The full board takes around 810,000 clocks for VER and 2,090,000
  // for ECHO CIRCT, including the emulated PS/2 key events.
  const start = Number(await page.textContent('#cycleCount'));
  const output = command === 'VER' ? /MS-DOS Version 6\.22\s+A:\\>\s*$/ : /\nCIRCT\s+A:\\>\s*$/;
  await waitForDos(page, start + 4_000_000, output);
}

// The accessible text mirror locates the row. Check the pixels the user
// actually sees against the 8×16 glyphs in the video BIOS loaded by the app.
async function checkVgaLine(page: Page, bios: Uint8Array, line: string) {
  const actual = await page.locator('#apple2HiresCanvas').evaluate((node, line) => {
    const canvas = node as HTMLCanvasElement;
    const rows = document.getElementById('apple2TextScreen')!.textContent!.split('\n');
    const y = rows.findLastIndex(row => row.trim() === line);
    if (canvas.width !== 720 || canvas.height !== 400 || y < 0) throw Error('Missing VGA row ' + line);
    const width = 9 * line.length, x = rows[y].indexOf(line) * 9;
    const image = canvas.getContext('2d')!.getImageData(x, y * 16, width, 16);
    const pixels = new Uint32Array(image.data.buffer);
    // For ASCII the ninth pixel of each scanline is always the background.
    return Array.from({ length: line.length * 16 }, (_, i) => {
      const start = (i % 16) * width + Math.floor(i / 16) * 9;
      let bits = 0;
      for (let col = 0; col < 8; col++) bits = bits * 2 + Number(pixels[start + col] !== pixels[start + 8]);
      return bits;
    });
  }, line);
  const expected = [...line].flatMap(c => {
    const address = 0x4507 + c.charCodeAt(0) * 16;
    return [...bios.subarray(address, address + 16)];
  });
  assert.deepEqual(actual, expected, 'Visible VGA glyphs for ' + line);
}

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
  const shared = ['tools/verilator.version', 'tools/verilator_hierarchy.py'];
  for (const path of ['tools/ao486', ...shared]) cpSync(join(webRoot, path), join(dist, path), { recursive: true });
  assert.equal(hasBundledAo486(dist, dist), true);
  for (const path of [...shared, 'tools/ao486/adapter.cpp', 'tools/ao486/build.rb', 'tools/ao486/raised_cpu.rb',
    'tools/ao486/system/board.hpp', 'tools/ao486/system/pins.def', 'tools/ao486/system/rtl/prepare.py']) {
    writeFileSync(join(dist, path), 'stale');
    assert.equal(hasBundledAo486(dist, dist), false, path);
    cpSync(join(webRoot, path), join(dist, path));
  }
  for (const path of ['assets/ao486/provenance.json', 'assets/ao486/system_provenance.json',
    ao486CpuPreset.explorerIrPath, ao486Preset.explorerIrPath]) {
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
  await page.locator('#systemDiagram').getByLabel('Focus in schematic').click();
  await page.waitForSelector('#componentGraphTab.active #componentVisual canvas');
  await page.waitForFunction(() => /pit/i.test(document.getElementById('componentGraphTitle')!.textContent!));
  await page.locator('.schematic-probe [data-name]:text-is("irq")').waitFor({ timeout: 6000 });
  await page.click('#returnToSystem');
  await page.waitForSelector('.device[data-block=pit][aria-pressed=true]');
  await page.click('.device[data-block=ps2]');
  await page.locator('#systemDiagram').getByLabel('Up one level').click();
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
    await waitForDos(page, 12_000_000);
    const keyboard = page.locator('.map-node[data-block=input]');
    assert.equal((await keyboard.getAttribute('title'))?.includes('automatic Backspace'), autoStartup);
    assert.match((await page.textContent('#apple2TextScreen'))!.trim(), /PROMPT \$P\$G\s+A:\\>$/);
    await page.fill('#apple2KeyInput', 'VER');
    await page.click('#apple2SendKeyBtn');
    await waitForCommand(page, 'VER');
    await page.fill('#apple2KeyInput', 'ECHO CIRCT');
    await page.click('#apple2SendKeyBtn');
    await waitForCommand(page, 'ECHO');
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
    const [videoBios] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === `/${mediaPath}/boot1.rom`).then(r => r.body()),
      page.goto(session.baseUrl + route + (autoStartup ? '' : '&startupKey=off'))
    ]);
    assert.equal(await page.locator('#dosMedia').count(), 0);
    await page.waitForSelector('#ioTab.active[data-runner=ao486] .map-node[data-block=floppy]');
    assert.equal(await page.inputValue('#backendSelect'), 'verilator');
    assert.equal(await page.inputValue('#runSpeed'), 'max');
    const display = page.locator('#apple2HiresCanvas');
    assert.ok(await display.isVisible());
    await waitForDos(page, 20_000_000, /Starting MS-DOS/);
    assert.equal(await page.locator('#dosStartup').isVisible(), false);
    assert.ok(Number(await page.textContent('#dmaBytes')) > 0);
    assert.ok(Number(await page.getAttribute('#dosHardware [data-floppy]', 'data-floppy')) > 0);
    const wait = page.locator('#dosWait');
    await wait.waitFor({ timeout: 600000 });
    assert.match(await wait.innerText(), autoStartup ? /Backspace over PS\/2/ : /simulated time remain/);
    await waitForDos(page, 100_000_000);
    assert.equal(await page.locator('#dosWait').count(), 0);
    const keyboardIrqs = async () => Number(await page.getAttribute('#dosHardware [data-keyboard]', 'data-keyboard'));
    const initialIrqs = await keyboardIrqs();
    assert.equal(initialIrqs, autoStartup ? 2 : 0);
    assert.equal(await page.getAttribute('#dosHardware [data-keyboard]', 'data-startup-key'), autoStartup ? '1' : '0');
    assert.match((await page.textContent('#apple2TextScreen'))!.trim(), /Booting MS-DOS 6\.22[\s\S]*A:\\>$/);
    assert.match(await page.innerText('.last-sector'), /^LBA \d+$/);
    for (const id of ['ao486', 'cache', 'ddr', 'iobus', 'pic', 'pit', 'rtc', 'ps2', 'vga', 'floppy', 'dma']) {
      assert.ok(Number(await page.getAttribute(`.device[data-block="${id}"]`, 'data-count')) > 0, id);
    }
    const keys = page.locator('.device[data-block=ps2]');
    const previous = Number(await keys.getAttribute('data-count'));
    await checkVgaLine(page, videoBios, 'A:\\>');
    await display.click();
    await page.keyboard.type('VER');
    await page.keyboard.press('Enter');
    await waitForCommand(page, 'VER');
    await page.waitForFunction(({ initialIrqs, previous }) => {
      const irqDelta = Number(document.querySelector('#dosHardware [data-keyboard]')?.getAttribute('data-keyboard')) - initialIrqs;
      const events = Number(document.querySelector('.device[data-block=ps2]')?.getAttribute('data-count')) - previous;
      return irqDelta > 0 && events >= irqDelta;
    }, { initialIrqs, previous }, { timeout: 5000 });
    await page.fill('#apple2KeyInput', 'ECHO CIRCT');
    await page.click('#apple2SendKeyBtn');
    await waitForCommand(page, 'ECHO');
    await checkVgaLine(page, videoBios, 'CIRCT');
    await page.click('#pauseBtn');
    await page.waitForSelector('#executionState[data-state=Paused]');
    // The FDC counts a sector as soon as its FIFO fills. The prompt can
    // appear while DMA is still copying the last sector. Check both totals
    // on the paused board after DOS has completed both commands.
    const sectors = /^([1-9]\d+) sectors read · Read-only$/.exec(await page.innerText('.drive-stats'));
    assert.ok(sectors);
    const dma = Number(await page.textContent('#dmaBytes'));
    assert.equal(dma, Number(sectors[1]) * 512, 'one DMA transfer per byte of each floppy sector');
    assert.ok(Number(await page.getAttribute('.device[data-block=dma]', 'data-count')) > dma,
      'DMA activity includes both transferred bytes and controller port accesses');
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
