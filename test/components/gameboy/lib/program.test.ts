import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ProgramMap } from '../../../../app/components/editor/lib/program_map';
import { missingWorkspaceAsset } from '../../../fixtures/workspace_assets';
import { assemble, programTarget } from '../../../../app/components/editor/assembler';
import { GameBoySession } from '../../../../app/components/gameboy/lib/session';
import { debugGameBoy } from '../../../../app/components/gameboy/workers/debugger';
import { RUNNER_PRESETS } from '../../../../app/components/runner/config/presets';
import { createWasmImportObject } from '../../../../app/components/sim/controllers/runtime_controller';
import type { MachineProgram, SourceRun } from '../../../../app/components/sim/runtime/machine_protocol';
import { WasmIrSimulator } from '../../../../app/components/sim/runtime/wasm_ir_simulator';

const read = (path: string) => readFileSync(new URL('../../../../' + path, import.meta.url));
const preset = RUNNER_PRESETS.gameboy;
const skip = missingWorkspaceAsset(preset.simIrPath);

for (const backend of Object.keys(preset.simulators)) {
  test('Game Boy ' + backend + ' loads the SM83 sample, stops before a write, resumes and resets', { skip }, async t => {
    const ir = read(preset.simIrPath).toString();
    const model = JSON.parse(ir).rhdl_model;
    const binding = preset.simulators[backend];
    const instance = new WebAssembly.Instance(new WebAssembly.Module(read(binding.path)), createWasmImportObject());
    const sim = new WasmIrSimulator(instance, ir, backend, 14, model && read(model.path));
    // A custom program must use its own boot firmware even when a different
    // cartridge was selected first. This boot ROM would stall at address 0.
    const base = { boot: new Uint8Array(256).fill(0x76), cartridge: new Uint8Array(32768), checkpoints: null, ir };
    const session = await GameBoySession.create(sim, base, () => {});
    t.after(() => { session.dispose(); sim.destroy(); });
    const image = assemble('gameboy', programTarget('gameboy')!.sample);
    const { entry, address, bytes } = image;
    const program: MachineProgram = { id: 'gameboy', entry, address, bytes };
    assert.equal(await session.insertProgram(program), true);
    assert.equal(session.isProgram, true);
    assert.equal(session.isDefault, false);
    assert.equal(session.canResume, false);
    assert.equal(session.size, 32768);
    const row = image.symbols.row;
    const run = (source: SourceRun, dots = 2000) => debugGameBoy(sim, {
      type: 'advance', dots, breakpoints: [], joystick: 0xff, source
    }).execution!;
    const start = run({ addresses: [row] });
    assert.deepEqual(start.sourceHit, { core: 0, address: row });
    assert.ok(start.cycles_run > 0 && start.cycles_run < 2000);
    assert.equal(sim.peek('debug_pc'), row);
    assert.equal(sim.peek('debug_b'), 8);
    assert.equal(sim.peek('debug_l'), 0);
    const held = run({ addresses: [row] });
    assert.equal(held.cycles_run, 0);
    assert.deepEqual(held.sourceHit, start.sourceHit);
    const next = run({ addresses: [row], resume: true });
    assert.deepEqual(next.sourceHit, start.sourceHit);
    assert.equal(sim.peek('debug_b'), 7);
    assert.equal(sim.peek('debug_l'), 2);
    const step = run(new ProgramMap(image).stepTargets);
    assert.equal(step.sourceHit?.address, row + 1);
    assert.equal(sim.peek('debug_l'), 3);
    await assert.rejects(session.insertProgram({ ...program, address: 0x100, entry: 0x100 }), /fit/);
    assert.equal(sim.peek('debug_pc'), row + 1);
    assert.equal(session.isProgram, true);
    session.restart();
    assert.equal(session.startDots, 0);
    assert.equal(run({ addresses: [row] }).cycles_run, start.cycles_run);
    // The jump target is the requested entry, even when data precedes it.
    assert.equal(await session.insertProgram({ ...program, entry: entry + 1,
      bytes: new Uint8Array([0x76, ...bytes]) }), true);
    assert.equal(run({ addresses: [entry + 1] }).sourceHit?.address, entry + 1);

    // A source stop at the first opcode follows the homebrew boot and
    // cartridge jump. Resuming JR -2 should stop on each new execution.
    const loop = assemble('gameboy', 'nop\nnop\nspin: jr spin');
    assert.ok(await session.insertProgram({ ...program, bytes: loop.bytes }));
    const addresses = loop.rows.map(row => row.address);
    for (const dots of [512, 1]) {
      if (dots === 1) session.restart();
      const stops = [];
      let total = 0, resume = false;
      while (total < 120) {
        const result = run({ addresses, resume }, dots);
        assert.ok(result.cycles_run > 0);
        total += result.cycles_run;
        resume = !!result.sourceHit;
        if (result.sourceHit) stops.push([total, result.sourceHit.address]);
      }
      assert.deepEqual(stops, [[100, entry], [104, entry + 1], [108, entry + 2], [120, entry + 2]]);
    }
    await session.insert('local.gb', new Uint8Array(32768));
    assert.equal(session.isProgram, false);
    session.useDefault();
    assert.equal(session.isDefault, true);
    assert.equal(session.isProgram, false);
  });
}
