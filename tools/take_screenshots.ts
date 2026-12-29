#!/usr/bin/env bun
/**
 * Take documentation screenshots for the web simulator.
 *
 * Usage:
 *   cd web && bun run screenshots --main-only
 *   CIRCT_WORKSPACE_ROOT=/tmp/circt-preview bun run screenshots --main-only
 *
 * The five main screenshots use the built dist/ and its Apple II presets.
 * Output goes to docs/screenshots/ under the selected workspace root.
 */

import path from 'node:path';
import type { Browser } from 'playwright';
import { webRoot, workspaceRoot } from './paths';
import { readFile, mkdir } from 'node:fs/promises';

import {
  createStaticServer,
  openSettings,
  serverBaseUrl,
  waitForApple2Startup,
  waitForDefaultBin
} from '../test/integration/browser_test_harness.ts';

const DOCS_DIR = path.resolve(workspaceRoot, 'docs', 'screenshots');

const MAIN_VIEWPORT  = { width: 1680, height: 1050 };
const RISCV_VIEWPORT = { width: 1280, height: 800 };
const DEVICE_SCALE   = 2;

// Minimal source map covering a few instructions at 0x80000000.
const MOCK_SRCMAP = {
  format: 'rhdl.riscv.srcmap.v1',
  files: ['kernel/start.c', 'kernel/main.c'],
  functions: [
    [0x80000000, 0x40, '_entry', 0],
    [0x80000040, 0x100, 'main', 1]
  ],
  lines: [
    [0x80000000, 0, 5],
    [0x80000004, 0, 6],
    [0x80000008, 0, 7],
    [0x80000040, 1, 10],
    [0x80000044, 1, 11]
  ],
  sources: {
    'kernel/start.c': 'line1\nline2\nline3\nline4\nvoid _entry(void) {\n  setup_stack();\n  jump_to_main();\n}\n',
    'kernel/main.c': 'line1\nline2\nline3\nline4\nline5\nline6\nline7\nline8\nline9\nvoid main(void) {\n  kinit();\n}\n'
  }
};

// Route CDN requests to locally bundled copies so screenshots work offline.
async function routeCdnToLocal(page) {
  const nodeModules = path.resolve(webRoot, 'node_modules');
  const cacheDir = path.join(nodeModules, '.cache');

  await page.route('**/cdn.jsdelivr.net/npm/lit@*/+esm', async (route) => {
    try {
      const body = await readFile(path.join(cacheDir, 'lit-bundle.mjs'), 'utf-8');
      await route.fulfill({ body, contentType: 'text/javascript; charset=utf-8' });
    } catch (_err) { await route.abort(); }
  });
  await page.route('**/cdn.jsdelivr.net/npm/lit-html@*/+esm', async (route) => {
    try {
      const body = await readFile(path.join(cacheDir, 'lit-html-bundle.mjs'), 'utf-8');
      await route.fulfill({ body, contentType: 'text/javascript; charset=utf-8' });
    } catch (_err) { await route.abort(); }
  });
  await page.route('**/cdn.jsdelivr.net/npm/redux@*/dist/redux.min.js', async (route) => {
    try {
      const body = await readFile(path.join(nodeModules, 'redux', 'dist', 'redux.min.js'), 'utf-8');
      await route.fulfill({ body, contentType: 'text/javascript; charset=utf-8' });
    } catch (_err) { await route.abort(); }
  });
  await page.route('**/cdn.jsdelivr.net/npm/p5@*/lib/p5.min.js', async (route) => {
    try {
      const body = await readFile(path.join(nodeModules, 'p5', 'lib', 'p5.min.js'), 'utf-8');
      await route.fulfill({ body, contentType: 'text/javascript; charset=utf-8' });
    } catch (_err) {
      await route.fulfill({
        body: 'window.p5 = class p5 { constructor() {} };',
        contentType: 'text/javascript; charset=utf-8'
      });
    }
  });
  await page.route('**/cdn.jsdelivr.net/npm/cytoscape@*/dist/cytoscape.min.js', async (route) => {
    try {
      const body = await readFile(path.join(nodeModules, 'cytoscape', 'dist', 'cytoscape.min.js'), 'utf-8');
      await route.fulfill({ body, contentType: 'text/javascript; charset=utf-8' });
    } catch (_err) {
      await route.fulfill({
        body: 'window.cytoscape = function() { return { on() {}, destroy() {} }; };',
        contentType: 'text/javascript; charset=utf-8'
      });
    }
  });
  await page.route('**/cdn.jsdelivr.net/npm/elkjs@*/lib/elk.bundled.js', async (route) => {
    try {
      const body = await readFile(path.join(nodeModules, 'elkjs', 'lib', 'elk.bundled.js'), 'utf-8');
      await route.fulfill({ body, contentType: 'text/javascript; charset=utf-8' });
    } catch (_err) {
      await route.fulfill({
        body: 'window.ELK = class ELK { layout() { return Promise.resolve({}); } };',
        contentType: 'text/javascript; charset=utf-8'
      });
    }
  });

  await page.route('**/coi-serviceworker.js', async (route) => {
    await route.fulfill({ body: '/* stub */', contentType: 'text/javascript; charset=utf-8' });
  });
  await page.route('**/fonts.googleapis.com/**', (route) => route.fulfill({
    body: '', contentType: 'text/css'
  }));
  await page.route('**/fonts.gstatic.com/**', (route) => route.fulfill({
    body: '', contentType: 'font/woff2'
  }));
}

async function shot(page, name) {
  const dest = path.join(DOCS_DIR, `${name}.png`);
  await page.screenshot({ path: dest, fullPage: false, timeout: 60000 });
  console.log(`  saved ${name}.png`);
}

async function takeMainScreenshots(browser: Browser, baseUrl: string) {
  console.log('\n--- Apple II simulator screenshots ---');
  const context = await browser.newContext({
    viewport: MAIN_VIEWPORT,
    deviceScaleFactor: DEVICE_SCALE,
    reducedMotion: 'reduce'
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));

  const open = async (tab: string) => {
    await page.click('[data-tab="' + tab + '"]');
    await page.locator('#' + tab + '.active').waitFor();
  };
  const showReading = async (selector: string, signal: string) => {
    // Scroll just the list, leaving space for its sticky table heading.
    await page.locator(selector).filter({ hasText: signal }).first().evaluate(row => {
      const options = { block: 'start', container: 'nearest' } as const;
      (row.previousElementSibling ?? row).scrollIntoView(options);
    });
  };
  const capture = async (name: string) => {
    await page.mouse.move(1, 1);
    // Let the newly visible canvas paint with the packaged fonts.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    if (errors.length) throw new Error(errors.join('\n'));
    await shot(page, name);
  };

  try {
    // The compiler, ROM and RAM image load on startup. Loading a second
    // time invalidates the active worker, its watch list and the graph.
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await waitForApple2Startup(page);
    if (!await waitForDefaultBin(page, './assets/fixtures/apple2/memory/karateka_mem.bin', 0)) {
      throw new Error('Build the Apple II assets before capturing documentation.');
    }

    // Put the instruction, data bus and write strobes on one plot.
    await open('vcdTab');
    const remove = page.locator('#watchList button');
    for (let n = await remove.count(); n > 0; n--) await remove.first().click();
    for (const name of ['pc_debug', 'opcode_debug', 'cpu__debug_cycle2', 'cpu_addr', 'cpu_we', 'ram_do', 'timing__h0']) {
      await page.fill('#watchSignal', name);
      await page.click('#addWatchBtn');
      await page.locator('#watchList').getByText(name, { exact: true }).waitFor();
    }

    // A single 65-cycle batch only samples the final pins. A breakpoint
    // makes the worker check and record every cycle up to the next fetch.
    await page.fill('#bpSignal', 'pc_debug');
    await page.fill('#bpValue', '0xB7EF');
    await page.click('#addBpBtn');
    await page.locator('#bpList').getByText(/pc_debug=0xb7ef/i).waitFor();
    await openSettings(page);
    await page.click('#traceStartBtn');
    await page.locator('#traceStatus').getByText(/Trace enabled/).waitFor();
    await open('ioTab');
    await page.locator('.io-details summary').click();
    await page.click('#runBtn');
    await page.locator('#eventLog').getByText(/Breakpoint hit at cycle 65: pc_debug=0xb7ef/i).waitFor();
    await page.locator('#apple2DebugBody').getByText(/^0x0*B7EF$/i).waitFor();
    await capture('io');

    await open('vcdTab');
    await page.locator('#waveformStatus').getByText(/Trace enabled .*changes [1-9]\d+/).waitFor();
    await page.locator('#canvasWrap canvas').waitFor();
    await capture('signals');

    await open('memoryTab');
    await page.locator('#memoryDumpPre').getByText(/>> 0*B7E0:/i).waitFor();
    await page.locator('#memoryDisasmPre').getByText(/>> 0*B7EF:\s+AD 62 C0\s+LDA \$C062/i).waitFor();
    await page.getByRole('button', { name: 'Collapse Memory dumps' }).click();
    await page.getByRole('button', { name: 'Collapse Direct write' }).click();
    await page.locator('#memoryTab').evaluate(panel => panel.scrollTo(0, 0));
    await capture('memory');

    await open('componentTab');
    await page.locator('#componentTree .tree button').filter({ hasText: 'cpu' }).first().click();
    const source = page.locator('#componentCode pre');
    await source.getByText(/class CPU6502 /).waitFor();
    // Frame the Ruby declaration, debug ports and measured register values.
    await source.evaluate(pre => {
      const line = pre.textContent!.split('\n').findIndex(s => s.includes('class CPU6502 '));
      const style = getComputedStyle(pre);
      pre.scrollTop = parseFloat(style.paddingTop) + line * parseFloat(style.lineHeight);
    });
    await showReading('#componentSignalBody tbody tr', 'cpu__debug_opcode');
    await capture('explorer');

    // Center the entire route from the CPU through the pc_debug output.
    // The next edge keeps that PC and changes the address bus to $B7EF.
    await open('componentGraphTab');
    await page.waitForFunction(() => document.querySelector('#componentGraphMeta')?.textContent === 'layout=elk');
    await page.fill('.schematic-search input', 'pc_debug');
    await page.click('.schematic-search button');
    await page.locator('.schematic-probe [data-value]').getByText(/^0xB7EF$/i).waitFor();
    await page.click('#componentGraphZoomOutBtn');
    const graph = page.locator('#componentVisual [data-schematic-layer=drawing]');
    await graph.press('ArrowLeft');
    await graph.press('ArrowLeft');
    await page.click('#stepBtn');
    await page.locator('#cycleCount').getByText('66', { exact: true }).waitFor();
    await page.locator('#componentLiveSignals .highlight .value').getByText(/^0xB7EF$/i).waitFor();
    await showReading('#componentLiveSignals .highlight', 'pc_debug');
    await showReading('#componentConnectionBody tbody tr', 'top.pc_debug');
    await capture('schematic');
  } finally {
    await context.close();
  }
}

async function takeRiscvScreenshots(browser, baseUrl) {
  console.log('\n--- RISC-V disassembly screenshots ---');

  // --- no srcmap ---
  console.log('  scenario: no srcmap');
  {
    const context = await browser.newContext({
      viewport: RISCV_VIEWPORT,
      deviceScaleFactor: DEVICE_SCALE
    });
    const page = await context.newPage();
    await routeCdnToLocal(page);

    // block srcmap so toggle stays disabled
    await page.route('**/kernel_srcmap.json', async (route) => {
      await route.fulfill({ status: 404, body: 'Not found', contentType: 'text/plain' });
    });

    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#executionState', { timeout: 30000 });

    await loadRiscvRunner(page);
    await navigateToMemoryAndRefresh(page);
    await ensureMemoryTabActive(page);
    await shot(page, 'riscv_disasm_no_srcmap');

    await context.close();
  }

  // --- srcmap loaded, toggle off ---
  console.log('  scenario: srcmap loaded, toggle off');
  {
    const context = await browser.newContext({
      viewport: RISCV_VIEWPORT,
      deviceScaleFactor: DEVICE_SCALE
    });
    const page = await context.newPage();
    await routeCdnToLocal(page);

    await page.route('**/kernel_srcmap.json', async (route) => {
      await route.fulfill({
        body: JSON.stringify(MOCK_SRCMAP),
        contentType: 'application/json; charset=utf-8'
      });
    });

    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#executionState', { timeout: 30000 });

    await loadRiscvRunner(page);

    // Wait for srcmap to load
    await page.waitForFunction(() => {
      const log = document.querySelector('#eventLog')?.textContent || '';
      return log.includes('Loaded source map');
    }, null, { timeout: 30000 });

    await navigateToMemoryAndRefresh(page);
    // Ensure toggle is OFF
    const checked = await page.$eval('#memoryShowSource', (el) => !!el?.checked);
    if (checked) {
      await page.evaluate(() => {
        const cb = document.querySelector('#memoryShowSource');
        if (cb) { cb.checked = false; cb.dispatchEvent(new Event('change')); }
        document.querySelector('#memoryRefreshBtn')?.click();
      });
      await page.waitForTimeout(500);
    }
    await ensureMemoryTabActive(page);
    await shot(page, 'riscv_disasm_srcmap_off');

    await context.close();
  }

  // --- srcmap loaded, toggle on ---
  console.log('  scenario: srcmap loaded, toggle on');
  {
    const context = await browser.newContext({
      viewport: RISCV_VIEWPORT,
      deviceScaleFactor: DEVICE_SCALE
    });
    const page = await context.newPage();
    await routeCdnToLocal(page);

    await page.route('**/kernel_srcmap.json', async (route) => {
      await route.fulfill({
        body: JSON.stringify(MOCK_SRCMAP),
        contentType: 'application/json; charset=utf-8'
      });
    });

    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#executionState', { timeout: 30000 });

    await loadRiscvRunner(page);

    await page.waitForFunction(() => {
      const log = document.querySelector('#eventLog')?.textContent || '';
      return log.includes('Loaded source map');
    }, null, { timeout: 30000 });

    await navigateToMemoryAndRefresh(page);

    // Enable the C Source toggle
    await page.evaluate(() => {
      const cb = document.querySelector('#memoryShowSource');
      if (cb) { cb.checked = true; cb.dispatchEvent(new Event('change')); }
      document.querySelector('#memoryRefreshBtn')?.click();
    });

    // Wait for source annotations
    await page.waitForFunction(() => {
      const el = document.querySelector('#memoryDump');
      const pre = el?.shadowRoot?.querySelector('#memoryDisasmPre');
      const text = pre?.textContent || '';
      return text.includes('_entry') || text.includes('start.c');
    }, null, { timeout: 30000 });

    await ensureMemoryTabActive(page);
    await shot(page, 'riscv_disasm_srcmap_on');

    await context.close();
  }
}

async function loadRiscvRunner(page) {
  // Wait for WASM to initialize and the default runner to fully load.
  // The default auto-load must complete before we can switch runners.
  await page.waitForFunction(() => {
    const sim = document.querySelector('#simStatus')?.textContent || '';
    return sim.includes('Cycle 0');
  }, null, { timeout: 120000 });

  // Now the dropdown should have the riscv option.
  await page.waitForFunction(() => {
    const select = document.querySelector('#runnerSelect');
    if (!(select instanceof HTMLSelectElement)) return false;
    return Array.from(select.options).some((opt) => opt.value === 'riscv');
  }, null, { timeout: 30000 });

  await page.selectOption('#runnerSelect', 'riscv');
  await page.click('#loadRunnerBtn');

  await page.waitForFunction(() => {
    const text = document.querySelector('#runnerStatus')?.textContent || '';
    return text.includes('RISC-V') || text.includes('riscv');
  }, null, { timeout: 120000 });

  await page.waitForFunction(() => {
    const text = document.querySelector('#simStatus')?.textContent || '';
    return text.includes('Cycle 0') && text.includes('PAUSED');
  }, null, { timeout: 120000 });
}

async function ensureMemoryTabActive(page) {
  await page.evaluate(() => {
    // Force memory tab active and hide all other tab panels.
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === 'memoryTab');
      btn.setAttribute('aria-selected', btn.dataset.tab === 'memoryTab' ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === 'memoryTab');
    });
  });
  await page.waitForTimeout(300);
}

async function navigateToMemoryAndRefresh(page) {
  // Switch to memory tab and fill fields via JS to avoid overlay issues.
  await page.evaluate(() => {
    document.querySelector('[data-tab="memoryTab"]')?.click();
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const start = document.querySelector('#memoryStart');
    const len = document.querySelector('#memoryLength');
    if (start) { start.value = '0x80000000'; start.dispatchEvent(new Event('input')); }
    if (len) { len.value = '256'; len.dispatchEvent(new Event('input')); }
  });
  await page.evaluate(() => {
    document.querySelector('#memoryRefreshBtn')?.click();
  });

  await page.waitForFunction(() => {
    const el = document.querySelector('#memoryDump');
    const pre = el?.shadowRoot?.querySelector('#memoryDisasmPre');
    const text = pre?.textContent || '';
    return text.includes('80000000') && text.length > 40;
  }, null, { timeout: 60000 });
}

// -------------------------------------------------------------------

async function main() {
  const { chromium } = await import('playwright');
  const skipMain = process.argv.includes('--riscv-only');
  const skipRiscv = process.argv.includes('--main-only');
  const server = await createStaticServer(webRoot, { distOnly: skipRiscv });
  const baseUrl = serverBaseUrl(server);

  await mkdir(DOCS_DIR, { recursive: true });

  console.log(`Server running at ${baseUrl}`);

  try {
    if (!skipMain) {
      const browser = await chromium.launch({ headless: true });
      try { await takeMainScreenshots(browser, baseUrl); } finally { await browser.close(); }
    }
    if (!skipRiscv) {
      const browser = await chromium.launch({ headless: true });
      try { await takeRiscvScreenshots(browser, baseUrl); } finally { await browser.close(); }
    }
    console.log('\nAll screenshots updated.');
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
