import assert from 'node:assert/strict';
import test from 'node:test';
import { Ao486Pc } from '../../../app/components/ao486/pc';
import { board, input, out, word } from './cpu_fixture';

test('AO486 CPU-only runs the entire guest program in one WASM batch', t => {
  const { sim, pc, run } = board(t);
  const calls: number[] = [];
  const batch = sim.runner_run_cycles.bind(sim);
  sim.runner_run_cycles = (n, ...args) => {
    calls.push(n);
    return batch(n, ...args);
  };
  run([...out(0x21, 0x5f), ...input(0x21, 0x8000)]);
  assert.equal(pc.ram[0x8000], 0x5f);
  assert.deepEqual(calls, [4096]);
  assert.equal(typeof sim.instance.exports.runner_run, 'function');
  assert.equal(sim.runnerCaps()?.memSpaces, 0); // Memory is shared with the worker directly.
  assert.equal(sim.instance.exports.ao486_low, undefined);
  assert.equal(sim.instance.exports.ao486_high, undefined);
});

test('the CPU rejects short boot media before mounting and detects an incomplete batch', t => {
  const { sim, pc } = board(t);
  for (const file of ['boot0', 'boot1', 'disk']) {
    assert.throws(() => new Ao486Pc(sim, { ...pc.media, [file]: Uint8Array.of(1) }), /Expected/);
  }
  sim.runner_run_cycles = () => null;
  assert.throws(() => pc.run(512), /advance/);
});

test('invalid clock counts cannot advance the AO486 CPU before failing', t => {
  const { sim, pc } = board(t);
  for (const count of [-1, 1.5, NaN, 0x100000001]) assert.throws(() => pc.run(count), RangeError);
  pc.run(1);
  assert.equal(sim.peek('rst_n'), 0);
});

test('AO486 holds reset a full cycle and delays a cache line fill by two cycles', t => {
  const { sim, pc, load } = board(t);
  load([]);
  pc.run(1);
  assert.equal(sim.peek('rst_n'), 0);
  pc.run(1);
  assert.equal(sim.peek('rst_n'), 1);
  for (let i = 0; i < 256 && !sim.peek('avm_read'); i++) pc.run(1);
  assert.equal(sim.peek('avm_read'), 1);
  assert.equal(sim.peek('avm_burstcount'), 8);
  assert.equal(sim.peek('avm_address') * 4, 0xfffe0);
  // The request seen on the rising edge is sampled at the next low edge.
  const replies = Array.from({ length: 11 }, () => {
    pc.run(1);
    return sim.peek('avm_readdatavalid') ? sim.peek('avm_readdata') >>> 0 : -1;
  });
  assert.deepEqual(replies, [-1, -1, 0xffffffff, 0, 0, 0, 0x2000ea, 0, 0, 0, -1]);
});

test('AO486 honors CPU byte lanes, ROM protection and active page', t => {
  const { pc, run } = board(t);
  run([
    0xb8, 0, 0xb8, 0x8e, 0xc0, // ES = B800h
    0x26, 0x66, 0xc7, 6, 0, 0, 0xff, 0xff, 0xff, 0xff,
    0x26, 0xc6, 6, 1, 0, 0x22, 0x26, 0xc6, 6, 3, 0, 0x55,
    0xb8, 0, 0xf0, 0x8e, 0xc0, // ES = F000h
    0x26, 0xc6, 6, 0xf0, 0xff, 0x99,
    0x26, 0x66, 0xa1, 0xe0, 0xff, 0x66, 0xa3, 0x00, 0x80
  ]);
  assert.deepEqual([...pc.screen().slice(0, 4)], [255, 0x22, 255, 0x55]);
  assert.equal(pc.ram[0xffff0], 0xea);
  assert.deepEqual([...pc.read(0x8000, 4)], [255, 255, 255, 255]);
  assert.equal(pc.write(0xbffff, Uint8Array.of(42, 43)), false);
  assert.equal(pc.ram[0xbffff], 0);
  assert.equal(pc.write(0x1000000, Uint8Array.of(1)), false);
  assert.equal(pc.write(0x462, Uint8Array.of(1)), true);
  assert.equal(pc.write(0x452, Uint8Array.of(45)), true);
  assert.equal(pc.screen()[0], 0);
  assert.equal(pc.screen()[4000], 45);
});

test('AO486 acknowledges I/O on the next cycle, once per request', t => {
  const { sim, pc, load } = board(t);
  load([...out(0x21, 0x5f), ...input(0x21, 0x8000)]);
  const outputs: number[][] = [], inputs: number[][] = [];
  for (let i = 0; i < 512; i++) {
    pc.run(1);
    const write = [sim.peek('io_write_do'), sim.peek('io_write_done')];
    const read = [sim.peek('io_read_do'), sim.peek('io_read_done')];
    if (write.some(Boolean)) outputs.push(write);
    if (read.some(Boolean)) inputs.push([...read, sim.peek('io_read_data')]);
  }
  assert.deepEqual(outputs, [[1, 0], [1, 0], [0, 1]]);
  assert.deepEqual(inputs, [[1, 0, 0], [1, 0, 0], [0, 1, 0x5f]]);
  assert.equal(pc.ram[0x8000], 0x5f);
});

test('AO486 restores the POST vectors only once on the public EIP handoff', t => {
  const { pc, sim, load } = board(t);
  const saved = pc.ram[0];
  // Clear the first vector, jump into the post-init helper and stay there.
  pc.write(0x8bf3, Uint8Array.of(0xeb, 0xfe));
  load([0xc6, 6, 0, 0, 0, 0xea, ...word(0x8bf3), 0, 0]);
  for (let i = 0; i < 512 && sim.peek('trace_wr_eip') !== 0x8bf3; i++) pc.run(1);
  assert.equal(sim.peek('trace_wr_eip'), 0x8bf3);
  assert.equal(pc.ram[0], saved);
  pc.ram[0] ^= 0xff;
  pc.run(128);
  assert.equal(pc.ram[0], saved ^ 0xff, 'the restored guest IVT must remain writable');
});
