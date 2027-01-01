import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { GENERATED_RUNNER_PRESETS } from '../../app/components/runner/config/generated_presets';
import { createWasmImportObject } from '../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';
import { createMachine } from '../../app/components/sim/workers/machine';

const root = new URL(process.env.RHDL_TEST_DIST_ONLY === '1' ? '../../dist/' : '../../', import.meta.url);
const preset = GENERATED_RUNNER_PRESETS.riscv_linux;
const entry = 0x80400000;
const other = entry + 0x1000000;

// Reproduce the overlapping instruction copies in the 21 MiB image without
// requiring a Linux checkout. Both programs have the same low address bits.
function program(value: number) {
  // addi x1, zero, value / addi x1, x1, 1 / jal zero, 0
  const bytes = Buffer.from([0x93, 0, value << 4, 0, 0x93, 0x80, 0x10, 0, 0x6f, 0, 0, 0]);
  return 'data:application/octet-stream;base64,' + bytes.toString('base64');
}

const backends = ['interpreter', 'compiler', 'verilator', 'arcilator'] as const;

function createSimulator(backend: typeof backends[number]) {
  const ir = readFileSync(new URL(preset.simIrPath, root), 'utf8');
  const plan = readFileSync(new URL(preset.simIrPath.replace(/\.json$/, '.rhdp'), root));
  const module = new WebAssembly.Module(readFileSync(new URL(preset.simulators[backend].path, root)));
  const instance = new WebAssembly.Instance(module, createWasmImportObject());
  return new WasmIrSimulator(instance, ir, backend, 14, plan);
}

for (const backend of backends) {
  test(`Linux fetches preserve distinct RV32 code regions on ${backend} across reset`, async () => {
    const sim = createSimulator(backend);
    const defaultAssets = [
      { kind: 'main', offset: entry, path: program(1) },
      { kind: 'main', offset: other, path: program(7), startPc: entry, resetAfterLoad: true }
    ];
    const machine = createMachine(sim, {
      preset: { ...preset, defaultAssets }, baseURL: 'https://example.test/', names: ['debug_pc'], clocks: []
    });
    try {
      const result = await machine({ type: 'boot' });
      assert.equal(result.metadata?.log.filter(line => line.includes('Loaded default asset')).length, 2);
      for (const [pc, value] of [[entry, 2], [other, 8], [entry, 2]]) {
        await machine({ type: 'resetVector', address: pc });
        await machine({ type: 'reset' });
        assert.equal(sim.peek('debug_pc') >>> 0, pc);
        const step = await machine({ type: 'advance', clock: null, count: 2 });
        assert.equal(step.execution?.cycles_run, 2);
        assert.equal(sim.peek('debug_x1'), value);
        assert.equal(sim.peek('debug_pc') >>> 0, pc + 8);
      }
      assert.equal(sim.runner_read_memory(entry, 4)[2], 0x10);
      assert.equal(sim.runner_read_memory(other, 4)[2], 0x70);
      assert.equal(sim.trace_change_count(), 0);
    } finally {
      sim.destroy();
    }
  });

  test(`RV32 atomic writes use the current read in single steps and batches on ${backend}`, () => {
    const sim = createSimulator(backend);
    const image = Buffer.alloc(0x120);
    [
      0x800000b7, 0x10008093, // x1 = 0x80000100
      0x00300113,             // x2 = 3
      0x0020a1af, 0x0020a22f, // amoadd.w x3/x4, x2, (x1)
      0x0030a223, 0x0040a423, // save the two old values
      0x0000a283, 0x0050a623, // save the sum before compare-and-swap
      0x00000313,             // clear x6 explicitly, GPRs can survive a warm reset
      0x2820a32f, 0x0060a823, // amocas.w with x6 = 0 must fail, returning the sum
      0x2820a2af, 0x0050aa23, // amocas.w with x5 = sum must succeed
      0x0000006f              // loop
    ].forEach((word, index) => image.writeUInt32LE(word, index * 4));
    image.writeUInt32LE(0x25, 0x100);

    try {
      const base = 0x80000000;
      for (const count of [1, 16]) {
        sim.runner_load_memory(image, base);
        sim.runner_set_reset_vector(base);
        sim.reset();
        for (let cycle = 0; cycle < 16; cycle += count) sim.runner_run_cycles(count);
        const words = Buffer.from(sim.runner_read_memory(base + 0x100, 24));
        assert.deepEqual(Array.from({ length: 6 }, (_, i) => words.readUInt32LE(i * 4)),
          [3, 0x25, 0x28, 0x2b, 0x2b, 0x2b], `batch size ${count}`);
      }
    } finally {
      sim.destroy();
    }
  });
}
