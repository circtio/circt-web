import assert from 'node:assert/strict';
import { create } from './machine';
import config from './config';
import type { Book } from '../types';

const book: Book = config;
const hardware = await create(async path => new Uint8Array(await Bun.file(path).arrayBuffer()));
const set = (name: string, value: number) => hardware.apply({ type: 'control', name, value });
const seek = (tick: number) => set('seek', tick);
const reset = () => hardware.apply({ type: 'reset' });
const step = () => hardware.apply({ type: 'step' });

try {
  assert.equal(hardware.current().ticks, 0);
  for (const item of [...book.checkpoints, ...book.tests]) {
    reset();
    for (const [name, value] of Object.entries(item.inputs ?? {})) set(name, value);
    const { ticks, pins, trace } = seek(item.tick);
    assert.equal(ticks, item.tick);
    for (const [name, value] of Object.entries(item.expect)) {
      assert.equal(pins[name], value, 'clock ' + ticks + ' ' + name);
    }
    assert.deepEqual(trace?.at(-1), { ticks, pins });
    assert.ok(trace && trace.length <= 64);
    if ('probes' in item) for (const name of item.probes) assert.ok(Number.isInteger(pins[name]), name);
  }

  const initial = reset();
  const writes = [], fetches = [], reads = [];
  for (let tick = 1; tick <= 97; tick++) {
    const { ticks, pins } = step();
    assert.equal(ticks, tick);
    if (!pins.rw) writes.push([tick, pins.addr, pins.data_out]);
    if (pins.sync) fetches.push([tick, pins.addr, pins.data]);
    if (pins.rw && pins.addr < 0x8000) reads.push([tick, pins.addr, pins.data]);
  }
  assert.deepEqual(writes, [[5, 0x01fd, 0x80], [6, 0x01fc, 2], [90, 0x0020, 0x82]]);
  assert.equal(fetches.length, 22);
  assert.deepEqual(reads, [
    [23, 0x303, 0x81], [40, 0x302, 0x80], [57, 0x301, 0x7f], [74, 0x300, 2],
    [85, 0x1fc, 2], [86, 0x1fd, 0x80], [95, 0x12ff, 0x56], [96, 0x1200, 0x78]
  ]);
  const end = hardware.current();
  assert.equal(end.pins.halted, 0);
  assert.equal(end.ended, true);
  assert.equal(end.pins.pc, 0x7856);
  assert.equal(end.pins.result, 0x82);
  assert.deepEqual(end.trace?.map(row => row.ticks), Array.from({ length: 64 }, (_, i) => 34 + i));
  assert.deepEqual(step(), end);
  assert.deepEqual(seek(0), initial);
  assert.deepEqual(seek(97), end);

  assert.equal(set('carry', 0xea).pins.result, 0x83);
  assert.equal(seek(51).pins.reg_p, 0x65);
  assert.equal(set('carry', 0x18).pins.reg_p, 0x64);
  assert.deepEqual(seek(97), end);
  assert.equal(set('pointer', 0xfe).pins.pc, 0x5634);
  assert.equal(set('high', 0x42).pins.pc, 0x5634);
  assert.equal(set('pointer', 0xff).pins.pc, 0x4256);
  assert.deepEqual(reset(), initial);

  set('program', 1);
  const firstSwap = seek(61);
  const sorted = seek(book.limit);
  assert.equal(sorted.ticks, 726);
  assert.equal(sorted.pins.halted, 1);
  assert.deepEqual(seek(61), firstSwap);
  for (const first of [0, 2, 5, 0x80, 0xff]) {
    set('first', first);
    const { pins, ticks } = seek(book.limit);
    assert.ok(ticks < book.limit && pins.halted);
    assert.deepEqual([pins.m10, pins.m11, pins.m12, pins.m13, pins.m14],
      [first, 2, 8, 1, 9].sort((a, b) => a - b));
    assert.equal(pins.result, 0);
  }
  assert.deepEqual(reset(), initial);
  assert.deepEqual(seek(97), end);
  console.log('PASS MOS 6502 bus cycles, checksum, sort, input changes and replay');
} finally {
  hardware.close();
}
