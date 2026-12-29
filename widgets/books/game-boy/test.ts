// From circt-web run bun widgets/books/game-boy/test.ts
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import type { Sample } from '../../protocol';
import type { Values } from '../types';
import config from './config';
import { create } from './machine';

const order = ['reset', 'fetch', 'decrement', 'tile', 'handoff', 'pixels', 'blanking', 'devices', 'joypad', 'palette', 'frames'];
deepEqual(config.checkpoints.map(p => p.id), order);
const json = await Bun.file('widgets/models/gameboy.json').text();
const wasm = await WebAssembly.compile(await Bun.file('assets/pkg/gameboy_verilator.wasm').bytes() as Uint8Array<ArrayBuffer>);
const sim = new WasmIrSimulator(new WebAssembly.Instance(wasm, createWasmImportObject()),
  json, 'verilator', 14, await Bun.file('widgets/models/gameboy.rhdp').bytes());
try {
  const machine = await create(sim, json, async () => { throw new Error('External media requested'); });
  const control = (name: string, value: number) => machine.apply({ type: 'control', name, value });
  const seek = (dot: number) => control('seek', dot);
  const reset = () => machine.apply({ type: 'reset' });
  function check(sample: Sample, wanted: Values) {
    for (const [name, value] of Object.entries(wanted)) {
      equal(sample.pins[name], value, 'dot ' + sample.ticks + ' ' + name);
    }
    equal(sample.pixels?.length, 160 * 144);
    const trace = sample.trace!;
    equal(trace.length, Math.min(sample.ticks + 1, 64));
    for (const [i, row] of trace.entries()) {
      equal(row.ticks, sample.ticks - trace.length + 1 + i);
      ok(!row.pixels && !row.text && !row.trace);
    }
    deepEqual(trace.at(-1)?.pins, sample.pins);
  }
  const initial = machine.current();
  check(initial, { debug_pc: 0, boot_rom_do: 0x21, joystick: 0xff, frame: 0 });
  for (const test of [...config.checkpoints, ...config.tests]) {
    reset();
    for (const [name, value] of Object.entries(test.inputs ?? {})) control(name, value);
    const sample = seek(test.tick);
    equal(sample.ticks, test.tick);
    check(sample, test.expect);
    if ('probes' in test) for (const pin of test.probes) ok(Number.isInteger(sample.pins[pin]), pin);
  }
  reset();
  const before = seek(66_106);
  check(before, { joystick: 0xff, frame: 0 });
  check(machine.apply({ type: 'step' }), { joystick: 0xfe, frame: 1 });
  const read = seek(66_115);
  check(read, { debug_acc: 0xee, joystick: 0xfe });
  equal(read.trace!.find(s => s.ticks === 66_106)?.pins.joystick, 0xff);
  equal(read.trace!.find(s => s.ticks === 66_107)?.pins.joystick, 0xfe);
  const first = read.pixels!.slice();
  const second = seek(136_331);
  check(second, { joystick: 0xff, frame: 2, changed: 11_520, from_first: 11_520 });
  for (let i = 0; i < first.length; i++) {
    equal(first[i], (i & 1) ? 3 : 2);
    equal(second.pixels![i], (i & 1) ? 3 : 0);
  }
  deepEqual(read.pixels, first);
  const last = seek(config.limit + 10);
  equal(last.ticks, 206_555);
  equal(last.ended, true);
  check(last, { frame: 3, changed: 0, from_first: 11_520, debug_halt_n: 1 });
  deepEqual(machine.apply({ type: 'step' }), last);
  deepEqual(seek(66_106), before);
  deepEqual(seek(66_115), read);
  check(control('button', 16), { debug_acc: 0xef });
  check(control('row', 0x10), { debug_acc: 0xde });
  check(seek(136_331), { changed: 11_520 });
  check(control('palette', 0xe6), { changed: 0 });
  check(control('button', 0), { changed: 0 });
  check(control('tile', 0xaa), { firstShades: 0xeeee });
  deepEqual(reset(), initial);
  for (const [name, n] of [['program', -1], ['button', 3], ['row', 1], ['palette', 3.5], ['tile', 256], ['x', 77]] as const) {
    deepEqual(control(name, n), initial);
  }
  control('program', 1);
  check(seek(66_107), { debug_pc: 0x010e, debug_sp: 0xfffe, debug_halt_n: 0 });
  check(seek(66_127), { debug_pc: 0x40, debug_sp: 0xfffc });
  check(seek(66_199), { debug_pc: 0x10e, debug_sp: 0xfffe });
  const third = seek(206_555);
  check(third, { changed: 11_520, from_first: 0 });
  deepEqual(third.pixels, first);
  check(control('program', 0), { changed: 0, from_first: 11_520 });
  check(control('program', 1), { changed: 11_520, from_first: 0 });
  check(control('program', 2), { changed: 0, from_first: 11_520 });
  check(seek(4816), { debug_acc: 0xec, debug_b: 255, audio_l: 0x700, audio_r: 0 });
  check(control('timer', 0), { debug_acc: 0xe8 });
  check(control('route', 1), { audio_l: 0, audio_r: 0x700 });
  deepEqual(reset(), initial);
  console.log('Game Boy · 11 checkpoints, program variants, input edges and all pixels of three frames passed.');
} finally {
  sim.destroy();
}
