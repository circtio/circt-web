import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { initializeGameBoy } from '../../../../app/components/gameboy/lib/board';
import { captureState, restoreState } from '../../../../app/components/gameboy/lib/checkpoints';
import { createWasmImportObject } from '../../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../../app/components/sim/runtime/wasm_ir_simulator';

const read = (path: string) => readFileSync(new URL('../../../../' + path, import.meta.url));
const lanes = Array.from({ length: 16 }, (_, i) => i);
const powerOn = [
  0x84, 0x40, 0x43, 0xaa, 0x2d, 0x78, 0x92, 0x3c,
  0x60, 0x59, 0x59, 0xb0, 0x34, 0xb8, 0x2e, 0xda
];
const replacement = lanes.map(i => 0xa5 ^ (i * 0x11));

// Run entirely in boot firmware. Copy FF30..FF3F into HRAM, write the
// lanes out of order and copy them again. Each LDH uses the guest bus.
function firmware() {
  const copy = (base: number) => lanes.flatMap(i => [0xf0, 0x30 + i, 0xe0, base + i]);
  const writes = lanes.map(i => (7 * i + 1) % 16)
    .flatMap(i => [0x3e, replacement[i], 0xe0, 0x30 + i]);
  const boot = new Uint8Array(256);
  boot.set([...copy(0x80), ...writes, ...copy(0x90), 0x18, 0xfe]); // JR -2
  return boot;
}

function run(sim: WasmIrSimulator) {
  const states = [];
  // Include snapshots between writes to catch early or delayed stores.
  for (const dots of [401, 99, 207, 213, 1128]) {
    assert.equal(sim.runner_run_cycles(dots)?.cycles_run, dots);
    if (sim.backend.id === 'verilator') states.push(captureState(sim));
  }
  assert.deepEqual(lanes.map(i => sim.runner_read_zpram(i)), powerOn);
  assert.deepEqual(lanes.map(i => sim.runner_read_zpram(16 + i)), replacement);
  return states;
}

for (const backend of ['verilator', 'arcilator', 'compiler']) {
  test('Game Boy ' + backend + ' preserves wave RAM presets and byte enables', () => {
    const binary = backend === 'compiler' ? 'ir_compiler_gameboy' : 'gameboy_' + backend;
    const module = new WebAssembly.Module(read('assets/pkg/' + binary + '.wasm'));
    const instance = new WebAssembly.Instance(module, createWasmImportObject());
    const sim = new WasmIrSimulator(instance, read('widgets/models/gameboy.json').toString(),
      backend, 14, read('widgets/models/gameboy.rhdp'));
    try {
      initializeGameBoy(sim, firmware(), new Uint8Array(32768));
      if (backend === 'verilator') {
        const initial = captureState(sim);
        assert(sim.runner_set_gameboy_schedule(false));
        const reference = run(sim);
        restoreState(sim, initial);
        assert(sim.runner_set_gameboy_schedule(true));
        assert.deepEqual(run(sim), reference);
      } else {
        run(sim);
      }
    } finally {
      sim.destroy();
    }
  });
}
