import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { RUNNER_ORDER, RUNNER_PRESETS, startupRunnerId } from '../../../app/components/runner/config/presets';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { createMachine } from '../../../app/components/sim/workers/machine';
import { parseIrMeta } from '../../../app/core/lib/ir_meta_utils';

const load = (path: string) => readFileSync(new URL('../../../' + path, import.meta.url));

test('processor links select only known models', () => {
  for (const id of ['sparc_t1', 'sparc_t2', 'a2o', 'boom']) {
    assert.ok(RUNNER_ORDER.includes(id), id);
    const preset = RUNNER_PRESETS[id];
    assert.equal(startupRunnerId('?runner=' + id, 'apple2'), id);
    assert.deepEqual(Object.keys(preset.simulators), ['verilator']);
    assert.equal(preset.preferredBackend, 'verilator');
    assert.equal(preset.preferredTab, 'ioTab');
    assert.equal(preset.io.keyboard.enabled, false);
  }
  assert.equal(startupRunnerId('?runner=sparc-t2', 'apple2'), 'sparc_t2');
  assert.equal(startupRunnerId('?runner=../boom', 'apple2'), 'apple2');
});

test('processor worker preserves breakpoints, final edge, sampled waves and deterministic reset', async t => {
  const preset = RUNNER_PRESETS.boom;
  const ir = load(preset.simIrPath).toString();
  const pins = parseIrMeta(ir);
  const instance = new WebAssembly.Instance(new WebAssembly.Module(load(preset.simulators.verilator.path)),
    createWasmImportObject());
  const sim = new WasmIrSimulator(instance, ir, 'verilator');
  t.after(() => sim.destroy());
  const execute = createMachine(sim, { preset, names: pins.names, clocks: [], baseURL: '' });
  const { metadata, snapshot } = await execute({ type: 'boot' });
  assert.ok(metadata && snapshot);
  assert.equal(metadata.runner, 'processor');
  assert.deepEqual(metadata.names, pins.names);
  assert.equal(metadata.io.enabled, true);
  assert.ok(metadata.watches.every(name => pins.names.includes(name)));
  assert.equal((await execute({ type: 'write', address: 0x10020000, mapped: true, value: 7 })).ok, false);
  assert.equal((await execute({ type: 'load', offset: 0, rom: true, bytes: Uint8Array.of(0) })).ok, false);
  assert.equal((await execute({ type: 'resetVector', address: 0 })).ok, false);
  await execute({ type: 'trace', action: 'start' });
  const advance = { type: 'advance', count: 4000, clock: null } as const;
  const first = await execute({ ...advance, breakpoints: [{ name: 'pixels', value: 16n }] });
  assert.equal(first.execution?.hit?.signal, 'pixels');
  assert.equal(first.snapshot?.signals[pins.names.indexOf('pixels')], 16);
  assert.equal(first.execution?.finished, undefined);
  assert.ok(first.snapshot!.trace.changes > 0);
  const last = await execute(advance);
  assert.equal(last.execution?.finished, 'passed');
  assert.equal(first.execution!.cycles_run + last.execution!.cycles_run, 583);
  assert.equal((await execute(advance)).execution?.cycles_run, 0);
  const mailbox = await execute({ type: 'read', offset: 0x10020000, length: 8, mapped: true });
  assert.deepEqual(Array.from(mailbox.bytes!), [16, 0, 0, 0, 17, 0, 0, 0]);
  const reset = await execute({ type: 'reset' });
  assert.deepEqual(reset.snapshot?.signals, snapshot.signals);
  assert.equal((await execute(advance)).execution?.cycles_run, 583);
  const variant = await execute({ type: 'reset', variant: 0 });
  assert.equal(variant.snapshot?.processorVariant, 0);
  assert.equal(variant.snapshot?.signals[pins.names.indexOf('pattern')], 0x55555555);
  assert.equal((await execute(advance)).execution?.cycles_run, 461);
  await execute({ type: 'reset' });
  assert.equal((await execute(advance)).execution?.cycles_run, 461);
});
