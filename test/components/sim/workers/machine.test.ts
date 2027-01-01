import test from 'node:test';
import { missingWorkspaceAsset } from '../../../fixtures/workspace_assets';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assemble } from '../../../../app/components/editor/assembler';
import { RUNNER_PRESETS } from '../../../../app/components/runner/config/presets';
import { createWasmImportObject } from '../../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../../app/components/sim/runtime/wasm_ir_simulator';
import { createMachine } from '../../../../app/components/sim/workers/machine';

import { counterIr as ir } from '../../../fixtures/counter_ir';

test('a worker-owned manual design stops at the exact clock edge and reports coherent values', async () => {
  const bytes = readFileSync(new URL('../../../../assets/pkg/ir_interpreter.wasm', import.meta.url));
  const sim = new WasmIrSimulator(new WebAssembly.Instance(new WebAssembly.Module(bytes)), ir);
  try {
    const machine = createMachine(sim, {
      preset: { id: 'generic' }, names: ['q','state','clk','unknown'], clocks: ['clk'], baseURL: 'https://example.test/'
    });
    const boot = await machine({ type: 'boot' });
    assert.ok(boot.metadata);
    assert.equal(boot.metadata.names.includes('unknown'), false);
    const index = boot.metadata.names.indexOf('q');
    assert.ok(index >= 0);
    let snapshots = 0;
    const readSignals = sim.peekSignals.bind(sim);
    sim.peekSignals = (names: string[], indices: number[]) => {
      snapshots++;
      return readSignals(names, indices);
    };
    const result = await machine({
      type: 'advance', count: 100, clock: 'clk', breakpoints: [{ name: 'q', value: 3n }]
    });
    assert.equal(result.execution?.cycles_run, 3);
    assert.deepEqual(result.execution?.hit, { signal: 'q', value: 3n });
    assert.equal(result.snapshot?.signals[index], 3);
    const next = await machine({ type: 'advance', count: 9, clock: 'clk' });
    assert.equal(snapshots, 2, 'one indexed signal snapshot per accepted batch');
    assert.equal(next.snapshot?.signals[index], 12);
    assert.equal(result.snapshot?.signals[index], 3);
    assert.equal(sim.peek('q'), 12);
  } finally { sim.destroy(); }
});

for (const [id, backend] of [['riscv', 'arcilator'], ['riscv_linux', 'verilator']] as const) {
  const preset = RUNNER_PRESETS[id];
  const skip = missingWorkspaceAsset(preset.simIrPath);
  test(`${id} ${backend} resets the UART transcript while preserving guest RAM`, { skip }, async t => {
    const read = (path: string) => readFileSync(new URL('../../../../' + path, import.meta.url));
    const module = new WebAssembly.Module(read(preset.simulators[backend].path));
    const instance = new WebAssembly.Instance(module, createWasmImportObject());
    const sim = new WasmIrSimulator(instance, read(preset.simIrPath).toString(), backend);
    t.after(() => sim.destroy());
    const machine = createMachine(sim, {
      preset: { ...preset, defaultBin: null, defaultAssets: [], defaultDisk: null },
      names: [], clocks: [], baseURL: 'https://example.test/'
    });
    await machine({ type: 'boot' });
    // Ordinary guest loads retain memory on reset. Editor installs use a separate cold boot.
    const { address, bytes } = assemble(id, "lui t0, 0x10000\nli t1, 'X'\nsb t1, 0(t0)\nspin: j spin");
    assert.ok((await machine({ type: 'load', offset: address, bytes, rom: false })).ok);
    assert.ok((await machine({ type: 'resetVector', address })).ok);
    for (const releaseCycles of [undefined, 10]) {
      const reset = await machine({ type: 'reset', releaseCycles });
      assert.deepEqual(reset.snapshot?.uart, { length: 0, bytes: new Uint8Array() });
      const run = await machine({ type: 'advance', count: 4, clock: null });
      assert.deepEqual(run.snapshot?.uart, { length: 1, bytes: Uint8Array.of(88) });
    }
  });
}

test('MOS 6502 resets to the loaded vector and leaves guest memory intact', {
  skip: missingWorkspaceAsset(RUNNER_PRESETS.mos6502.simIrPath)
}, async t => {
  const preset = RUNNER_PRESETS.mos6502;
  const read = (path: string) => readFileSync(new URL('../../../../' + path, import.meta.url));
  const module = new WebAssembly.Module(read(preset.simulators.verilator.path));
  const sim = new WasmIrSimulator(new WebAssembly.Instance(module, createWasmImportObject()),
    read(preset.simIrPath).toString(), 'verilator');
  t.after(() => sim.destroy());
  const machine = createMachine(sim, {
    preset: { ...preset, defaultBin: null }, names: ['reg_pc'], clocks: [], baseURL: 'https://example.test/'
  });
  await machine({ type: 'boot' });
  const bytes = Uint8Array.of(0xa9, 42, 0x8d, 0, 4, 0x4c, 5, 2);
  assert.ok((await machine({ type: 'load', offset: 0x200, bytes, rom: false })).ok);
  assert.ok((await machine({ type: 'load', offset: 0xfffc, bytes: Uint8Array.of(0, 2), rom: false })).ok);
  for (const releaseCycles of [undefined, 10]) {
    await machine({ type: 'reset', releaseCycles });
    assert.equal(sim.peek('reg_pc'), 0x200);
    await machine({ type: 'advance', count: 32, clock: null });
    assert.equal(sim.memory_read(0x400, 1)[0], 42);
  }
});
