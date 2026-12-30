import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { SparcBoard } from '../../../app/components/sparc64/board';
import { guest, sparcModel } from '../../../app/components/sparc64/model';
import { sparcPreset } from '../../../app/components/sparc64/preset';

test('both W1 cores expose executing PCs separate from speculative instruction fetches', t => {
  const read = (path: string) => readFileSync(new URL('../../../' + path, import.meta.url));
  const instance = new WebAssembly.Instance(new WebAssembly.Module(read(sparcModel.path)), createWasmImportObject());
  const sim = new WasmIrSimulator(instance, read(sparcPreset.simIrPath).toString(), 'verilator');
  t.after(() => sim.destroy());
  const board = new SparcBoard(sim);
  const seen: number[][] = [[], []];
  for (const id of [0, 1]) {
    assert.ok(sim.has_signal('core' + id + '_execute_valid'));
    assert.ok(sim.has_signal('core' + id + '_execute_pc_lo'));
  }
  for (let i = 0; i < 10000 && seen.some(list => list.length < 8); i++) {
    board.run(1);
    for (const id of [0, 1]) {
      const pc = sim.peek('core' + id + '_execute_pc_lo');
      if (sim.peek('core' + id + '_execute_valid') && pc >= guest.programBase &&
          pc < guest.programBase + guest.program.length) seen[id].push(pc);
    }
  }
  for (const list of seen) {
    assert.deepEqual(list.slice(0, 8), Array.from({ length: 8 }, (_, i) => guest.programBase + i * 4));
  }
});
