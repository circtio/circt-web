import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ActivitySampler } from '../../app/components/overview/lib/activity';
import { GENERATED_RUNNER_PRESETS } from '../../app/components/runner/config/generated_presets';
import { createWasmImportObject } from '../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';

const root = new URL(process.env.RHDL_TEST_DIST_ONLY === '1' ? '../../dist/' : '../../', import.meta.url);
const pins: Record<keyof typeof GENERATED_RUNNER_PRESETS, [string, string]> = {
  cpu: ['pc_out', 'mem_addr'],
  mos6502: ['reg_pc', 'addr'],
  apple2: ['pc_debug', 'ram_addr'],
  gameboy: ['debug_pc', 'ext_bus_addr'],
  riscv: ['debug_pc', 'data_addr'],
  riscv_linux: ['debug_pc', 'data_addr']
};

// The generated descriptors and their matching plans suffice. No operating
// system, cartridge, boot ROM or user memory image is needed to check the pins.
for (const id of Object.keys(pins) as (keyof typeof pins)[]) {
  const { simIrPath, simulators } = GENERATED_RUNNER_PRESETS[id];
  const [pc, address] = pins[id];
  for (const [backend, binding] of Object.entries(simulators)) {
    test(`live activity follows ${id} on ${backend} without touching the machine`, () => {
      const ir = readFileSync(new URL(simIrPath, root), 'utf8');
      const plan = readFileSync(new URL(simIrPath.replace(/\.json$/, '.rhdp'), root));
      const module = new WebAssembly.Module(readFileSync(new URL(binding.path, root)));
      const instance = new WebAssembly.Instance(module, createWasmImportObject());
      const sim = new WasmIrSimulator(instance, ir, backend, 14, plan);
      try {
        // Zero-filled memory traps at address zero on the RTL RISC-V cores.
        // A short sequence of NOPs gives all four backends a moving PC.
        if (id === 'riscv' || id === 'riscv_linux') {
          const nops = Uint8Array.from({ length: 128 }, (_, i) => i % 4 === 0 ? 0x13 : 0);
          assert.ok(sim.runner_load_memory(nops, 0));
          assert.ok(sim.runner_set_reset_vector(0));
          sim.reset();
        }
        const initial = sim.revision;
        const sampler = new ActivitySampler(id, sim);
        sampler.sample(0);
        assert.equal(sim.revision, initial);
        const batch = sim.runner_run_cycles(20);
        assert.ok(batch && batch.cycles_run > 0);
        const revision = sim.revision;
        const view = sampler.sample(batch.cycles_run, batch);
        const high = id === 'gameboy' ? sim.peek('ext_bus_a15') << 15 : 0;
        assert.equal(view.cpu.value, sim.peek(pc) >>> 0);
        assert.equal(view.address, (high | sim.peek(address)) >>> 0);
        assert.ok(view.cpu.level > 0 || view.memory.level > 0);
        assert.equal(sim.revision, revision);
        assert.equal(sim.trace_enabled(), false);
        assert.equal(sim.trace_change_count(), 0);
      } finally {
        sim.destroy();
      }
    });
  }
}
