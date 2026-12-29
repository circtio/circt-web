import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { GENERATED_RUNNER_PRESETS } from '../../app/components/runner/config/generated_presets';
import { createWasmImportObject } from '../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';
import { createMachine } from '../../app/components/sim/workers/machine';

const root = new URL(process.env.RHDL_TEST_DIST_ONLY === '1' ? '../../dist/' : '../../', import.meta.url);
const preset = { ...GENERATED_RUNNER_PRESETS.apple2, demo: 'keyboard', romPath: '' };

for (const [backend, binding] of Object.entries(preset.simulators)) {
  test(`Apple II PS/2 echo on ${backend} survives pause, stepping and reset mid-frame`, async () => {
    const ir = readFileSync(new URL(preset.simIrPath, root), 'utf8');
    const plan = readFileSync(new URL(preset.simIrPath.replace(/\.json$/, '.rhdp'), root));
    const module = new WebAssembly.Module(readFileSync(new URL(binding.path, root)));
    const instance = new WebAssembly.Instance(module, createWasmImportObject());
    const sim = new WasmIrSimulator(instance, ir, backend, 14, plan);
    const machine = createMachine(sim, { preset, baseURL: 'https://example.test/', names: [], clocks: [] });
    const advance = async (count: number, key?: number) => {
      const { execution } = await machine({ type: 'advance', clock: null, count, key });
      assert.ok(execution);
      assert.equal(execution.cycles_run, count);
      return execution;
    };
    const line = () => String.fromCharCode(...sim.memory_read(0x600, 4).map((v: number) => v & 127));

    try {
      await machine({ type: 'boot' });
      await advance(129);
      const { execution } = await machine({
        type: 'advance', clock: null, count: 64, key: 65, breakpoints: [{ name: 'ps2_clk', value: 0n }]
      });
      assert.equal(execution?.keyAccepted, true);
      assert.equal(execution?.cycles_run, 2);
      assert.equal(execution?.hit?.signal, 'ps2_clk');
      assert.ok(!execution?.inputSent);
      const queue = [33, 66, 50]; // !, B, 2
      let sent = 0;
      for (let i = 0; i < 350 && sent < 4; i++) {
        const step = await advance(1, queue[0]);
        if (step.keyAccepted) queue.shift();
        if (step.inputSent) sent++;
      }
      assert.equal(sent, 4);
      await advance(80);
      assert.equal(line(), 'A!B2');

      await advance(6, 67);
      await machine({ type: 'reset', releaseCycles: 10 });
      assert.ok((await advance(128, 68)).inputSent);
      assert.ok((await advance(128, 69)).inputSent);
      assert.equal(line().slice(0, 2), 'DE');
      assert.equal(sim.trace_enabled(), false);
    } finally {
      sim.destroy();
    }
  });
}
