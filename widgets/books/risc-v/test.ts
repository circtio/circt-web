import assert from 'node:assert/strict';
import config from './config';
import { create } from './machine';

const machine = await create(async path => new Uint8Array(await Bun.file(path).arrayBuffer()));
const set = (name: string, value: number) => machine.apply({ type: 'control', name, value });
const seek = (tick: number) => set('seek', tick);
const reset = () => machine.apply({ type: 'reset' });
const step = () => machine.apply({ type: 'step' });

try {
  const initial = machine.current();
  assert.equal(initial.ticks, 0);
  assert.equal(initial.pins.debug_pc, 0x80000000);
  assert.equal(initial.pins.inst_data, 0x100005b7);
  assert.equal(config.checkpoints.length, 12);
  for (const point of [...config.checkpoints, ...config.tests]) {
    reset();
    for (const [key, value] of Object.entries(point.inputs ?? {})) set(key, value);
    const { ticks, pins, trace } = seek(point.tick);
    assert.equal(ticks, point.tick);
    for (const [key, value] of Object.entries(point.expect)) {
      assert.equal(pins[key], value, 'clock ' + ticks + ' ' + key + ' got ' + pins[key] + ', expected ' + value);
    }
    if ('probes' in point) {
      for (const name of point.probes) assert.ok(Number.isInteger(pins[name]), name);
    }
    assert.ok(trace && trace.length <= 64);
    assert.deepEqual(trace.at(-1), { ticks, pins });
  }
  reset();
  const reads = [];
  const writes = [];
  for (let tick = 0; tick < 16; tick++) {
    const { pins } = machine.current();
    if (pins.data_re) reads.push([tick, pins.data_addr, pins.data_rdata]);
    if (pins.data_we) writes.push([tick, pins.data_addr, pins.data_wdata]);
    step();
  }
  assert.deepEqual(reads, [
    [1, 0x10000005, 0x60], [4, 0x10000005, 0x60], [7, 0x10000005, 0x61],
    [10, 0x10000000, 65], [11, 0x10000005, 0x60]
  ]);
  assert.deepEqual(writes, [[14, 0x10000000, 65]]);
  assert.equal(machine.current().pins.debug_pc, 0x80000004);
  assert.equal(seek(15).pins.tx_count, 1);
  assert.equal(seek(14).pins.tx_count, 0);
  assert.equal(step().pins.tx_byte, 65);
  assert.equal(set('byte', 0).pins.tx_count, 1);
  assert.equal(machine.current().pins.tx_byte, 0);
  set('count', 2);
  set('second', 0x42);
  assert.equal(seek(23).pins.tx_count, 1);
  const two = step();
  assert.equal(two.pins.tx_count, 2);
  assert.equal(two.pins.tx_byte, 66);
  seek(2);
  assert.deepEqual(seek(24), two);
  assert.equal(set('count', 0).pins.tx_count, 0);
  assert.equal(set('count', 2.5).pins.count, 0);
  assert.equal(set('byte', 256).pins.byte, 0);
  assert.equal(seek(config.limit).pins.tx_count, 0);
  assert.equal(step().ticks, config.limit);
  assert.deepEqual(reset(), initial);
  console.log('RV32 echo, replay, zero and queued bytes, faults and interrupts passed.');
} finally {
  machine.close();
}
