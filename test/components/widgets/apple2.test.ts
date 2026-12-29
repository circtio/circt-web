import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApple2 } from '../../../widgets/apple2/machine';
import { frame } from '../../../widgets/apple2/keyboard';

function open() {
  return createApple2(async path => {
    assert.equal(path, 'assets/pkg/apple2_verilator.wasm');
    return readFileSync(new URL('../../../' + path, import.meta.url));
  });
}

test('the 6502 writes the last cell of line one, then the first cell of line nine', async () => {
  const machine = await open();
  try {
    const first = machine.current();
    const { pc, opcode, a, x, addr, byte, we } = first.pins;
    assert.deepEqual([pc, opcode, a, x, addr, byte, we], [0x20A, 0x9D, 0xAA, 0x27, 0x427, 0xAA, 1]);
    const before = first.text!.split('\n');
    assert.equal(before.length, 24);
    assert.ok(before.every(line => line.length === 40));
    assert.equal(before[0][39], '*');
    assert.equal(before[8][0], ' ');

    const next = machine.apply({ type: 'step' });
    assert.ok(next.ticks > first.ticks);
    assert.deepEqual([next.pins.addr, next.pins.line, next.pins.column], [0x428, 9, 1]);
    before[8] = '*' + before[8].slice(1);
    assert.equal(next.text, before.join('\n'));
  } finally { machine.close(); }
});

test('the indexed loop covers the page exactly once, including all 64 hidden bytes, and wraps', async () => {
  const machine = await open();
  try {
    const visible = new Set<number>();
    machine.apply({ type: 'control', name: 'byte', value: 0xC1 });
    let sample = machine.apply({ type: 'control', name: 'address', value: 0x400 });
    for (let address = 0x400; address < 0x800; address++) {
      const { addr, byte, x, line, column, opcode, ram } = sample.pins;
      assert.equal(addr, address);
      assert.equal(x, address & 255);
      assert.equal(opcode, 0x9D);
      assert.equal(sample.pins.storeOpcode, opcode);
      assert.equal(sample.pins.baseLow, 0x00);
      assert.equal(sample.pins.baseHigh, address >> 8);
      assert.equal(byte, 0xC1);
      assert.equal(ram, byte);
      if (line) {
        assert.equal(sample.text!.split('\n')[line - 1][column - 1], 'A');
        visible.add((line - 1) * 40 + column - 1);
      } else {
        assert.equal(column, 0);
        assert.ok((address & 127) >= 120);
      }
      sample = machine.apply({ type: 'step' });
    }
    assert.equal(visible.size, 960);
    assert.equal(sample.pins.addr, 0x400);
    assert.equal(sample.pins.baseHigh, 0x04);
    assert.equal(sample.text, Array(24).fill('A'.repeat(40)).join('\n'));
  } finally { machine.close(); }
});

test('editing operands preserves previous stores, including across a screen hole, and reset restores the scene', async () => {
  const machine = await open();
  try {
    const initial = machine.current().text;
    const at = (value: number) => machine.apply({ type: 'control', name: 'address', value });
    const mark = (value: number) => machine.apply({ type: 'control', name: 'byte', value });
    const selected = at(0x477);
    const visible = mark(0xDF);
    assert.equal(visible.trace, undefined);
    assert.ok(visible.ticks > selected.ticks, 'compact embeds count master clocks continuously across edits');
    assert.equal(visible.text!.split('\n')[16][39], '_');
    const hidden = machine.apply({ type: 'step' });
    assert.equal(hidden.pins.addr, 0x478);
    assert.equal(hidden.pins.line, 0);
    assert.equal(hidden.text, visible.text);
    assert.equal(mark(0xC2).pins.ram, 0xC2);
    at(0x47F);
    const second = machine.apply({ type: 'step' });
    assert.equal(second.text!.split('\n')[1][0], 'B');
    assert.equal(second.text!.split('\n')[16][39], '_');
    assert.equal(at(0x200).pins.addr, 0x480);
    assert.equal(mark(NaN).pins.byte, 0xC2);
    assert.equal(machine.apply({ type: 'reset' }).text, initial);
  } finally { machine.close(); }
});

test('the PS/2 stimulus has an odd number of ones in the payload and parity bit', () => {
  assert.deepEqual(frame(0x1c), [0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1]);
  assert.deepEqual(frame(0x1e), [0, 0, 1, 1, 1, 1, 0, 0, 0, 1, 1]);
});

test('PS/2 frames reach $C000 and CPU stores bracket the read of $C010', async () => {
  const machine = await createApple2(async path => readFileSync(new URL('../../../' + path, import.meta.url)), true);
  try {
    const control = (name: string, value: number) => machine.apply({ type: 'control', name, value });
    const start = control('program', 1);
    assert.deepEqual([start.pins.key, start.pins.event, start.pins.addr, start.pins.byte], [0x1c, 1, 0x400, 0xc1]);
    for (const [key, ascii] of [[0x1c, 0x41], [0x32, 0x42], [0x1e, 0x32]]) {
      const first = control('key', key);
      assert.deepEqual([first.pins.key, first.pins.first, first.pins.second, first.pins.halted], [key, ascii | 128, 0, 0]);
      assert.deepEqual([first.pins.opcode, first.pins.pc, first.pins.we, first.pins.ram], [0x8d, 0x208, 1, ascii | 128]);
      const second = machine.apply({ type: 'step' });
      assert.deepEqual([second.pins.event, second.pins.addr, second.pins.byte, second.pins.ram, second.pins.halted],
        [2, 0x401, ascii, ascii, 1]);
      assert.ok(second.ticks > first.ticks);
      assert.deepEqual(second.trace!.map(s => [s.ticks, s.pins.addr, s.pins.byte]), [[first.ticks, 0x400, ascii | 128], [second.ticks, 0x401, ascii]]);
      assert.ok(second.trace!.every(s => !s.trace && !s.text && !s.pixels));
      assert.deepEqual(control('key', -1), second);
      assert.deepEqual(control('address', 0x4ff), second);
      assert.deepEqual(machine.apply({ type: 'step' }), second);
      assert.deepEqual(control('seek', 1), first);
      assert.deepEqual(control('seek', 3), second);
      assert.deepEqual(machine.apply({ type: 'reset' }), first);
    }
    assert.equal(control('program', 0).pins.addr, 0x427);
  } finally { machine.close(); }
});

test('text history is bounded and seeking preserves the chosen program operands', async () => {
  const machine = await createApple2(async path => readFileSync(new URL('../../../' + path, import.meta.url)), true);
  try {
    const control = (name: string, value: number) => machine.apply({ type: 'control', name, value });
    control('byte', 0xc2);
    const first = control('address', 0x4ff);
    assert.equal(first.pins.event, 1);
    const second = machine.apply({ type: 'step' });
    assert.deepEqual([second.pins.addr, second.pins.byte, second.pins.baseHigh, second.pins.event], [0x500, 0xc2, 5, 2]);
    for (let i = 0; i < 72; i++) machine.apply({ type: 'step' });
    assert.equal(machine.current().trace!.length, 64);
    assert.deepEqual(control('seek', 1), first);
    assert.deepEqual(control('seek', 2), second);
  } finally { machine.close(); }
});
