import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pipelinePreset } from '../../app/components/rv32_pipeline/preset';
import { parseIrMeta } from '../../app/core/lib/ir_meta_utils';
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
        const riscv = id === 'riscv' || id === 'riscv_linux';
        const base = 0x80000000;
        if (riscv) {
          // Load a known word from RAM and store it at the following address.
          // Leave enough NOPs for the final activity sample.
          const program = new DataView(new ArrayBuffer(264));
          program.setUint32(0, 0x800000b7, true);  // lui x1, 0x80000
          program.setUint32(4, 0x1000a103, true);  // lw x2, 256(x1)
          program.setUint32(8, 0x1020a223, true);  // sw x2, 260(x1)
          for (let offset = 12; offset < 256; offset += 4) program.setUint32(offset, 0x13, true);
          program.setUint32(256, 0x127abcf0, true);
          assert.ok(sim.runner_load_memory(new Uint8Array(program.buffer), base));
          assert.ok(sim.runner_set_reset_vector(base));
          sim.reset();
        }
        const initial = sim.revision;
        const sampler = new ActivitySampler(id, sim);
        sampler.sample(0);
        assert.equal(sim.revision, initial);
        if (riscv) {
          sim.runner_run_cycles(1);
          const read = sampler.sample(1);
          assert.equal(read.operation, 'read');
          assert.equal(read.address, base + 256);
          assert.equal(read.data, backend === 'arcilator' ? null : 0x127abcf0);
          sim.runner_run_cycles(1);
          const write = sampler.sample(2);
          assert.equal(write.operation, 'write');
          assert.equal(write.address, base + 260);
          assert.equal(write.data, 0x127abcf0);
        }
        const batch = sim.runner_run_cycles(riscv ? 18 : 20);
        assert.ok(batch && batch.cycles_run > 0);
        const revision = sim.revision;
        const view = sampler.sample(batch.cycles_run + (riscv ? 2 : 0), batch);
        if (riscv) assert.deepEqual([...sim.runner_read_memory(base + 260, 4)], [0xf0, 0xbc, 0x7a, 0x12]);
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

// These five adapters export the flattened CIRCT net and register names.
// A missing index would otherwise look like a perpetually idle scope.
for (const preset of [GENERATED_RUNNER_PRESETS.cpu, GENERATED_RUNNER_PRESETS.mos6502,
  GENERATED_RUNNER_PRESETS.apple2, GENERATED_RUNNER_PRESETS.riscv, pipelinePreset]) {
  test(`Verilator exposes every one-word activity probe in ${preset.id} at its declared width`, () => {
    const ir = readFileSync(new URL(preset.simIrPath, root), 'utf8');
    const { names, widths } = parseIrMeta(ir);
    const plan = readFileSync(new URL(JSON.parse(ir).rhdl_model.path, root));
    const wasm = readFileSync(new URL(preset.simulators.verilator.path, root));
    const instance = new WebAssembly.Instance(new WebAssembly.Module(wasm), createWasmImportObject());
    const sim = new WasmIrSimulator(instance, ir, 'verilator', 14, plan);
    try {
      const slots = new Set<number>();
      for (const name of names) {
        const bits = widths.get(name)!;
        if (bits > 32) continue;
        const index = sim.get_signal_idx(name);
        assert.ok(index >= 0 && !slots.has(index), name + ' must have a unique slot');
        assert.equal(sim.signal_width(name), bits, name);
        slots.add(index);
      }
      assert.equal(slots.size, sim.signal_count());
      assert.ok(slots.size > sim.input_names().length + sim.output_names().length);
    } finally {
      sim.destroy();
    }
  });
}
