// After build:prod run bun run bench:ao486 [--ui [--cpu-only]] [--no-startup-key] [--compare native.jsonl].
// The worker test and the native executable sample the same VGA plane at
// the same guest clocks. The UI test observes the running app in real time.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright';
import { ao486CpuPreset, ao486Preset } from '../app/components/ao486/preset';
import { systemComponents } from '../app/components/ao486/system_activity';
import { firmware, mediaPath } from '../app/components/ao486/media';
import type { MachineCommand, MachineResult } from '../app/components/sim/runtime/machine_protocol';
import { createStaticServer, serverBaseUrl } from '../test/integration/browser_test_harness';
import { hasBundledAo486 } from '../tools/bundled_simulators';
import { webRoot } from '../tools/paths';

const args = process.argv.slice(2);
const ui = args.includes('--ui'), autoStartupKey = !args.includes('--no-startup-key');
const cpuOnly = args.includes('--cpu-only');
assert(!cpuOnly || ui, '--cpu-only requires --ui');
const compare = args.includes('--compare') ? args[args.indexOf('--compare') + 1] : '';
assert(!args.includes('--compare') || (compare && !ui), '--compare needs the native JSONL file in worker mode');
assert(args.every(arg => ['--ui', '--cpu-only', '--no-startup-key', '--compare', compare].includes(arg)), 'Unknown option');
assert(hasBundledAo486(webRoot, resolve(webRoot, 'dist')), 'Run bun run build:prod first');
type RecordLine = { stage: string; cycles: number; elapsed_ms: number; hz: number; [name: string]: string | number };
type UiSample = { cycles: number; navigation_ms: number; [name: string]: number };
const records: RecordLine[] = [];

async function worker(page: Page, base: string) {
  await page.goto(base + '/bench.html');
  await page.evaluate(async ({ preset, media }) => {
    const load = async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) throw Error(url + ' HTTP ' + response.status);
      return response;
    };
    const [module, ir, boot0, boot1, disk] = await Promise.all([
      WebAssembly.compileStreaming(load(preset.simulators.verilator.path)),
      load(preset.simIrPath).then(r => r.text()),
      ...media.map(url => load(url).then(async r => new Uint8Array(await r.arrayBuffer())))
    ] as const);
    const worker = new Worker('./assets/pkg/simulation_worker.js', { type: 'module' });
    let id = 0;
    const send = (command: MachineCommand) => new Promise<MachineResult>((res, rej) => {
      worker.onerror = event => rej(new Error(event.message));
      worker.onmessage = ({ data }) => data.id === id ? res(data.result) : rej(new Error('Out of order'));
      worker.postMessage({ id: ++id, command });
    });
    const type = (line: string) => send({ type: 'input', bytes: new TextEncoder().encode(line + '\r') });
    worker.postMessage({ module, ir, backend: 'verilator', init: {
      preset, pcMedia: { boot0, boot1, disk }, names: [], clocks: ['clk_sys'], baseURL: document.baseURI
    }});
    const { metadata } = await send({ type: 'boot' });
    if (metadata?.io.ioConfig.api !== 'ao486_system') throw Error('Expected a system.v worker');
    const slots = new Map(metadata.names.map((pin, idx) => [pin, idx]));
    let cycles = 0, phase = 0;
    const seen = new Set<string>();
    const start = performance.now();
    for (; cycles < 100000000;) {
      const count = 10000;
      const result = await send({ type: 'advance', count, clock: 'clk_sys' });
      if (result.execution?.cycles_run !== count) throw Error('Short clock batch');
      cycles += count;
      const pin = (name: string) => {
        const idx = slots.get(name);
        if (idx == null) throw Error('Missing signal ' + name);
        return result.snapshot!.signals[idx];
      };
      const pixels = (await send({ type: 'screen', offset: 0xb8000, length: 4000, mapped: true })).bytes!;
      const screen = Array.from({ length: 25 }, (_, y) => {
        let row = '';
        for (let x = 0; x < 80; x++) {
          const c = pixels[y * 160 + x * 2];
          row += c >= 32 && c < 127 ? String.fromCharCode(c) : ' ';
        }
        return row.trimEnd();
      }).join('\n').trimEnd();
      const ms = performance.now() - start;
      const mark = (stage: string) => {
        if (seen.has(stage)) return;
        seen.add(stage);
        const hash = pixels.reduce((h, b) => Math.imul(h ^ b, 16777619), 2166136261) >>> 0;
        console.log(JSON.stringify({ stage, cycles, elapsed_ms: ms, hz: Math.round(cycles * 1000 / ms),
          pc: pin('physical_pc'), ddr_reads: pin('ddram_reads'), ddr_writes: pin('ddram_writes'),
          vga_writes: pin('vga_writes'), frames: pin('frames'), irqs: pin('irq_count'),
          irq1: pin('irq1_count'), irq6: pin('irq6_count'), config_ticks: pin('config_ticks'),
          dma_bytes: pin('dma_bytes'), sectors: pin('floppy_sectors_read'), floppy_errors: pin('floppy_errors'),
          keys: pin('keyboard_count'), screen_fnv32: hash }));
      };
      if (pin('floppy_errors')) throw Error('Floppy request failed');
      if (cycles === count) mark('reset');
      if (pin('floppy_sectors_read')) mark('floppy');
      if (screen.includes('Starting MS-DOS')) mark('dos');
      if (pin('floppy_boot_file') === 3 && pin('config_ticks')) mark('startup_wait');
      if (pin('floppy_boot_file') >= 4) mark('command');
      if (!screen.endsWith('A:\\>')) continue;
      if (phase === 0 && screen.includes('PROMPT $P$G')) {
        if (pin('floppy_boot_file') !== 5 || !pin('irq6_count') || !pin('frames') ||
            pin('dma_bytes') !== pin('floppy_sectors_read') * 512) throw Error('Incomplete boot');
        if (pin('startup_key_sent') !== Number(preset.autoStartupKey) ||
            pin('keyboard_count') !== Number(preset.autoStartupKey) ||
            pin('irq1_count') !== (preset.autoStartupKey ? 2 : 0) ||
            pin('config_ticks') !== (preset.autoStartupKey ? 1 : 37)) throw Error('Unexpected startup key or timer count');
        mark('prompt');
        await type('VER');
        phase++;
      } else if (phase === 1 && screen.includes('MS-DOS Version 6.22')) {
        mark('ver');
        await type('ECHO CIRCT');
        phase++;
      } else if (phase === 2 && screen.includes('\nCIRCT\n') && pin('irq1_count')) {
        mark('echo');
        worker.terminate();
        return;
      }
    }
    throw Error('Reached 100M clocks without a verified DOS response');
  }, { preset: { ...ao486Preset, autoStartupKey }, media: firmware.map(f => './' + mediaPath + '/' + f.name) });
}

async function live(page: Page, base: string) {
  const demo = cpuOnly ? '/?runner=ao486_cpu&demo=dos-cpu' : '/?runner=ao486&demo=dos';
  await page.goto(base + demo + (autoStartupKey ? '' : '&startupKey=off'), { waitUntil: 'commit' });
  const waitFor = async (stage: string, guest: RegExp, selector?: string) => {
    const point = await page.waitForFunction(({ re, selector, sampleMap, cpuOnly }): UiSample | undefined => {
      const text = (id: string) => document.getElementById(id)?.textContent?.trim() || '';
      const cycles = Number(text('cycleCount'));
      if (!(cycles > 0)) return;
      if (selector && !document.querySelector(selector)) return;
      if (!new RegExp(re).test(text('apple2TextScreen'))) return;
      if (cpuOnly) {
        const keys = document.querySelector('#ioTab[data-runner=ao486_cpu] .map-node[data-block=input] span');
        const count = parseInt(keys?.textContent || '', 10);
        if (!Number.isSafeInteger(count)) return;
        return { cycles, navigation_ms: performance.now(), keys: count };
      }
      const irq = document.querySelector('#dosHardware [data-keyboard]');
      if (!irq) return;
      const activity = sampleMap ? Object.fromEntries(Array.from(document.querySelectorAll('#systemMap .device[data-count]'),
        node => ['map_' + node.getAttribute('data-block'), Number(node.getAttribute('data-count'))])) : {};
      return { cycles, navigation_ms: performance.now(), dma_bytes: Number(text('dmaBytes')), ...activity,
        irq1: Number(irq.getAttribute('data-keyboard')), irq6: Number(irq.getAttribute('data-floppy')) };
    }, { re: guest.source, selector, cpuOnly, sampleMap: stage === 'prompt' || stage === 'echo' },
    { timeout: 5400000, polling: 40 });
    const value = await point.jsonValue();
    assert(value, 'Missing UI checkpoint ' + stage);
    const first = records[0];
    const elapsed_ms = first ? value.navigation_ms - Number(first.navigation_ms) : 0;
    const hz = elapsed_ms ? Math.round((value.cycles - first.cycles) * 1000 / elapsed_ms) : 0;
    const row: RecordLine = { stage, ...value, elapsed_ms, hz };
    if (!cpuOnly && (stage === 'prompt' || stage === 'echo')) {
      // These are the visible counters, sampled after the VGA response.
      // Worker mode still compares exact 10,000-clock boundaries to native.
      for (const { id } of systemComponents) assert.ok(Number.isSafeInteger(row['map_' + id]), id);
      for (const id of ['ao486', 'cache', 'ddr', 'iobus', 'dma', 'pic', 'pit', 'rtc', 'floppy', 'ps2', 'vga']) {
        assert.ok(Number(row['map_' + id]) > 0, 'No activity recorded for ' + id);
      }
    }
    records.push(row);
    console.log(JSON.stringify(row));
  };
  await waitFor('first_sample', /(?:)/);
  assert.equal(await page.inputValue('#backendSelect'), 'verilator');
  assert.equal(await page.inputValue('#runSpeed'), 'max');
  await waitFor('dos', /Starting MS-DOS/);
  if (!cpuOnly) await waitFor('startup_wait', /Starting MS-DOS/, '#dosWait');
  await waitFor('prompt', /PROMPT \$P\$G\s+A:\\>$/);
  const prompt = records.at(-1)!;
  if (cpuOnly) assert.equal(prompt.keys, Number(autoStartupKey));
  else assert.equal(prompt.irq1, autoStartupKey ? 2 : 0);
  for (const [name, line, pattern] of [
    ['ver', 'VER', /MS-DOS Version 6\.22\s+A:\\>$/],
    ['echo', 'ECHO CIRCT', /\nCIRCT\s+A:\\>$/]
  ] as const) {
    await page.fill('#apple2KeyInput', line);
    await page.click('#apple2SendKeyBtn');
    await waitFor(name, pattern);
  }
  const last = records.at(-1)!;
  if (cpuOnly) assert(Number(last.keys) > Number(prompt.keys));
  else assert(last.irq1 && last.irq6 && last.dma_bytes);
  if (process.env.CIRCT_AO486_SCREENSHOT) {
    await page.screenshot({ path: process.env.CIRCT_AO486_SCREENSHOT });
  }
}

const server = await createStaticServer(webRoot, { distOnly: true,
  override: path => path === '/bench.html' ? { status: 200, body: '<!doctype html><title>AO486</title>' } : undefined });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 952 } });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(response.url()); });
  page.on('console', msg => {
    if (ui || !msg.text().startsWith('{"stage":')) return;
    records.push(JSON.parse(msg.text()));
    console.log(msg.text());
  });
  const preset = cpuOnly ? ao486CpuPreset : ao486Preset;
  console.error(JSON.stringify({ chromium: browser.version(), cpu: cpus()[0].model, runner: preset.id,
    mode: ui ? 'ui' : 'worker', autoStartupKey, wasm: preset.simulators.verilator.sha256 }));
  await (ui ? live : worker)(page, serverBaseUrl(server));
  assert.deepEqual(errors, []);
  assert.equal(records.at(-1)?.stage, 'echo');
  if (compare) {
    const guest = ({ elapsed_ms, hz, ...rest }: RecordLine) => rest;
    const native = readFileSync(compare, 'utf8').trim().split('\n').map(line => guest(JSON.parse(line)));
    assert.deepEqual(records.map(guest), native);
    console.error('All guest checkpoints match native Verilator.');
  }
} finally {
  await browser.close();
  server.close();
}
