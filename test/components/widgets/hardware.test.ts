import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMachine, type Demo } from '../../../widgets/machine';

function open(demo: Demo) {
  return createMachine(demo, async path => readFileSync(new URL('../../../' + path, import.meta.url)));
}

test('all eight full-adder rows and intermediate nets come from the Wasm model', async () => {
  const machine = await open('adder');
  try {
    for (let row = 0; row < 8; row++) {
      const a = row >> 2, b = (row >> 1) & 1, cin = row & 1;
      const { pins } = machine.apply({ type: 'inputs', a, b, cin });
      assert.equal(pins.sum, (a + b + cin) % 2);
      assert.equal(pins.cout, (a + b + cin) >> 1);
      assert.equal(pins.propagate_bit, a ^ b);
      assert.equal(pins.generate_bit, a & b);
      assert.equal(pins.carry_in_bit, (a ^ b) & cin);
    }
  } finally { machine.close(); }
});

test('combinational outputs agree with every two-input truth table', async () => {
  const machine = await open('gates');
  try {
    for (let row = 0; row < 4; row++) {
      const a = row >> 1, b = row & 1;
      const { pins } = machine.apply({ type: 'inputs', a, b });
      for (const [op, expected] of Object.entries({
        and: a & b, or: a | b, xor: a ^ b, nand: 1 - (a & b), nor: 1 - (a | b), not: 1 - a
      })) assert.equal(pins[op + '_out'], expected, op);
    }
  } finally { machine.close(); }
});

test('clocked widget wraps at 16 and resets the actual register', async () => {
  const machine = await open('counter');
  try {
    assert.equal(machine.current().pins.count, 0);
    for (let i = 1; i <= 33; i++) {
      const snapshot = machine.apply({ type: 'step' });
      assert.equal(snapshot.pins.count, i % 16);
      assert.equal(snapshot.ticks, i);
    }
    assert.equal(machine.apply({ type: 'reset' }).pins.count, 0);
  } finally { machine.close(); }
});

test('the 8-bit processor fetches, adds, stores, halts and reloads clean memory', async () => {
  const machine = await open('cpu');
  try {
    const states = Array.from({ length: 6 }, () => machine.apply({ type: 'step' }));
    assert.deepEqual(states.map(({ pins }) => pins.acc_out), [5, 5, 3, 8, 8, 8]);
    assert.deepEqual(states.map(({ pins }) => pins.pc_out), [34, 35, 37, 38, 39, 39]);
    assert.deepEqual(states.map(({ pins }) => pins.result), [0, 0, 0, 0, 8, 8]);
    assert.equal(states[5].pins.halted, 1);
    assert.equal(states[5].ticks, 21);
    const { pins } = machine.apply({ type: 'reset', lhs: 255, rhs: 2 });
    assert.equal(pins.result, 0);
    for (let i = 0; i < 6; i++) machine.apply({ type: 'step' });
    assert.equal(machine.current().pins.result, 1);
  } finally { machine.close(); }
});
