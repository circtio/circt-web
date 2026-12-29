import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMos6502 } from '../../../widgets/mos6502/machine';

const open = () => createMos6502(async path => readFileSync(new URL('../../../' + path, import.meta.url)));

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
