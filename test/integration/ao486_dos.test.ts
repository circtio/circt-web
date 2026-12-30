import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import type { Page } from 'playwright';
import { firmware } from '../../app/components/ao486/media';
import { mediaPath } from '../../tools/ao486/media';
import { workspaceRoot } from '../../tools/paths';
import { startBrowserTest } from './browser_test_harness';

const route = '/?runner=ao486&demo=dos';
const stage = '#dosBoot [aria-current=step]';

async function setFiles(page: Page, synthetic = false) {
  for (const file of firmware) {
    const path = join(workspaceRoot, 'examples/ao486/software', file.id === 'disk' ? 'bin' : 'rom', file.name);
    await page.locator('#dosMedia input[name=' + file.id + ']').setInputFiles(synthetic
      ? { name: file.name, mimeType: 'application/octet-stream', buffer: Buffer.alloc(file.size) }
      : path);
  }
  await page.click('#dosMedia button[type=submit]');
}

test('DOS rejects an incorrect BIOS locally, exits loading on cancel and allows another attempt',
  { timeout: 90000 }, async t => {
    const session = await startBrowserTest(t);
    if (!session) return;
    const page = await session.browser.newPage({ viewport: { width: 360, height: 760 } });
    const uploads: string[] = [];
    page.on('request', req => { if (req.postDataBuffer()) uploads.push(req.url()); });
    // Also exercise the picker if a private build cannot reach its own files.
    await page.route('**/fixtures/ao486/**', r => r.fulfill({ status: 404, body: '' }));
    await page.goto(session.baseUrl + route);
    await page.waitForSelector('#dosMedia[open]');
    assert.ok(await page.locator('#dosMedia').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await setFiles(page, true);
    await page.locator('#dosMedia output').filter({ hasText: 'boot0.rom digest mismatch' }).waitFor();
    await page.click('#dosMedia button[type=button]');
    await page.waitForSelector('#executionState[data-state=Idle]');
    assert.doesNotMatch((await page.textContent('#runnerStatus'))!, /Loading/);
    await page.click('#loadRunnerBtn');
    await page.waitForSelector('#dosMedia[open]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#dosMedia', { state: 'detached' });
    assert.deepEqual(uploads, []);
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
    const bundled = firmware.every(f => existsSync(join(session.webRoot, 'dist', mediaPath, f.name)));
    if (!bundled) await setFiles(page);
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
