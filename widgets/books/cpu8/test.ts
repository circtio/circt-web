// Run from the circt-web package with bun widgets/books/cpu8/test.ts.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { describeLocalPlan } from '../../../app/components/sim/runtime/execution_plan';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import type { Book, Values } from '../types';
import type { Sample } from '../../protocol';
import { create } from './machine';
import config from './config';
import image from './image.json';

const book: Book = config;
const plan = await Bun.file('widgets/models/cpu.rhdp').bytes();
const wasm = await WebAssembly.compile(await Bun.file('assets/pkg/ir_interpreter.wasm').bytes() as Uint8Array<ArrayBuffer>);
const sim = new WasmIrSimulator(new WebAssembly.Instance(wasm, createWasmImportObject()),
  describeLocalPlan(plan), 'interpreter', 14, plan);
try {
  const machine = create(sim);
  const control = (name: string, value: number) => machine.apply({ type: 'control', name, value });
  const seek = (clock: number) => control('seek', clock);
  const reset = () => machine.apply({ type: 'reset' });
  const memory = (address: number) => sim.runner_read_memory(address, 1)[0];
  function check(sample: Sample, expected: Values) {
    for (const [key, value] of Object.entries(expected)) {
      equal(sample.pins[key], value, 'clock ' + sample.ticks + ' ' + key);
    }
    const trace = sample.trace!;
    equal(trace.length, Math.min(sample.ticks + 1, 64));
    trace.forEach(({ ticks, trace: inner, text, pixels }, i) => {
      equal(ticks, sample.ticks - trace.length + i + 1);
      ok(!inner && !text && !pixels);
    });
    deepEqual(trace.at(-1)?.pins, sample.pins);
  }

  const initial = machine.current();
  equal(initial.ticks, 0);
  check(initial, { data: 0xfd, check_byte: 3, cell: 810, pc_out: 0x20, program: 0, halted: 0 });
  equal(book.checkpoints.length, 8);
  for (const point of [...book.checkpoints, ...book.tests]) {
    reset();
    for (const [pin, value] of Object.entries(point.inputs ?? {})) control(pin, value);
    const current = seek(point.tick);
    check(current, point.expect);
    equal(current.ticks, point.tick);
    if ('probes' in point) for (const pin of point.probes) ok(Number.isInteger(current.pins[pin]), pin);
  }

  reset();
  const write = seek(48);
  check(write, { mem_write_en: 1, mem_addr: 0xb2a, mem_data_out: 89, display: 0 });
  check(machine.apply({ type: 'step' }), { display: 89, mem_write_en: 0 });
  equal(memory(0xb2a), 89);
  deepEqual(seek(48), write);
  equal(memory(0xb2a), 0);
  check(control('data', 5), { data: 5, sum: 8, display: 0 });
  equal(memory(0x27), 5);
  equal(seek(book.limit).ticks, 56);
  check(machine.current(), { display: 78, halted: 1, pc_out: 0x3a });
  check(control('cell', 1919), { target: 0xf7f, display: 78 });
  equal(memory(0xb2a), 0);
  equal(memory(0xf7f), 78);
  check(control('check_byte', 251), { display: 89, sum: 0, halted: 1 });
  equal(machine.current().ticks, 51);
  equal(machine.apply({ type: 'step' }).ticks, 51);
  deepEqual(reset(), initial);
  for (const [pin, value] of [['cell', 1920], ['data', 256], ['check_byte', -1], ['program', 2], ['data', 1.5], ['bogus', 3]] as const) {
    deepEqual(control(pin, value), initial);
  }
  deepEqual(machine.apply({ type: 'release' }), initial);
  deepEqual(seek(-1), initial);

  // Compare the bytes at boot and the first actual indirect write to the shipping workload.
  control('program', 1);
  // The standalone package ships the Ruby-generated image. The workspace
  // additionally generates the full runner's CPU8 software directory.
  const rom = Uint8Array.from(image.mandelbrot);
  equal(new Bun.CryptoHasher('sha256').update(rom).digest('hex'),
    '7215bd9f58efaef7c146a26ad72ef3fd93217463213a661d1a073b02b14e87de');
  deepEqual([...sim.runner_read_memory(0, rom.length)], [...rom]);
  const fixture = Bun.file('assets/fixtures/cpu/software/mandelbrot_80x24.bin');
  if (await fixture.exists()) deepEqual(image.mandelbrot, [...await fixture.bytes()]);
  const first = seek(1053);
  check(first, { mem_write_en: 1, mem_addr: 0x800, mem_data_out: 35, display: 0, halted: 0 });
  check(seek(book.limit + 10), { display: 35, halted: 0 });
  equal(machine.current().ended, true, 'the preview limit leaves the hardware running');
  equal(memory(0x800), 35);
  equal(sim.peek('halted'), 0, 'the preview ends before HLT');
  deepEqual(seek(1053), first);
  equal(control('program', 0).ticks, 51);
  equal(memory(0x400), 0);
  check(machine.current(), { halted: 1, display: 89 });
  deepEqual(reset(), initial);
  console.log('PASS CPU8 checkpoints, tests, memory writes, replay and program changes');

  // Optional full render. Continue the same hardware past the interactive
  // preview. A runner batch can include halted clocks, so test both sides
  // of the final HLT edge explicitly.
  if (Bun.argv.includes('--frame')) {
    control('program', 1);
    seek(1054);
    const lastWrite = 6_957_063;
    const halt = 6_957_148;
    let clock = 1054;
    const writeAt = (tick: number, address: number, byte: number) => {
      equal(sim.runner_run_cycles(tick - clock)?.cycles_run, tick - clock);
      clock = tick;
      equal(sim.peek('mem_write_en'), 1);
      equal(sim.peek('mem_addr'), address);
      equal(sim.peek('mem_data_out'), byte);
    };
    writeAt(240_516, 0x0882, 0x2e);
    equal(memory(0x46), 12, 'the first dot used all twelve iterations');
    writeAt(528_940, 0x08ff, 0x23);
    writeAt(528_953, 0x57, 0);
    writeAt(528_971, 0x56, 9);
    writeAt(530_369, 0x0900, 0x23);
    writeAt(lastWrite, 0x0f7f, 0x23);
    equal(memory(0x0f7f), 0);
    sim.runner_run_cycles(halt - 1 - lastWrite);
    equal(sim.peek('halted'), 0);
    sim.runner_run_cycles(1);
    equal(sim.peek('halted'), 1);
    equal(sim.peek('pc_out'), 0x0588);
    const frame = sim.runner_read_memory(0x0800, 80 * 24);
    equal(frame.filter(byte => byte === 35).length, 1284);
    equal(frame.filter(byte => byte === 46).length, 636);
    for (let i = 0; i < frame.length; i += 80) console.log(String.fromCharCode(...frame.slice(i, i + 80)));
    console.log('PASS final pixel at clock ' + lastWrite + ', HLT at clock ' + halt);
  }
} finally {
  sim.destroy();
}
