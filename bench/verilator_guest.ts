// Browser side of the paired benchmark. Use the same adapters, clock batches
// and guest inputs on both sides. Only the module and matching saves differ.
import { createWasmImportObject } from '../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../app/components/sim/runtime/wasm_ir_simulator';
import type { Execution } from '../app/components/sim/runtime/machine_protocol';
import { createMachine } from '../app/components/sim/workers/machine';
import { readGameBoyFrame, restoreGameBoyCheckpoint, setGameBoyButtons } from '../app/components/gameboy/lib/board';
import { fetchBootMedia } from '../app/components/ao486/media';
import { ao486CpuPreset, ao486Preset } from '../app/components/ao486/preset';
import { sparcPreset } from '../app/components/sparc64/preset';
import { GENERATED_RUNNER_PRESETS as generated } from '../app/components/runner/config/generated_presets';

const boards = { apple2: generated.apple2, riscv: generated.riscv, riscv_linux: generated.riscv_linux,
  gameboy: generated.gameboy, sparc64: sparcPreset, ao486_cpu: ao486CpuPreset, ao486: ao486Preset };
export type Board = keyof typeof boards;

async function bytes(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw Error(path + ' HTTP ' + response.status);
  return new Uint8Array(await response.arrayBuffer());
}

function hash(input: Uint8Array) {
  return input.reduce((h, value) => Math.imul(h ^ value, 16777619), 2166136261) >>> 0;
}

async function prepare(id: Board, previous: boolean) {
  if (!Object.hasOwn(boards, id)) throw Error('Unknown simulator ' + id);
  const preset = boards[id];
  const path = preset.simulators.verilator.path;
  const binary = previous ? './previous/' + path.split('/').pop() : path;
  const [module, ir] = await Promise.all([WebAssembly.compile(await bytes(binary)),
    bytes(preset.simIrPath).then(data => new TextDecoder().decode(data))]);
  const sim = new WasmIrSimulator(new WebAssembly.Instance(module, createWasmImportObject()), ir, 'verilator');
  const dos = id === 'ao486_cpu' || id === 'ao486';
  const machine = createMachine(sim, { preset, baseURL: document.baseURI, names: [], clocks: [],
    pcMedia: dos ? await fetchBootMedia(url => fetch(url)) : undefined });
  if (id === 'gameboy') {
    const dir = './assets/fixtures/gameboy/roms/';
    const saved = await bytes((previous ? './previous/' : dir) + 'pop.verilator.checkpoints');
    restoreGameBoyCheckpoint(sim, await bytes(dir + 'dmg_boot.bin'), await bytes(dir + 'pop.gb'), ir, saved, 'level1');
  } else {
    const { metadata } = await machine({ type: 'boot' });
    if (!metadata?.io.enabled || metadata.log.some(line => /failed|skipped/i.test(line))) {
      throw Error('Boot failed ' + JSON.stringify(metadata?.log));
    }
  }
  const names = [...sim.input_names(), ...sim.output_names()].sort();
  const pc = id === 'apple2' ? 'pc_debug' : id === 'ao486' ? 'physical_pc'
    : id === 'ao486_cpu' ? 'trace_wr_eip' : id === 'sparc64' ? 'core0_pc_lo' : 'debug_pc';
  return {
    close: () => sim.destroy(),
    reset: () => machine({ type: 'reset' }),
    async advance(count: number, index: number, command = '') {
      if (id === 'gameboy') setGameBoyButtons(sim, [0, 1, 0, 16, 0, 2][index % 6]);
      const start = performance.now();
      const execution: Execution | null | undefined = id === 'gameboy' ? sim.runner_run_cycles(count)
        : (await machine({ type: 'advance', count, clock: null })).execution;
      const elapsed = performance.now() - start;
      if (execution?.cycles_run !== count) throw Error(id + ' short clock batch');
      const state = { pc: sim.peek(pc) >>> 0, pins: hash(new TextEncoder().encode(
        JSON.stringify(names.map(name => [name, sim.peek(name)])))), output: 0 };
      if (dos || id === 'sparc64') {
        const screen = (await machine({ type: 'screen', offset: 0xb8000, length: 4000, mapped: true })).bytes!;
        state.output = hash(screen);
        if (id === 'sparc64' && (execution.finished !== 'passed' || sim.peek('mailbox_result') !== 128 ||
            sim.peek('wb_count') !== 22859)) throw Error('W1 guest failed');
        if (command) {
          const text = Array.from({ length: 25 }, (_, row) => {
            let line = '';
            for (let i = 0; i < 80; i++) {
              const c = screen[160 * row + 2 * i];
              line += c >= 32 && c < 127 ? String.fromCharCode(c) : ' ';
            }
            return line.trimEnd();
          }).join('\n').trimEnd();
          const required = command === 'VER' ? 'PROMPT $P$G' : command === 'ECHO CIRCT' ? 'MS-DOS Version 6.22' : '\nCIRCT\n';
          if (!text.endsWith('A:\\>') || !text.includes(required)) throw Error(id + ' guest mismatch ' + text);
          if (command !== 'done') await machine({ type: 'input', bytes: new TextEncoder().encode(command + '\r') });
        }
      } else if (id === 'gameboy') state.output = hash(readGameBoyFrame(sim));
      else if (id === 'apple2') state.output = hash(sim.runner_read_memory(0, 49152));
      else state.output = hash(sim.runner_riscv_uart_tx_bytes());
      return { elapsed, state };
    }
  };
}

async function compare(id: Board, repeats: number, full: boolean) {
  const runs: Awaited<ReturnType<typeof prepare>>[] = [];
  const cpu = id === 'ao486_cpu';
  const dos = cpu || id === 'ao486';
  const samples = id === 'sparc64' ? 1 : id === 'gameboy' ? 36 : 12;
  const batch = id === 'sparc64' ? 94039 : id === 'gameboy' ? 70224 : id === 'apple2' ? 10000
    : id === 'riscv_linux' ? 10000 : 100000;
  const boot = cpu ? [7360000, 7970000, 8550000] : [18750000, 19560000, 21650000];
  const endpoints = full && dos ? boot : [samples * batch];
  const rows = [];
  try {
    runs.push(await prepare(id, true));
    runs.push(await prepare(id, false));
    if (!dos) {
      for (const run of runs) await run.advance(batch, 0);
    }
    const trials = dos ? 1 : repeats;
    for (let trial = 0; trial < trials; trial++) {
      let cycles = 0, index = 0;
      const sums = [0, 0];
      for (const limit of endpoints) {
        while (cycles < limit) {
          const count = Math.min(batch, limit - cycles);
          const command = full && dos && cycles + count === limit ? ['VER', 'ECHO CIRCT', 'done'][boot.indexOf(limit)] : '';
          const order = (index + trial) % 2 ? [1, 0] : [0, 1];
          const row = [];
          for (const n of order) {
            if (id === 'sparc64') await runs[n].reset();
            row[n] = await runs[n].advance(count, index, command);
            sums[n] += row[n].elapsed;
          }
          index++;
          cycles += count;
          if (JSON.stringify(row[0].state) !== JSON.stringify(row[1].state)) {
            throw Error(id + ' at ' + cycles + ' clocks ' + JSON.stringify(row));
          }
          if (cycles === limit) rows.push({ trial, cycles, samples: index, ms: [...sums], ...row[0].state });
        }
      }
    }
    return rows;
  } finally {
    runs.forEach(run => run.close());
  }
}

declare global {
  interface Window { compareVerilator: typeof compare }
}
window.compareVerilator = compare;
