import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildComponentModel } from '../../../app/components/explorer/lib/model_utils';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { verifyDigest } from '../../../app/components/sim/runtime/execution_plan';
import type { Snapshot } from '../../../app/components/sim/runtime/machine_protocol';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { createMachine } from '../../../app/components/sim/workers/machine';
import { FLAGS } from '../../../app/components/sparc64/board';
import { guest, sparcModel } from '../../../app/components/sparc64/model';
import { sparcPreset } from '../../../app/components/sparc64/preset';
import { decodeSparcScreen } from '../../../app/components/sparc64/screen';
import { parseIrMeta } from '../../../app/core/lib/ir_meta_utils';

const load = (path: string) => readFileSync(new URL('../../../' + path, import.meta.url));
const ir = load(sparcPreset.simIrPath).toString();
const pins = parseIrMeta(ir);

test('W1 hierarchy shows both cores and binds the Wishbone bridge to sampled top-level pins', () => {
  const hierarchy = parseIrMeta(load(sparcPreset.explorerIrPath).toString());
  const model = buildComponentModel({ ...hierarchy, liveSignalNames: pins.names });
  const top = model.nodes.get(model.rootId!)!;
  assert.equal(top.name, 's1_top');
  const children = new Map(top.children.map(id => {
    const node = model.nodes.get(id)!;
    return [node.name, node];
  }));
  assert.ok(children.has('sparc_0') && children.has('sparc_1'));
  const bridge = children.get('os2wb_inst')!;
  const pin = (name: string) => bridge.signals.find(signal => signal.name === name)!.liveName;
  assert.equal(pin('clk'), 'sys_clock_i');
  assert.equal(pin('wb_ack'), 'wbm_ack_i');
  assert.equal(pin('wb_cycle'), 'wbm_cycle_o');
  assert.equal(pin('wb_we'), 'wbm_we_o');
  assert.equal(pin('wb_sel'), 'wbm_sel_o');
  for (const { name, width, liveName } of top.signals) {
    if (width === 64) {
      assert.equal(liveName, null);
      assert.equal(pins.widths.get(name + '_hi'), 32);
      assert.equal(pins.widths.get(name + '_lo'), 32);
    } else {
      assert.equal(liveName, name);
      assert.equal(pins.widths.get(name), width);
    }
  }
});

test('W1 executes both reductions, stops at the status store and cold boots again', { timeout: 20000 }, async t => {
  const wasm = load(sparcModel.path);
  verifyDigest(wasm, sparcModel.sha256, 'SPARC64 model');
  verifyDigest(new TextEncoder().encode(JSON.stringify(pins.ir)), sparcModel.pins, 'SPARC64 pins');
  verifyDigest(load(sparcPreset.explorerIrPath), sparcModel.hierarchy, 'SPARC64 hierarchy');
  verifyDigest(load('assets/sparc64/provenance.json'), sparcModel.provenance, 'SPARC64 provenance');
  const instance = new WebAssembly.Instance(new WebAssembly.Module(wasm), createWasmImportObject());
  const sim = new WasmIrSimulator(instance, ir, 'verilator');
  t.after(() => sim.destroy());
  const execute = createMachine(sim, {
    preset: sparcPreset, names: pins.names, clocks: pins.clockCandidates, baseURL: '',
    traceEnabled: sparcPreset.traceEnabledOnLoad
  });
  const { metadata, snapshot: initial } = await execute({ type: 'boot' });
  assert.ok(metadata && initial);
  assert.equal(metadata.runner, 'sparc64');
  assert.deepEqual(metadata.names, pins.names);
  assert.deepEqual(metadata.watches, sparcPreset.io.watchSignals);
  assert.equal(initial.trace.enabled, false);
  const sample = (snapshot: Snapshot, expected: Record<string, number>) => {
    for (const [name, value] of Object.entries(expected)) {
      assert.equal(snapshot.signals[pins.names.indexOf(name)], value, name);
    }
  };
  const run = (count: number) => execute({ type: 'advance', count, clock: pins.clockCandidates[0] ?? null });
  const mailbox = { mapped: true, offset: guest.mailboxBase, length: guest.mailboxSize };
  const readMailbox = async () => (await execute({ type: 'read', ...mailbox })).bytes!;
  const screen = async (cycles: number) => {
    const { bytes } = await execute({ type: 'screen', ...mailbox });
    assert.ok(bytes);
    assert.equal(new DataView(bytes.buffer, bytes.byteOffset + FLAGS).getUint32(8, true), cycles);
    const progress = decodeSparcScreen(bytes);
    assert.ok(progress);
    return progress;
  };
  const cold = await screen(0);
  sample(initial, { wb_count: 0, wb_faults: 0, input_reads: 0, mailbox_writes: 0, mailbox_status: 0, mailbox_result: 0 });
  assert.equal(cold.status, 'pending');
  assert.deepEqual(cold.cores.map(core => core.inputs), [[2n, 3n, 5n, 7n], [11n, 13n, 17n, 19n]]);

  const middle = await run(2048);
  assert.equal(middle.execution?.cycles_run, 2048);
  assert.equal(middle.execution?.finished, undefined);
  sample(middle.snapshot!, {
    core0_pc_lo: 0x100a4, core1_pc_lo: 0x10094, wb_count: 439, wb_cpu: 1,
    wb_faults: 0, input_reads: 0x3f, mailbox_writes: 0x1300
  });
  // A host write must never change the operand shown for an acknowledged read.
  const address = guest.inputBase + 7;
  assert.equal((await execute({ type: 'write', address, mapped: true, value: 9 })).ok, false);
  assert.equal((await execute({ type: 'load', offset: address, rom: false, bytes: Uint8Array.of(9) })).ok, false);
  const working = await screen(2048);
  assert.deepEqual(working.cores.map(core => [core.strand, core.count, core.sum, core.partial]),
    [[0, 4, 87n, 87n], [4, 2, 290n, null]]);
  assert.equal(working.result, null);

  // Both reductions are visible before core zero certifies the answer.
  const before = await run(3662 - 2048);
  assert.equal(before.execution?.finished, undefined);
  sample(before.snapshot!, { mailbox_status: 0, mailbox_result: 1027 });
  assert.equal((await screen(3662)).status, 'pending');
  const last = await run(guest.maxCycles);
  assert.equal(last.execution?.cycles_run, 1);
  assert.equal(last.execution?.finished, 'passed');
  sample(last.snapshot!, {
    wb_count: 835, wb_faults: 0, input_reads: 0xff, mailbox_writes: 0x7703,
    wb_addr_lo: guest.mailboxBase, wb_cpu: 0, wb_we: 1, mailbox_status: 1, mailbox_result: 1027
  });
  const done = await screen(3663);
  assert.equal(done.status, 'passed');
  assert.equal(done.result, 1027n);
  assert.deepEqual(done.cores.map(core => [core.partial, core.reduction]), [[87n, 1027n], [940n, 1027n]]);
  const bytes = await readMailbox();
  const memory = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.deepEqual([0, 8, 0x48, 0x50, 0x68, 0x70].map(offset => memory.getBigUint64(offset, false)),
    [1n, 1027n, 87n, 1027n, 940n, 1027n]);

  const reset = await execute({ type: 'reset', releaseCycles: 1 });
  assert.deepEqual(reset.snapshot?.signals, initial.signals);
  assert.deepEqual(await readMailbox(), new Uint8Array(guest.mailboxSize));
  assert.deepEqual(await screen(0), cold);
  const replay = await run(guest.maxCycles);
  assert.equal(replay.execution?.cycles_run, 3663);
  assert.equal(replay.execution?.finished, 'passed');
  assert.deepEqual(replay.snapshot?.signals, last.snapshot?.signals);
  assert.deepEqual(await screen(3663), done);
});
