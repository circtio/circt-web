import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMos6502 } from '../../../widgets/mos6502/machine';
import probes from '../../../widgets/models/probes.json';

const open = () => createMos6502(async path => readFileSync(new URL('../../../' + path, import.meta.url)));

test('MOS 6502 probes preserve decoder widths and distinguish pointer addresses from the jump target', async () => {
  const cpu = await createMos6502(async path => readFileSync(new URL('../../../' + path, import.meta.url)), true);
  try {
    assert.equal(probes.mos6502.mode.bits, 4);
    assert.equal(probes.mos6502.baseCycles.bits, 3);
    const control = (name: string, value: number) => cpu.apply({ type: 'control', name, value });
    for (const [low, highAddress, target] of [[0xfe, 0x12ff, 0x5634], [0xff, 0x1200, 0x7856]]) {
      const { pins, trace } = control('example', low);
      for (const name of Object.keys(probes.mos6502)) assert.ok(Object.hasOwn(pins, name), name);
      assert.equal(trace![3].pins.ptrHi, highAddress);
      assert.equal(trace![4].pins.nextAddr, highAddress);
      assert.equal(trace![5].pins.effective, target);
      assert.equal(pins.pc, target);
    }
    const direct = control('program', 1);
    assert.equal(direct.trace![3].pins.effective, 0x12ff);
    assert.equal(direct.trace![3].pins.ptrHi, 0);
    assert.match(probes.mos6502.addr.code, /3 => acalc_ptr_addr_hi/);
    assert.match(probes.mos6502.addr.url, /#L\d+-L\d+$/);
  } finally { cpu.close(); }
});

test('JMP ($12FF) exposes each memory read, then presents $7856 for the next opcode fetch', async () => {
  const cpu = await open();
  try {
    const start = cpu.current();
    assert.equal(start.ticks, 4);
    assert.equal(start.pins.nextAddr, 0x12ff);
    const reset = cpu.apply({ type: 'reset' });
    assert.equal(reset.ticks, 0);
    assert.equal(reset.pins.pc, 0x8000);
    assert.equal(reset.pins.addr, undefined);
    assert.equal(reset.pins.data1, undefined);
    assert.deepEqual([reset.pins.loadLo, reset.pins.loadHi], [0, 0]);
    assert.equal(reset.trace, undefined);
    // The handwritten controller has a decode read as well as an operand
    // read at $8001. It still drives the bus during EXECUTE.
    const reads = [
      [0x8000, 0x6c, 0x01, 0x8001],
      [0x8001, 0xff, 0x02, 0x8001],
      [0x8001, 0xff, 0x03, 0x8002],
      [0x8002, 0x12, 0x04, 0x8003],
      [0x12ff, 0x56, 0x05, 0x8003],
      [0x1200, 0x78, 0x06, 0x8003],
      [0x8003, 0x00, 0x08, 0x7856]
    ];
    for (const [index, [addr, data, state, pc]] of reads.entries()) {
      const { ticks, pins } = cpu.apply({ type: 'step' });
      assert.equal(ticks, index + 1);
      assert.deepEqual([pins.addr, pins.data, pins.state, pins.pc], [addr, data, state, pc]);
      assert.equal(pins.sync, Number(index === 0));
      assert.equal(pins.rw, 1);
      assert.equal(pins.nextAddr, reads[index + 1]?.[0] ?? 0x7856);
      assert.equal(pins.halted, Number(ticks === reads.length));
      assert.equal(pins['addr' + (ticks + 1)], undefined);
      for (let n = 1; n <= ticks; n++) {
        assert.equal(pins['addr' + n], reads[n - 1][0]);
        assert.equal(pins['data' + n], reads[n - 1][1]);
      }
    }
    const end = cpu.current();
    assert.deepEqual(cpu.apply({ type: 'step' }), end);
    assert.deepEqual(cpu.apply({ type: 'control', name: 'seek', value: 4 }), start);
  } finally { cpu.close(); }
});

test('only the two bytes actually fetched affect the jump, including when the high bytes happen to match', async () => {
  const cpu = await open();
  try {
    const edit = (name: string, value: number) => cpu.apply({ type: 'control', name, value }).pins;
    assert.equal(edit('seek', 7).pc, 0x7856);
    assert.equal(edit('m1300', 0x78).pc, 0x7856);
    assert.equal(cpu.current().pins.addr6, 0x1200);
    assert.equal(edit('m1300', 0x33).pc, 0x7856);
    assert.equal(edit('m1200', 0x00).pc, 0x0056);
    assert.equal(edit('m12fe', 0xab).pc, 0x0056);
    assert.equal(edit('m12ff', 0xff).pc, 0x00ff);

    const adjacent = edit('pointer', 0xfe);
    assert.equal(adjacent.addr5, 0x12fe);
    assert.equal(adjacent.addr6, 0x12ff);
    assert.equal(adjacent.pc, 0xffab);
    assert.equal(edit('m1200', 0x34).pc, 0xffab);
    assert.equal(edit('m12ff', 0x00).pc, 0x00ab);
    assert.equal(edit('m12fe', 0x00).pc, 0x0000);
    assert.equal(edit('pointer', 0xff).pc, 0x3400);
    assert.equal(edit('example', 0xfe).pc, 0x5634);
    assert.equal(edit('example', 0xff).pc, 0x7856);
    assert.equal(cpu.current().pins.m1300, 0x9a);
  } finally { cpu.close(); }
});

test('editing and seeking regenerate only the reads reached, and reset keeps the edited RAM', async () => {
  const cpu = await open();
  try {
    const control = (name: string, value: number) => cpu.apply({ type: 'control', name, value });
    assert.equal(control('seek', 5).pins.data5, 0x56);
    const changed = control('pointer', 0xfe);
    assert.equal(changed.ticks, 5);
    assert.equal(changed.pins.addr5, 0x12fe);
    assert.equal(changed.pins.data5, 0x34);
    assert.equal(changed.pins.nextAddr, 0x12ff);
    assert.equal(changed.pins.addr6, undefined);
    assert.deepEqual(control('pointer', NaN), changed);
    assert.deepEqual(control('invalid', 7), changed);
    assert.equal(control('m12ff', -1).pins.m12ff, 0);
    assert.equal(control('m12fe', 999).pins.data5, 0xff);
    const reset = cpu.apply({ type: 'reset' });
    assert.equal(reset.pins.pointer, 0xfe);
    assert.equal(reset.pins.m12fe, 0xff);
    assert.equal(reset.pins.data5, undefined);
    assert.equal(control('seek', 999).pins.pc, 0x00ff);
    assert.deepEqual(control('seek', -1), reset);
  } finally { cpu.close(); }
});

test('decoder and operand strobes distinguish absolute from indirect JMP in the actual core', async () => {
  const cpu = await createMos6502(async path => readFileSync(new URL('../../../' + path, import.meta.url)), true);
  try {
    const control = (name: string, value: number) => cpu.apply({ type: 'control', name, value });
    for (const [program, opcode, mode, baseCycles, reads, pc] of [[1, 0x4c, 6, 3, 5, 0x12ff], [0, 0x6c, 9, 5, 7, 0x7856]]) {
      assert.equal(control('program', program).pins.program, program);
      const end = control('seek', 99);
      assert.deepEqual([end.ticks, end.pins.opcode, end.pins.mode, end.pins.baseCycles, end.pins.pc, end.pins.halted],
        [reads, opcode, mode, baseCycles, pc, 1]);
      const trace = end.trace!;
      assert.equal(trace.length, reads);
      assert.ok(trace.every(s => !s.trace && !s.pixels && !s.text));
      assert.deepEqual(trace.slice(0, 4).map(({ pins: p }) => [p.addr, p.loadLo, p.loadHi, p.operand]),
        [[0x8000, 0, 0, 0], [0x8001, 0, 0, 0], [0x8001, 1, 0, 0xff], [0x8002, 0, 1, 0x12ff]]);
      assert.deepEqual(trace.slice(4).map(s => s.pins.addr), program ? [0x8003] : [0x12ff, 0x1200, 0x8003]);
      assert.deepEqual(trace.slice(4).map(s => s.pins.latch), program ? [0] : [0x56, 0x7856, 0x7856]);
      assert.deepEqual(control('program', 5), end);
      assert.deepEqual(control('seek', 2).trace, trace.slice(0, 2));
    }
    assert.equal(control('example', 254).pins.pc, 0x5634);
    assert.equal(control('program', 1).pins.pc, 0x12fe);
    assert.equal(control('m12ff', 0x9a).pins.pc, 0x12fe);
    assert.equal(control('example', 255).pins.pc, 0x7856);
  } finally { cpu.close(); }
});
