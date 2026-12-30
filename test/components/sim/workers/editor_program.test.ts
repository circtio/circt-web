import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ProgramMap } from '../../../../app/components/editor/lib/program_map';
import { missingWorkspaceAsset } from '../../../fixtures/workspace_assets';
import { programTarget, assemble, type ProgramImage } from '../../../../app/components/editor/assembler';
import { RUNNER_PRESETS } from '../../../../app/components/runner/config/presets';
import { createWasmImportObject } from '../../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../../app/components/sim/runtime/wasm_ir_simulator';
import { createMachine } from '../../../../app/components/sim/workers/machine';
import { parseIrMeta } from '../../../../app/core/lib/ir_meta_utils';

const baseURL = new URL('../../../../', import.meta.url).href;
const read = (path: string) => readFileSync(new URL(path, baseURL));
const media = { boot0: new Uint8Array(65536), boot1: new Uint8Array(32768), disk: new Uint8Array(1474560) };

// The opcode following STA must see the stored value. Neighboring identical
// opcodes and a jump to itself also rule out PC/opcode change detection.
async function checkOpcodeStops(id: string, execute: ReturnType<typeof createMachine>) {
  const source = id === 'cpu' ? 'nop\nnop\nldi 42\nsta 2' : 'nop\nnop\nlda #42\nsta $10';
  const origin = id === 'apple2' ? 'org $0000\n' : '';
  const image = assemble(id, origin + source + '\nspin: jmp spin');
  const { address, entry, bytes } = image;
  const addresses = image.rows.map(row => row.address);
  const expected = id === 'cpu' ? [1, 4, 7, 11, 14, 19]
    : id === 'mos6502' ? [0, 3, 6, 10, 14, 19] : [3, 5, 7, 9, 12, 15];
  const load = await execute({ type: 'program', program: { id, address, entry, bytes } });
  assert.ok(load.ok, load.error);
  for (const count of [512, 1]) {
    if (count === 1) await execute({ type: 'reset' });
    let cycle = 0;
    for (const [index, target] of [...addresses, image.symbols.spin].entries()) {
      let resume = index > 0;
      for (;;) {
        const { execution } = await execute({ type: 'advance', count, clock: null, source: { addresses, resume } });
        assert.ok(execution);
        cycle += execution.cycles_run;
        if (execution.sourceHit) {
          assert.equal(execution.sourceHit.address, target);
          assert.equal(cycle, expected[index]);
          break;
        }
        assert.ok(execution.cycles_run > 0 && cycle < expected[index], 'missed opcode boundary');
        resume = false;
      }
      const { bytes: cell } = await execute({ type: 'read', offset: id === 'cpu' ? 2 : 0x10, length: 1, mapped: true });
      assert.equal(cell![0], target === image.symbols.spin ? 42 : 0);
    }
    const step = await execute({
      type: 'advance', clock: null, count: 512, source: new ProgramMap(image).stepTargets
    });
    assert.equal(step.execution?.sourceHit?.address, image.symbols.spin);
    assert.equal(step.execution?.cycles_run, expected[5] - expected[4]);
  }
}

async function checkEntryStops(image: ProgramImage, execute: ReturnType<typeof createMachine>, sim: WasmIrSimulator) {
  await execute({ type: 'reset' });
  // Include MOV AH, CLD and LODSB, which can retire on consecutive AO486 clocks.
  // Both W1 cores must hit the same entry sequence on their own execute pulses.
  const addresses = image.rows.slice(0, 7).map(row => row.address);
  assert.equal(addresses[0], image.entry);
  const dual = image.target.id === 'sparc64';
  let resume = false;
  for (const core of dual ? [0, 1] : [0]) {
    for (const address of addresses) {
      const { execution, snapshot } = await execute({
        type: 'advance', clock: null, count: 4096, source: { addresses, resume }
      });
      assert.deepEqual(execution?.sourceHit, { address, core });
      assert.equal(snapshot?.programPCs?.[core], address);
      assert.equal(sim.peek(dual ? `core${core}_execute_valid` : 'trace_wr_finished'), 1);
      resume = true;
    }
  }
}

async function checkStripes(execute: ReturnType<typeof createMachine>) {
  const end = await execute({ type: 'advance', clock: null, count: 24000 });
  assert.equal(end.execution?.finished, 'passed');
  const readRam = async (offset: number, length: number) => {
    const { bytes } = await execute({ type: 'read', offset, length, mapped: true });
    assert.ok(bytes);
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  };
  const mailbox = await readRam(0x1000, 128);
  assert.equal(mailbox.getBigUint64(8), 128n);
  for (const core of [0, 1]) {
    const slot = 0x40 + core * 32;
    assert.equal((mailbox.getBigUint64(slot) >> 8n) & 0x3fn, BigInt(core * 4), 'ASR26 strand');
    assert.equal(mailbox.getBigUint64(slot + 8), 64n, 'rows written');
    assert.equal(mailbox.getBigUint64(slot + 24), 64n, 'rows committed');
  }
  // stripes.s writes alternating 32-byte rows. Each core shifts its own
  // mask once per row and stores it in the first and third 64-bit lanes.
  const frame = await readRam(0x2000, 4096);
  for (let row = 0; row < 128; row++) {
    const mask = 0xffff_ffff_ffff_ffffn >> BigInt(row >> 1);
    const lanes = [0, 8, 16, 24].map(offset => frame.getBigUint64(row * 32 + offset));
    assert.deepEqual(lanes, [mask, 0n, mask, 0n], `stripes.s row ${row}`);
  }
}

for (const id of ['cpu', 'mos6502', 'apple2', 'riscv', 'riscv_linux', 'riscv_pipeline', 'sparc64', 'ao486', 'ao486_cpu']) {
  const preset = RUNNER_PRESETS[id];
  const skip = missingWorkspaceAsset(preset.simIrPath);
  for (const backend of Object.keys(preset.simulators)) {
    test(id + ' ' + backend + ' loads source bytes, breaks on a loop, resumes and resets', { timeout: 30_000, skip }, async t => {
      const ir = read(preset.simIrPath).toString();
      const { names, clockCandidates } = parseIrMeta(ir);
      const model = JSON.parse(ir).rhdl_model;
      const binding = preset.simulators[backend];
      const module = new WebAssembly.Module(read(binding.path));
      const plan = model && read(model.path);
      const create = () => new WasmIrSimulator(new WebAssembly.Instance(module, createWasmImportObject()), ir, backend, 14, plan);
      let sim = create();
      t.after(() => sim.destroy());
      const execute = createMachine(sim, {
        preset: { ...preset, defaultAssets: [], defaultBin: null, defaultDisk: null,
          defaultSrcmap: null, romPath: undefined },
        names, clocks: clockCandidates, baseURL, pcMedia: media
      }, () => sim = create());
      const { metadata } = await execute({ type: 'boot' });
      assert.ok(metadata?.io.enabled);
      const image = assemble(id, programTarget(id)!.sample);
      const { address, bytes, entry } = image;
      const load = await execute({ type: 'program', program: { id, address, entry, bytes } });
      assert.ok(load.ok, load.error);
      const region = await execute({ type: 'read', offset: address, length: bytes.length, mapped: true });
      assert.deepEqual(region.bytes, bytes);
      const loop = Object.entries(image.symbols).find(([label]) => ['digit', 'row', 'write'].includes(label))!;
      const destination = image.target.base + loop[1];
      const run = (resume = false) => execute({
        type: 'advance', clock: null, count: 10000, source: { addresses: [destination], resume }
      });
      const first = (await run()).execution!;
      assert.equal(first.sourceHit?.address, destination);
      assert.ok(first.cycles_run < 10000);
      const second = (await run(true)).execution!;
      assert.equal(second.sourceHit?.address, destination);
      assert.ok(second.cycles_run >= 2 && second.cycles_run < 10000, 'must leave the stop before re-entering');
      if (id === 'ao486' || id === 'ao486_cpu') {
        // The HDL VGA bus can deliver the attribute one clock after
        // the character byte, even while the CPU is back at LODSB.
        await execute({ type: 'advance', clock: null, count: 2 });
        const text = await execute({ type: 'screen', offset: 0, length: 2, mapped: true });
        assert.deepEqual([...text.bytes!.slice(0, 2)], [72, 11]);
      } else if (id === 'sparc64') {
        // Core 0 reaches row twice before core 1 gets there. Resume must
        // still stop for core 1 at the very same source address.
        assert.equal(first.sourceHit?.core, 0);
        assert.equal(second.sourceHit?.core, 0);
        assert.deepEqual((await run(true)).execution?.sourceHit, { address: destination, core: 1 });
        await checkStripes(execute);
      } else if (id === 'mos6502' || id === 'apple2') {
        assert.equal((await execute({ type: 'read', offset: 0x400, length: 1, mapped: true })).bytes![0], 0xc8);
      } else if (id === 'cpu') {
        assert.equal((await execute({ type: 'read', offset: 0x800, length: 1, mapped: true })).bytes![0], 48);
      } else if (id.startsWith('riscv')) {
        assert.equal(sim.runner_riscv_uart_tx_bytes(0, 1)[0], 72);
        // Clear the stop, then let the worker batch clocks normally. At
        // cycle 128 the five-stage core has just redirected a taken branch.
        const remaining = 128 - first.cycles_run - second.cycles_run;
        const end = await execute({ type: 'advance', clock: null, count: remaining });
        assert.equal(new TextDecoder().decode(end.snapshot?.uart?.bytes), 'Hello, CIRCT!\r\n');
        assert.deepEqual(end.snapshot?.programPCs, [image.symbols.done]);
        assert.deepEqual(load.snapshot?.programPCs, [entry]);
        if (id === 'riscv_pipeline') {
          // The target enters decode at cycle 129. It must not trigger
          // a breakpoint until it reaches a valid execute stage at 130.
          const decoded = await execute({
            type: 'advance', clock: null, count: 1, source: { addresses: [image.symbols.done] }
          });
          assert.deepEqual(decoded.snapshot?.programPCs, [image.symbols.done]);
          assert.equal(decoded.execution?.sourceHit, undefined);
          const executing = await execute({
            type: 'advance', clock: null, count: 2, source: { addresses: [image.symbols.done] }
          });
          assert.equal(executing.execution?.cycles_run, 1);
          assert.equal(executing.execution?.sourceHit?.address, image.symbols.done);
        }
      }
      await execute({ type: 'reset' });
      const again = (await run()).execution!;
      assert.equal(again.sourceHit?.address, destination);
      assert.equal(again.cycles_run, first.cycles_run);
      const invalid = await execute({ type: 'program', program: { id, address: -1, entry, bytes } });
      assert.equal(invalid.ok, false);
      assert.equal((await run(true)).execution!.sourceHit?.address, destination);
      if (id === 'cpu' || id === 'mos6502' || id === 'apple2') await checkOpcodeStops(id, execute);
      if (id === 'ao486' || id === 'ao486_cpu' || id === 'sparc64') await checkEntryStops(image, execute, sim);
      if (id.startsWith('riscv')) {
        // Start a different source file with a non-default origin and
        // data before the entry point. Old serial input must not reach it.
        const echo = assemble(id, `.org 0x80001000
          .word 0x1234
          lui t0, 0x10000
        poll:
          lbu t1, 5(t0)
          andi t1, t1, 1
          beqz t1, poll
          lbu t2, 0(t0)
          sb t2, 0(t0)
          j poll`);
        // Keep using the slot negotiated at boot across board replacements.
        const pcSlot = metadata.names.indexOf('debug_pc');
        await execute({ type: 'trace', action: 'start' });
        for (const key of ['X', 'Y']) {
          await execute({ type: 'input', bytes: Uint8Array.of(65) });
          const fresh = key === 'X'
            ? await execute({ type: 'program', program: { id, address: echo.address, entry: echo.entry, bytes: echo.bytes } })
            : await execute({ type: 'reset' });
          assert.deepEqual(fresh.snapshot?.programPCs, [0x80001004]);
          assert.equal(fresh.snapshot?.signals[pcSlot], echo.entry);
          assert.ok(fresh.snapshot?.trace.enabled);
          assert.equal(fresh.snapshot?.uart?.length, 0);
          await execute({ type: 'input', bytes: Uint8Array.of(key.charCodeAt(0)) });
          const result = await execute({ type: 'advance', clock: null, count: 64 });
          assert.ok(result.snapshot && result.snapshot.trace.changes > 0);
          assert.equal(new TextDecoder().decode(result.snapshot?.uart?.bytes), key);
        }
      }
    });
  }
}
