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

for (const backend of ['interpreter', 'compiler'] as const) {
  test(`Linux fetches preserve distinct RV32 code regions on ${backend} across reset`, async () => {
    const ir = readFileSync(new URL(preset.simIrPath, root), 'utf8');
    const plan = readFileSync(new URL(preset.simIrPath.replace(/\.json$/, '.rhdp'), root));
    const module = new WebAssembly.Module(readFileSync(new URL(preset.simulators[backend].path, root)));
    const instance = new WebAssembly.Instance(module, createWasmImportObject());
    const sim = new WasmIrSimulator(instance, ir, backend, 14, plan);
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
}
