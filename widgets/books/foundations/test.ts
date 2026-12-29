// Run from circt-web with bun widgets/books/foundations/test.ts.
import assert from 'node:assert/strict';
import { describeLocalPlan } from '../../../app/components/sim/runtime/execution_plan';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import type { Sample } from '../../protocol';
import type { Book, Values } from '../types';
import config from './config';
import image from './image.json';
import { create } from './machine';

const book: Book = config;
const [program, wasm] = await Promise.all([
  Bun.file('widgets/models/cpu.rhdp').bytes(),
  Bun.file('assets/pkg/ir_interpreter.wasm').bytes()
]);
const module = await WebAssembly.compile(wasm as Uint8Array<ArrayBuffer>);
const sim = new WasmIrSimulator(new WebAssembly.Instance(module, createWasmImportObject()),
  describeLocalPlan(program), 'interpreter', 14, program);

function verify(sample: Sample, expected: Values) {
  for (const [pin, value] of Object.entries(expected)) {
    assert.equal(sample.pins[pin], value, 'clock ' + sample.ticks + ' on ' + pin);
  }
  assert.equal(sample.trace?.length, sample.ticks + 1);
  assert.ok(sample.trace?.every((row, i) => i === row.ticks && !row.trace));
  assert.deepEqual(sample.trace.at(-1)?.pins, sample.pins);
}

try {
  const machine = create(sim);
  const control = (name: string, value: number) => machine.apply({ type: 'control', name, value });
  const seek = (tick: number) => control('seek', tick);
  const start = machine.current();
  verify(start, { pc_out: 0xfffe, ram13: 0, ram14: 0, halted: 0 });
  for (const point of book.checkpoints) {
    const sample = seek(point.tick);
    verify(sample, point.expect);
    for (const pin of point.probes) assert.ok(Number.isInteger(sample.pins[pin]), pin);
  }
  for (const test of book.tests) {
    machine.apply({ type: 'reset' });
    for (const [name, value] of Object.entries(test.inputs ?? {})) control(name, value);
    verify(seek(test.tick), test.expect);
  }

  // The same program wraps on LDI at $FFFE and on STA one byte earlier.
  machine.apply({ type: 'reset' });
  for (const entry of [0xfffe, 0xfffd]) {
    for (const immediate of [0x00, 0x2a, 0x80, 0xff]) {
      for (const destination of [14, 13]) {
        control('entry', entry);
        control('immediate', immediate);
        control('destination', destination);
        const next = (entry + 2) & 0xffff;
        const stop = (entry + 3) & 0xffff;
        verify(seek(0), { entry, immediate, destination, pc_out: entry, ram13: 0, ram14: 0 });
        assert.equal(sim.runner_read_memory(entry === 0xfffe ? 0xfffd : 1, 1)[0], 0);
        verify(machine.apply({ type: 'step' }), { pc_out: entry, mem_read_en: 1, state_out: 1 });
        verify(seek(2), { decoder__instruction: 0xa0, pc_update_en: 0, dec_instr_length: 2 });
        verify(seek(3), { pc_out: entry, pc_next: next, pc_update_en: 1, pc_reg__en: 0, mem_addr: entry + 1 });
        verify(seek(4), { pc_out: next, operand_lo: immediate, acc__en: 1, acc_out: 0 });
        verify(seek(5), { acc_out: immediate, zero: Number(immediate === 0), mem_addr: next });
        verify(seek(6), { decoder__instruction: 0x20 | destination, pc_next: stop, dec_instr_length: 1 });
        const request = seek(7);
        verify(request, { pc_out: stop, mem_addr: destination, mem_write_en: 1, mem_data_out: immediate, ram13: 0, ram14: 0 });
        verify(seek(8), { ram13: destination === 13 ? immediate : 0, ram14: destination === 14 ? immediate : 0, mem_write_en: 0 });
        verify(seek(9), { pc_out: stop, decoder__instruction: 0xf0, pc_update_en: 0, halted: 0 });
        const done = seek(100);
        verify(done, { pc_out: stop, state_out: 255, halted: 1 });
        assert.equal(done.ticks, 10);
        assert.deepEqual(machine.apply({ type: 'step' }), done);
        assert.deepEqual(seek(7), request);
        assert.deepEqual(seek(10), done);
      }
    }
  }
  // Input edits must replay the full history at the same clock, including RAM.
  verify(control('destination', 14), { ram13: 0, ram14: 0xff, halted: 1 });
  verify(control('immediate', 1), { ram13: 0, ram14: 1, halted: 1 });
  const updated = control('entry', 0xfffe);
  assert.equal(updated.trace?.[3].pins.pc_next, 0);
  for (const [key, value] of Object.entries({ destination: 0, immediate: 256, entry: 1, seek: NaN, unknown: 3 })) {
    assert.deepEqual(control(key, value), updated);
  }
  assert.deepEqual(machine.apply({ type: 'release' }), updated);
  assert.equal(seek(-1).ticks, 0);
  assert.deepEqual(machine.apply({ type: 'reset' }), start);
  // The original binary is generated only in a full workspace checkout.
  assert.deepEqual(image.display, [0xa0, 8, 0x2e, 0xa0, 0, 0x2f, 0xa0, 35, 0x20, 0x0e, 0x0f, 0xf0]);
  const fixture = Bun.file('assets/fixtures/cpu/software/print_hash_top_left.bin');
  if (await fixture.exists()) assert.deepEqual(image.display, Array.from(await fixture.bytes()));
  control('program', 1);
  verify(seek(7), { mem_write_en: 1, mem_addr: 14, mem_data_out: 8 });
  verify(seek(14), { mem_write_en: 1, mem_addr: 15, mem_data_out: 0 });
  verify(seek(23), { pc_out: 11, mem_addr: 14, mem_read_en: 1 });
  verify(seek(24), { pc_out: 11, mem_addr: 15, mem_read_en: 1 });
  verify(seek(25), { mem_write_en: 1, indirect_addr: 0x800, mem_addr: 0x800, mem_data_out: 35, display: 0 });
  verify(seek(26), { mem_write_en: 0, display: 35 });
  verify(seek(100), { pc_out: 11, halted: 1, display: 35 });
  verify(control('column', 79), { display: 35, ram15: 79, halted: 1 });
  assert.equal(sim.runner_read_memory(0x800, 1)[0], 0);
  verify(control('glyph', 88), { display: 88, halted: 1 });
  verify(seek(25), { indirect_addr: 0x84f, mem_addr: 0x84f, mem_data_out: 88, display: 0 });
  verify(seek(28), { display: 88, ram15: 79, halted: 1 });
  verify(control('program', 0), { pc_out: 1, ram14: 42, ram15: 0, halted: 1 });
  assert.equal(sim.runner_read_memory(0x84f, 1)[0], 0);
  assert.deepEqual(machine.apply({ type: 'reset' }), start);
  console.log('PASS 7 checkpoints, 16 boundary cases, CPU8 display image, deterministic replay and reset');
} finally {
  sim.destroy();
}
