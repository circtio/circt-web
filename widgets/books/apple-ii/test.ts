import assert from 'node:assert/strict';
import { create } from './machine';
import config from './config';
import image from './image.json';

const m = await create(path => Bun.file(path).bytes());
const reset = () => m.apply({ type: 'reset' });
const set = (name: string, value: number) => m.apply({ type: 'control', name, value });
const seek = (value: number) => set('seek', value);
const step = () => m.apply({ type: 'step' });

try {
  const initial = m.current();
  assert.equal(initial.ticks, 0);
  for (const item of [...config.checkpoints, ...config.tests]) {
    reset();
    for (const [name, value] of Object.entries(item.inputs ?? {})) set(name, value);
    const { ticks, pins, trace } = seek(item.tick);
    assert.equal(ticks, item.tick);
    for (const [name, value] of Object.entries(item.expect)) {
      assert.equal(pins[name], value, 'tick ' + ticks + ' ' + name);
    }
    assert.equal(trace?.length, Math.min(64, ticks + 1));
    assert.deepEqual(trace?.at(-1), { ticks, pins });
    if ('probes' in item) for (const name of item.probes) assert.ok(Number.isInteger(pins[name]), name);
  }

  assert.deepEqual(reset(), initial);
  const writes = [], falling = [];
  let prev = initial.pins;
  for (let t = 1; t <= 1924; t++) {
    const { ticks, pins } = step();
    assert.equal(ticks, t);
    if (prev.ps2_clk && !pins.ps2_clk) falling.push(pins.ps2_data);
    if (!prev.we && pins.we) writes.push([t, pins.addr, pins.byte]);
    if (t === 32) assert.deepEqual([pins.addr, pins.ram_do], [0xfffd, 2]);
    if (t === 619) assert.equal(pins.addr, 0xc010);
    if (t === 844) assert.equal(pins.a, 0x41);
    prev = pins;
  }
  assert.deepEqual(falling, [...image.frames[28], ...image.frames[50]]);
  assert.deepEqual(writes, [[564, 0x0427, 0xc1], [1419, 0x0400, 0xc2]]);
  const end = m.current();
  assert.ok(end.ended);
  assert.ok(!end.pins.halted);
  assert.deepEqual(step(), end);
  assert.deepEqual(seek(-123), initial);
  assert.deepEqual(seek(99999), end);
  assert.equal(set('first', 0x32).pins.last, 0xc2);
  assert.equal(set('first', 0x1e).pins.last, 0xb2);
  assert.deepEqual(set('first', 0x1c), end);
  assert.deepEqual(set('first', -1), end);
  assert.deepEqual(set('future', 1), end);
  assert.equal(set('ack', 0).pins.left, 0xc1);
  assert.deepEqual(set('ack', 16), end);
  assert.equal(set('columns', 41).pins.ninth, 0xc2);

  reset();
  set('program', 1);
  assert.equal(seek(1628).pins.addr, 0xc060);
  assert.equal(seek(1747).pins.speaker, 1);
  assert.equal(seek(1796).pins.addr, 0xc600);
  assert.equal(seek(1910).pins.addr, 0xc0e9);
  assert.equal(seek(1966).pins.addr, 0xc0ec);
  assert.equal(seek(2078).pins.addr, 0xc0e8);
  assert.equal(seek(2141).pins.speaker, 0);
  assert.equal(seek(99999).ticks, 2200);
  assert.equal(set('program', 2).ticks, 2200);
  const terminal = seek(99999);
  assert.equal(terminal.ticks, config.limit);
  assert.ok(terminal.text?.includes('>AB'));
  assert.ok(terminal.ended);
  assert.equal(set('stride', 40).pins.ninth, 0xb2);
  assert.deepEqual(set('stride', 128), terminal);
  assert.deepEqual(set('program', 0), end);
  assert.deepEqual(reset(), initial);
  console.log('PASS Apple II reset, serial input, bus, keyboard, I/O, terminal, replay and bounds');
} finally {
  m.close();
}
