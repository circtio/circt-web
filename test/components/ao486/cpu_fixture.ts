import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { Ao486Pc, pcCounters } from '../../../app/components/ao486/pc';
import { ao486CpuPreset } from '../../../app/components/ao486/preset';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { webRoot } from '../../../tools/paths';

const { simIrPath, simulators: { verilator } } = ao486CpuPreset;
const pins = readFileSync(join(webRoot, simIrPath), 'utf8');
const mod = new WebAssembly.Module(readFileSync(join(webRoot, verilator.path)));

// Jump from the reset vector into a small real-mode program in RAM. Use the
// same module, firmware setup and CPU host as the browser worker.
export function board(t: TestContext, disk = new Uint8Array(1474560), autoStartupKey = true) {
  const sim = new WasmIrSimulator(new WebAssembly.Instance(mod, createWasmImportObject()), pins, 'verilator');
  t.after(() => sim.destroy());
  const boot0 = new Uint8Array(65536);
  // Include a valid all-ones word in the first instruction cache line.
  boot0.fill(0xff, 0xffe0, 0xffe4);
  boot0.set([0xea, 0, 0x20, 0, 0], 0xfff0);
  const pc = new Ao486Pc(sim, { boot0, boot1: new Uint8Array(32768), disk }, autoStartupKey);
  function load(code: number[]) {
    // CLI, then store an end marker before HLT. Reset sets DS and ES to zero.
    const program = Uint8Array.of(0xfa, ...code, 0xc6, 6, 0x00, 0x70, 0x5a, 0xf4);
    assert.ok(program.length < 0x5000);
    assert.equal(pc.write(0x2000, program), true);
  }
  function run(code: number[], clocks = 4096) {
    load(code);
    pc.run(clocks);
    assert.equal(pc.ram[0x7000], 0x5a, 'program did not finish');
  }
  function counter(name: string) {
    assert.ok(pcCounters.includes(name), name);
    return pc.counters()[pcCounters.indexOf(name)];
  }
  return { sim, pc, load, run, counter };
}

export function word(value: number) { return [value & 255, value >>> 8 & 255]; }

// MOV DX,port / MOV AX,value / OUT DX,AL or AX.
export function out(port: number, value: number, bytes: 1 | 2 = 1) {
  return [0xba, ...word(port), 0xb8, ...word(value), bytes === 1 ? 0xee : 0xef];
}

// IN AL or AX,DX and save to RAM for the test to inspect.
export function input(port: number, dest: number, bytes: 1 | 2 = 1) {
  return [0xba, ...word(port), bytes === 1 ? 0xec : 0xed, bytes === 1 ? 0xa2 : 0xa3, ...word(dest)];
}
