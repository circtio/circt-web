import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRiscv } from '../../../widgets/riscv/machine';

const open = () => createRiscv(async path => readFileSync(new URL('../../../' + path, import.meta.url)));
const pc = 0x80000000;

test('a one-bit branch edit changes the sampled PC path and the UART store', async () => {
  const cpu = await open();
  try {
    const step = () => cpu.apply({ type: 'step' });
    const control = (name: string, value: number) => cpu.apply({ type: 'control', name, value });
    const signed = cpu.current();
    assert.equal(signed.ticks, 3);
    assert.equal(signed.pins.debug_pc, pc + 12);
    assert.equal(signed.pins.debug_inst, 0x00b54463);
    assert.equal(signed.pins.debug_x10, 0xffffffff);
    assert.equal(signed.pins.debug_x11, 1);
    assert.equal(signed.pins.funct3, 4);
    assert.equal(signed.pins.taken, 1);
    assert.equal(signed.pins.pc_next, pc + 20);
    assert.equal(step().pins.debug_pc, pc + 20);
    const bus = step();
    assert.equal(bus.pins.data_we, 1);
    assert.equal(bus.pins.data_addr, 0x10000000);
    assert.equal(bus.pins.data_wdata, 89);
    assert.equal(bus.text, '');
    const sent = step();
    assert.equal(sent.text, 'Y');
    assert.equal(sent.ticks, 6);
    assert.equal(sent.pins.halted, 1);
    assert.deepEqual(step(), sent);
    assert.equal(control('bit13', 1).text, 'N');

    const unsigned = control('seek', 3);
    assert.equal(unsigned.pins.debug_inst ^ signed.pins.debug_inst, 1 << 13);
    assert.equal(unsigned.pins.funct3, 6);
    assert.equal(unsigned.pins.signedLt, 1);
    assert.equal(unsigned.pins.taken, 0);
    assert.equal(unsigned.pins.pc_next, pc + 16);
    assert.equal(step().pins.debug_pc, pc + 16);
    assert.equal(step().pins.debug_x1, 78);
    assert.equal(step().pins.data_wdata, 78);
    const fallthrough = step();
    assert.equal(fallthrough.ticks, 7);
    assert.equal(fallthrough.pins.debug_pc, pc + 28);
    assert.equal(fallthrough.text, 'N');
    assert.equal(fallthrough.pins.uartByte, 78);

    const reset = cpu.apply({ type: 'reset' });
    assert.equal(reset.ticks, 0);
    assert.equal(reset.pins.debug_pc, pc);
    assert.equal(reset.pins.debug_x10, 0);
    assert.equal(reset.pins.debug_x1, 0);
    assert.equal(reset.pins.branchSeen, 0);
    assert.equal(reset.pins.bit13, 1);
    assert.equal(reset.text, '');
  } finally { cpu.close(); }
});

test('editing immediates replays the hardware at the branch and through the serial write', async () => {
  const cpu = await open();
  try {
    const control = (name: string, value: number) => cpu.apply({ type: 'control', name, value });
    for (const [lhs, rhs] of [[-2048, 2047], [-2, -1], [0, 0], [1, -1], [0, 1], [2047, -2048]]) {
      control('lhs', lhs);
      control('rhs', rhs);
      for (const bit of [0, 1]) {
        control('bit13', bit);
        const { pins } = control('seek', 3);
        assert.equal(pins.debug_x10, lhs >>> 0);
        assert.equal(pins.debug_x11, rhs >>> 0);
        const less = bit ? (lhs >>> 0) < (rhs >>> 0) : lhs < rhs;
        assert.equal(pins.taken, Number(less));
        const end = control('seek', 7);
        assert.equal(end.text, less ? 'Y' : 'N');
        assert.equal(end.ticks, less ? 6 : 7);
      }
    }
    assert.equal(control('lhs', -3000).pins.lhs, -2048);
    assert.equal(control('rhs', 3000).pins.rhs, 2047);
    assert.equal(control('example', 0).text, 'Y');
    assert.equal(control('example', 1).text, 'N');
    for (const [bit, edge, char] of [[0, 5, 'Y'], [1, 6, 'N']] as const) {
      const before = control('store', bit);
      assert.equal(before.ticks, edge);
      assert.equal(before.pins.data_we, 1);
      assert.equal(before.pins.data_wdata, char.charCodeAt(0));
      assert.equal(before.text, '');
      assert.equal(cpu.apply({ type: 'step' }).text, char);
    }
    assert.equal(control('seek', -1).ticks, 0);
    assert.equal(control('seek', 1e12).ticks, 7);
  } finally { cpu.close(); }
});
