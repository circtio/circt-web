import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ao486Preset, ao486CpuPreset } from '../../../app/components/ao486/preset';
import { startRealMode } from '../../../app/components/ao486/program';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';

const read = (path: string) => readFileSync(new URL(path, new URL('../../../', import.meta.url)));
for (const preset of [ao486Preset, ao486CpuPreset]) {
  test(preset.id + ' loads an editor program at cold reset and executes a real VGA store', t => {
    const instance = new WebAssembly.Instance(new WebAssembly.Module(read(preset.simulators.verilator.path)),
      createWasmImportObject());
    const sim = new WasmIrSimulator(instance, read(preset.simIrPath).toString(), 'verilator');
    t.after(() => sim.destroy());
    // mov ax,0xb800 / mov es,ax / xor di,di / mov ax,0x3741 / stosw / jmp $-1
    const bytes = Uint8Array.of(0xb8, 0, 0xb8, 0x8e, 0xc0, 0x31, 0xff, 0xb8, 0x41, 0x37, 0xab, 0xeb, 0xfd);
    const task = { address: 0x20100, entry: 0x20100, bytes };
    const start = () => startRealMode(sim, preset.id === 'ao486', task);
    const board = start();
    assert.deepEqual(board.read(task.address, bytes.length), bytes);
    assert.deepEqual([...board.screen().slice(0, 2)], [0, 0]);
    if (preset.id === 'ao486_cpu') {
      assert.equal(typeof sim.instance.exports.ao486_program_pc, 'function');
      for (let i = 0; i < 1200; i++) {
        board.run(1);
        if (sim.instance.exports.ao486_program_pc(sim.ctx) === task.entry) break;
      }
      assert.equal(sim.instance.exports.ao486_program_pc(sim.ctx), task.entry);
    }
    board.run(4096);
    assert.deepEqual([...board.screen().slice(0, 2)], [0x41, 0x37]);
    if (preset.id === 'ao486') {
      assert.ok(sim.peek('vga_writes') > 0);
      const copy = sim.instance.exports.ao486_load_program;
      assert.equal(sim.withAllocatedBytes(bytes, (ptr: number) => copy(sim.ctx, task.address, ptr, bytes.length)), 0,
        'a running HDL cache cannot be bypassed');
    }
    const again = start();
    assert.deepEqual([...again.screen().slice(0, 2)], [0, 0]);
    assert.throws(() => startRealMode(sim, preset.id === 'ao486', { ...task, address: 0xffff0 }), /range|segment/i);
  });
}
