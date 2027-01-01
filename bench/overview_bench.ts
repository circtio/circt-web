// After build:prod, run bun run bench:overview [sampleMs] [warmupMs] [pairs] [demo IDs...]
// Quick check: bun run bench:overview 500 300 1 glider lcd
import assert from 'node:assert/strict';
import { chromium, type CDPSession, type Page } from 'playwright';
import { systemComponents } from '../app/components/ao486/system_activity';
import { demos, viewLink, type Demo } from '../app/components/overview/lib/catalog';
import { DEFAULT_RUN_SPEED } from '../app/components/sim/services/speed';
import { HISTORY_SIZE } from '../app/components/overview/lib/history';
import { createStaticServer, serverBaseUrl } from '../test/integration/browser_test_harness';

const [length = '2000', warm = '1000', count = '4', ...ids] = process.argv.slice(2);
const sampleMs = Number(length), warmupMs = Number(warm), pairs = Number(count);
assert(Number.isSafeInteger(sampleMs) && sampleMs >= 250);
assert(Number.isSafeInteger(warmupMs) && warmupMs >= 200);
assert(Number.isSafeInteger(pairs) && pairs > 0);
const selected = ids.length ? ids : ['video', 'glider', 'cycles', 'lcd', 'xv6', 'linux', 'pipeline', 'triangle'];
assert.equal(new Set(selected).size, selected.length, 'Expected unique demo IDs');
const targets = selected.map(id => {
  const demo = demos.find(d => d.id === id);
  assert(demo, 'Expected a demo ID from ' + demos.map(d => d.id).join(', '));
  return demo;
});

function median(values: number[]) {
  values.sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
}

// Read only at trial boundaries. Chromium counts renderer main-thread task
// time independently of the worker doing the simulation.
async function sample(page: Page, cdp: CDPSession, enabled: boolean, runner: Demo['runner']) {
  const [{ metrics }, state] = await Promise.all([
    cdp.send('Performance.getMetrics'),
    page.evaluate(() => {
      const columns = (selector: string) => Array.from(document.querySelectorAll(selector),
        path => path.getAttribute('d')!.split('M').length - 1);
      return {
        now: performance.now(),
        cycle: Number(document.querySelector('#cycleCount')!.textContent!.replace(/,/g, '')),
        running: document.querySelector('#executionState')!.textContent === 'Running',
        trace: document.querySelector('#traceStatus')!.textContent!,
        checked: !!document.querySelector('#sampleActivity:checked'),
        visible: !document.getElementById('systemActivity')!.hidden,
        nodes: document.querySelectorAll('#systemMap *, #systemActivity *').length,
        cells: document.querySelectorAll('#systemActivity .region-cells i').length,
        columns: columns('#systemActivity .activity-plot path'),
        blocks: document.querySelectorAll('#systemMap .map-node').length,
        plots: columns('#systemMap .block-history path'),
        devices: columns('#systemMap .device-history path')
      };
    })
  ]);
  const tasks = metrics.find(metric => metric.name === 'TaskDuration');
  assert(tasks, 'Missing Chromium task duration');
  assert(state.running && state.checked === enabled && state.visible === enabled);
  assert.match(state.trace, /^Trace disabled \| changes 0\b/);
  // The full board draws a counter and history for every peripheral. Budget
  // six elements per button, three per bus tap, and 96 for controls and plots.
  const devices = runner === 'ao486' ? systemComponents.length : 0;
  assert.equal(state.devices.length, devices, 'Expected one history per board device');
  // AO486 devices already have their own counter histories. Those paths
  // stay mounted but empty when sampling is off.
  assert.equal(state.plots.length, enabled ? state.blocks - devices : 0, 'Expected one history per sampled block');
  if (!enabled) assert(state.devices.every(n => !n), 'Device activity still visible with sampling disabled');
  const maxNodes = devices ? 96 + 9 * devices : 200;
  assert(state.nodes <= maxNodes && state.cells <= 32, 'The system map or memory strip grew beyond its fixed layout');
  if (enabled) assert.equal(state.columns.length, 3);
  assert([...state.columns, ...state.plots, ...state.devices].every(n => n <= HISTORY_SIZE), 'Retained more than one history window');
  return { ...state, taskMs: tasks.value * 1000 };
}

async function benchmark(page: Page, baseUrl: string, demo: Demo) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
  await page.goto(viewLink(baseUrl + '/index.html', demo.runner, 'ioTab', DEFAULT_RUN_SPEED, { focus: demo.block, demo: demo.id }),
    { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(`#ioTab.active[data-runner="${demo.runner}"] #sampleActivity:checked`, { timeout: 90000 });
  await page.waitForFunction(() => Number(document.querySelector('#cycleCount')!.textContent!.replace(/,/g, '')) > 0);
  assert.equal(await page.inputValue('#runSpeed'), DEFAULT_RUN_SPEED);
  const backend = await page.inputValue('#backendSelect');
  assert.equal(backend, 'verilator');
  const measure = async (enabled: boolean) => {
    // W1 stops after 94,039 cycles. Start every trial on this finite
    // workload from the same cold state, excluding reset from timing.
    if (demo.id === 'triangle') {
      assert(sampleMs + warmupMs <= 8000, 'For triangle use at most 8000 ms of sampling plus warmup');
      await page.click('#pauseBtn');
      await page.waitForSelector('#executionState[data-state=Paused]');
      await page.click('#resetBtn');
      await page.waitForFunction(() => document.getElementById('cycleCount')!.textContent === '0');
    }
    await page.setChecked('#sampleActivity', enabled);
    if (demo.id === 'triangle') await page.click('#runBtn');
    await Bun.sleep(warmupMs);
    const start = await sample(page, cdp, enabled, demo.runner);
    await Bun.sleep(sampleMs);
    const end = await sample(page, cdp, enabled, demo.runner);
    const seconds = (end.now - start.now) / 1000;
    assert.deepEqual(errors, []);
    assert(end.cycle > start.cycle && end.taskMs > start.taskMs, `${demo.id} stopped advancing`);
    return { cyclesPerSecond: (end.cycle - start.cycle) / seconds, mainMsPerSecond: (end.taskMs - start.taskMs) / seconds };
  };

  // Keep one running machine and viewport. Alternate order to balance
  // browser warmup and changes in the program as it executes.
  type Trial = Awaited<ReturnType<typeof measure>>;
  const runs: Array<{ off: Trial; on: Trial }> = [];
  for (let i = 0; i < pairs; i++) {
    runs.push(i % 2
      ? { on: await measure(true), off: await measure(false) }
      : { off: await measure(false), on: await measure(true) });
  }
  const summary = (mode: 'on' | 'off') => ({
    cyclesPerSecond: median(runs.map(r => r[mode].cyclesPerSecond)),
    mainMsPerSecond: median(runs.map(r => r[mode].mainMsPerSecond))
  });
  console.log(JSON.stringify({ demo: demo.id, backend, off: summary('off'), on: summary('on'),
    pairedMedian: {
      throughputChangePct: median(runs.map(r => 100 * (r.on.cyclesPerSecond / r.off.cyclesPerSecond - 1))),
      extraMainMsPerSecond: median(runs.map(r => r.on.mainMsPerSecond - r.off.mainMsPerSecond))
    }
  }));
}

const server = await createStaticServer(import.meta.dir + '/..', { distOnly: true });
try {
  const browser = await chromium.launch({ headless: true });
  try {
    console.log(JSON.stringify({ chromium: browser.version(), sampleMs, warmupMs, pairs, demos: selected }));
    for (const demo of targets) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
      await benchmark(page, serverBaseUrl(server), demo);
      await page.close();
    }
  } finally { await browser.close(); }
} finally { server.close(); }
