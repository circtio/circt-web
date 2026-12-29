import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMachine } from '../../../widgets/machine';
import probes from '../../../widgets/models/probes.json';

const open = () => createMachine('cpu', async path => readFileSync(new URL('../../../' + path, import.meta.url)), true);

test('CPU8 probes cover the ALU flags, registered zero and complete address mux', async () => {
  const cpu = await open();
  try {
    const { pins } = cpu.current();
    for (const name of Object.keys(probes.cpu)) assert.ok(Object.hasOwn(pins, name), name);
    const defs: Record<string, { bits: number; code: string; url: string }> = probes.cpu;
    for (const signal of ['alu__cout', 'alu__overflow', 'zero', 'acc__en', 'mem_read_en', 'decoder__sta_indirect']) {
      assert.equal(defs[signal]?.bits, 1, signal);
    }
    assert.match(defs.zero.code, /zero_flag_reg_out/);
    assert.match(defs.mem_addr.code, /ADDR_INDIRECT => indirect_addr/);
    assert.match(defs.mem_addr.url, /#L\d+-L\d+$/);
    assert.match(defs.mem_data_out.code, /return_addr\)/);
  } finally { cpu.close(); }
});

test('one CPU8 clock separates the combinational ALU outputs from the registered result', async () => {
  const cpu = await open();
  try {
    for (const [lhs, rhs, sum, carry, overflow] of [[5, 3, 8, 0, 0], [127, 1, 128, 0, 1], [253, 3, 0, 1, 0]]) {
      cpu.apply({ type: 'reset', lhs, rhs });
      const read = cpu.apply({ type: 'control', name: 'seek', value: 14 });
      assert.deepEqual([read.pins.mem_addr, read.pins.mem_read_en], [0x0e, 1]);
      const add = cpu.apply({ type: 'control', name: 'cycle', value: 1 }).pins;
      assert.deepEqual([add.acc_out, add.acc__en, add.alu__a, add.alu__b, add.mem_data_latched], [rhs, 1, rhs, lhs, lhs]);
      assert.deepEqual([add.alu__result, add.alu__cout, add.alu__overflow], [sum, carry, overflow]);
      const captured = cpu.apply({ type: 'step' });
      assert.deepEqual([captured.ticks, captured.pins.acc_out, captured.pins.zero], [16, sum, Number(sum === 0)]);
      const store = cpu.apply({ type: 'control', name: 'seek', value: 18 }).pins;
      assert.deepEqual([store.mem_write_en, store.mem_addr, store.mem_data_out, store.result], [1, 15, sum, 0]);
      const end = cpu.apply({ type: 'control', name: 'seek', value: 999 });
      assert.deepEqual([end.ticks, end.pins.result, end.pins.halted], [21, sum, 1]);
      assert.deepEqual(end.trace!.map(s => s.ticks), Array.from({ length: 22 }, (_, i) => i));
      assert.ok(end.trace!.every(s => !s.trace && !s.text && !s.pixels));
      assert.deepEqual(cpu.apply({ type: 'control', name: 'cycle', value: 1 }), end);
      assert.deepEqual(cpu.apply({ type: 'control', name: 'seek', value: 14 }), read);
    }
  } finally { cpu.close(); }
});

test('CPU8 display programs fetch both pointer bytes, issue an indirect store and halt', async () => {
  const cpu = await open();
  try {
    const control = (name: string, value: number) => cpu.apply({ type: 'control', name, value });
    for (const [program, target, glyph] of [[1, 0x0800, 0x23], [2, 0x0b2a, 0x58]]) {
      const start = control('program', program);
      assert.deepEqual([start.ticks, start.pins.pc_out, start.pins.display, start.pins.target], [0, 0, 0, target]);
      const { pins } = control('seek', 25);
      assert.deepEqual([pins.temp, pins.result], [target >> 8, target & 255]);
      assert.deepEqual([pins.mem_addr, pins.indirect_addr, pins.mem_write_en, pins.mem_data_out, pins.decoder__sta_indirect, pins.display],
        [target, target, 1, glyph, 1, 0]);
      const store = control('cycle', 1);
      assert.equal(store.pins.display, glyph);
      assert.deepEqual(store.trace!.slice(21).map(({ pins: p }) => [p.mem_addr, p.mem_read_en, p.mem_write_en]),
        [[9, 1, 0], [10, 1, 0], [14, 1, 0], [15, 1, 0], [target, 0, 1], [11, 1, 0]]);
      const end = cpu.apply({ type: 'step' });
      assert.deepEqual([end.ticks, end.pins.halted, end.pins.display], [28, 1, glyph]);
      assert.deepEqual(control('program', -1), end);
      assert.deepEqual(control('seek', Number.NaN), end);
      assert.deepEqual(cpu.apply({ type: 'reset' }), start);
      for (let i = 0; i < 7; i++) cpu.apply({ type: 'step' });
      assert.deepEqual(cpu.current(), end);
    }
    assert.equal(control('program', 0).pins.pc_out, 0x20);
    assert.equal(control('seek', 21).pins.result, 8);
  } finally { cpu.close(); }
});

test('compact CPU8 embeds expose pending stores when seeking, without per-clock history', async () => {
  const cpu = await createMachine('cpu', async path => readFileSync(new URL('../../../' + path, import.meta.url)));
  try {
    const sample = cpu.apply({ type: 'control', name: 'seek', value: 18 });
    assert.equal(sample.trace, undefined);
    assert.deepEqual([sample.pins.mem_write_en, sample.pins.result], [1, 0]);
    assert.equal(cpu.apply({ type: 'control', name: 'cycle', value: 1 }).pins.result, 8);
  } finally { cpu.close(); }
});

test('moving a CPU8 glyph patches both LDI operands, then runs through the real memory write', async () => {
  const cpu = await open();
  try {
    const control = (name: string, value: number) => cpu.apply({ type: 'control', name, value });
    const addition = cpu.current();
    assert.deepEqual(control('cell', 16), addition, 'display controls must not change the addition program');
    control('program', 2);
    for (const offset of [0, 255, 256, 810, 1919]) {
      const written = control('cell', offset);
      const address = 0x800 + offset;
      assert.deepEqual([written.ticks, written.pins.target, written.pins.display], [26, address, 0x58]);
      assert.deepEqual([written.pins.temp, written.pins.result], [address >> 8, address & 255]);
      assert.equal(written.trace![25].pins.mem_addr, address);
      assert.equal(written.trace![25].pins.mem_write_en, 1);
      assert.equal(written.trace![25].pins.display, 0);
      assert.deepEqual(control('cell', -1), written);
      assert.deepEqual(control('cell', 1920), written);
      assert.deepEqual(control('cell', 10.5), written);
      assert.equal(cpu.apply({ type: 'reset' }).pins.target, address);
      assert.deepEqual(control('seek', 26), written);
    }
    assert.equal(control('program', 1).pins.target, 0x0800);
    assert.equal(control('cell', 1919).pins.display, 0x23);
  } finally { cpu.close(); }
});
