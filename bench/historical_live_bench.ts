// SPDX-License-Identifier: MIT
// Run after bun run build:prod. Exercise the visible System tab or hardware
// archive, including worker round trips, UI and display submission.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createStaticServer, serverBaseUrl } from '../test/integration/browser_test_harness';
import { historicalExperiments, historicalPanels } from '../app/components/processors/historical_models';
import type { Historical } from '../app/components/processors/history';

const defaults = ['atari2600', 'apollo', 'pdp1', 'i4004', 'ym2151', 'hp35', 'altair8800'] as const;
const ids = (process.argv.length > 2 ? process.argv.slice(2) : defaults) as readonly Historical[];
const speed = process.env.HISTORIC_SPEED ?? 'max';
const view = process.env.HISTORIC_VIEW ?? 'system';
assert(view === 'system' || view === 'archive', 'HISTORIC_VIEW must be system or archive');
const duration = Number(process.env.HISTORIC_MS ?? 5000);
const warmup = Number(process.env.HISTORIC_WARMUP_MS ?? 1000);
assert(['normal', 'max'].includes(speed) && duration >= 500 && warmup >= 0);
type Tick = { time: number; cycles: number; frames: number; latency: number };
type Log = {
  start: number; ticks: Tick[]; finished?: string;
  paints: { time: number; frame: number }[]; errors: string[];
};
declare global { interface Window { historicLog: Log } }

function instrument() {
  let log: Log = window.historicLog = { start: 0, ticks: [], paints: [], errors: [] };
  window.Worker = class extends Worker {
    private sent = 0;
    private reset = false;
    constructor(...args: ConstructorParameters<typeof Worker>) {
      super(...args);
      let names: string[] = [], cycles = 0;
      this.addEventListener('message', ({ data }) => {
        const r = data?.result;
        if (this.reset) {
          this.reset = false;
          cycles = 0;
          log = window.historicLog = { start: 0, ticks: [], paints: [], errors: [] };
        }
        if (r?.metadata) names = r.metadata.names;
        if (!r?.execution || !r.snapshot) return;
        const time = performance.now();
        cycles += r.execution.cycles_run;
        const pins = r.snapshot.signals;
        if (pins[names.indexOf('cycles')] !== (cycles >>> 0)) log.errors.push('Cycle count mismatch');
        const frames = pins[names.indexOf('frames')] ?? 0;
        log.ticks.push({ time, cycles, frames, latency: time - this.sent });
        if (r.execution.finished) log.finished = r.execution.finished;
      });
    }
    postMessage(message: any, options?: Transferable[] | StructuredSerializeOptions) {
      if (message?.command?.type === 'reset') this.reset = true;
      if (message?.command?.type === 'advance') {
        this.sent = performance.now();
        log.start ||= this.sent;
      }
      super.postMessage(message, options as Transferable[]);
    }
  };
  const proto = CanvasRenderingContext2D.prototype;
  const put = proto.putImageData;
  proto.putImageData = function(this: CanvasRenderingContext2D, ...args: unknown[]) {
    Reflect.apply(put, this, args);
    const metric = this.canvas.closest('[data-machine]')?.querySelector('[data-metric="frames"] strong');
    if (!metric) return;
    const frame = Number(metric?.textContent?.replaceAll(',', ''));
    if (frame > 0 && log.paints.at(-1)?.frame !== frame) log.paints.push({ time: performance.now(), frame });
  };
}

const server = await createStaticServer(process.cwd(), { distOnly: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const id of ids) {
    assert(Object.hasOwn(historicalExperiments, id));
    const page = await browser.newPage({ viewport: { width: 1420, height: 940 } });
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(instrument);
    const base = serverBaseUrl(server);
    if (view === 'archive') {
      // Hold a different project to exercise the independent preview worker.
      // Discard automatic startup before measuring the selected speed.
      await page.goto(base + '/?runner=riscv_pipeline#archive/' + id);
      await page.locator('#archiveDisplay [data-machine="' + id + '"]').waitFor();
      await page.click('#archiveReset');
      await page.locator('#archiveClocks').filter({ hasText: /^0$/ }).waitFor();
      await page.click(speed === 'normal' ? '#archiveNormal' : '#archiveMax');
      await page.click('#archiveRun');
    } else {
      const query = new URLSearchParams({ runner: id, demo: historicalExperiments[id].demo, speed });
      await page.goto(base + '/?' + query);
      await page.locator('[data-machine="' + id + '"]').waitFor();
    }
    await page.waitForFunction(ms => {
      const { start, ticks, finished } = window.historicLog;
      return finished || (start && ticks.length && ticks.at(-1)!.time - start >= ms);
    }, warmup + duration, { timeout: warmup + duration + 30000 });
    const log = await page.evaluate(() => window.historicLog);
    const repeats: number[] = [];
    if (log.finished === 'passed') {
      let prior = log.start;
      for (let i = 0; i < 3; i++) {
        const replayButton = view === 'archive' ? '#archiveRun' : '[data-machine][data-status="passed"] [data-toggle]';
        await page.locator(replayButton).click();
        await page.waitForFunction(t => window.historicLog.start > t && window.historicLog.finished, prior);
        const replay = await page.evaluate(() => window.historicLog);
        assert.equal(replay.finished, 'passed');
        assert.deepEqual(replay.errors, []);
        assert.equal(replay.ticks.at(-1)!.cycles, log.ticks.at(-1)!.cycles);
        repeats.push(replay.ticks.at(-1)!.time - replay.start);
        prior = replay.start;
      }
    }
    await page.close();
    assert.deepEqual([...errors, ...log.errors], [], id);
    const { ticks, finished, start } = log;
    const finite = ['cray1', 'i4004', 'ym2151', 'pdp11'].includes(id);
    assert.equal(finished, finite ? 'passed' : undefined, id);
    const first = finite ? { time: start, cycles: 0, frames: 0 } :
      ticks.find(t => t.time >= start + warmup)!;
    const end = ticks.at(-1)!;
    const elapsed = end.time - first.time;
    const latencies = ticks.filter(t => t.time > first.time).map(t => t.latency).sort((a, b) => a - b);
    const paints = log.paints.filter(p => p.frame > first.frames && p.frame <= end.frames);
    const drops = end.frames - first.frames - paints.length;
    const cycles = end.cycles - first.cycles;
    const frames = end.frames - first.frames;
    assert(cycles > 0 && elapsed > 0);
    if (id === 'atari2600') {
      assert(frames > 0, 'Atari did not generate a frame');
      assert.deepEqual(paints.map(p => p.frame),
        Array.from({ length: frames }, (_, i) => first.frames + i + 1),
        'Every Atari frame in the sample must reach the canvas in order');
    }
    const rounded = (n: number) => +n.toFixed(3);
    console.log(JSON.stringify({ id, view, speed, chromium: browser.version(), cycles, ms: rounded(elapsed),
      boardHz: Math.round(cycles * 1000 / elapsed), replies: latencies.length,
      p95Ms: rounded(latencies[Math.floor(0.95 * latencies.length)]),
      ...(id === 'psx' ? { displayStarts: frames, updatesPerSecond: rounded(frames * 1000 / elapsed),
        canvasUpdates: paints.length, canvasUpdatesPerSecond: rounded(paints.length * 1000 / elapsed) }
        : 'frames' in historicalPanels[id].widths && { frames, fps: rounded(frames * 1000 / elapsed),
          canvasFrames: paints.length, canvasFps: rounded(paints.length * 1000 / elapsed) }),
      ...(id === 'atari2600' && { drops }),
      ...(finite && { replayMs: repeats.map(rounded) }), finished }));
  }
} finally {
  await browser.close();
  server.close();
}
