import assert from 'node:assert/strict';
import test from 'node:test';
import { Ao486System } from '../../../app/components/ao486/system';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';

function board() {
  const media = {
    boot0: new Uint8Array(65536).fill(1),
    boot1: new Uint8Array(32768).fill(2),
    disk: new Uint8Array(1474560).fill(3)
  };
  const memory = new WebAssembly.Memory({ initial: 32 });
  const ram = new Uint8Array(memory.buffer);
  const calls: number[] = [];
  let cursor = 8192;
  const keys: number[] = [];
  const disableStartup: number[] = [];
  const wasm = {
    memory,
    sim_wasm_alloc(bytes: number) {
      const start = cursor;
      cursor += bytes;
      return start;
    },
    sim_wasm_dealloc(ptr: number, bytes: number) {
      assert.equal(cursor, ptr + bytes);
      cursor = ptr;
    },
    ao486_mount(_ctx: number, boot0: number, boot1: number, disk: number, disable: number) {
      disableStartup.push(disable);
      assert.deepEqual([ram[boot0], ram[boot1], ram[disk + media.disk.length - 1]], [1, 2, 3]);
      return 1;
    },
    ao486_screen: () => 128,
    ao486_key(_ctx: number, key: number) {
      if (key > 127) return -1;
      if (keys.length >= 1) return 0;
      keys.push(key);
      return 1;
    },
    ao486_read_memory(_ctx: number, addr: number, dest: number, count: number) {
      assert.equal(addr, 0xb8000);
      ram.set(ram.subarray(128, 128 + count), dest);
      return count;
    }
  };
  const sim = Object.assign(Object.create(WasmIrSimulator.prototype), {
    e: wasm, instance: { exports: wasm }, ctx: 1,
    runner_run_cycles(ticks: number) { calls.push(ticks); return { cycles_run: ticks }; },
    reset() { calls.push(-1); keys.length = 0; }
  }) as WasmIrSimulator;
  return { media, sim, keys, ram, calls, wasm, disableStartup, cursor: () => cursor };
}

test('the full board defaults to a startup key and passes the opt-out into WASM', () => {
  const { media, sim, disableStartup } = board();
  new Ao486System(sim, media);
  new Ao486System(sim, media, false);
  assert.deepEqual(disableStartup, [0, 1]);
});

test('the AO486 system verifies media sizes before calling WASM and fails closed on incompatible boards', () => {
  const { media, sim, wasm, cursor } = board();
  let mounts = 0;
  wasm.ao486_mount = () => { mounts++; return 0; };
  for (const name of ['boot0', 'boot1', 'disk']) {
    assert.throws(() => new Ao486System(sim, { ...media, [name]: new Uint8Array(1) }), /Expected/);
  }
  assert.equal(mounts, 0);
  assert.throws(() => new Ao486System(sim, media), /mount/);
  assert.equal(cursor(), 8192);
  sim.instance.exports = {};
  assert.throws(() => new Ao486System(sim, media), /ao486_mount/);
});

test('the board runs one WASM batch, retries a full PS/2 queue in order and discards pending keys on reset', () => {
  const { media, sim, calls, keys } = board();
  const system = new Ao486System(sim, media);
  for (const byte of [65, 255, 66, 67, 68]) system.enqueue(byte);
  assert.deepEqual(keys, [65]);
  keys.length = 0;
  for (const count of [-1, 1.5, NaN, 0x100000001]) assert.throws(() => system.run(count), RangeError);
  assert.deepEqual(calls, []);
  assert.deepEqual(keys, []);
  system.run(1234);
  assert.deepEqual(keys, [66]);
  system.reset();
  system.run(100);
  assert.deepEqual(keys, []);
  assert.deepEqual(calls, [1234, -1, 100]);
  sim.runner_run_cycles = () => null;
  assert.throws(() => system.run(1), /advance/);
});

test('the board copies VGA text, cursor and mapped memory out of WASM before transfer', () => {
  const { media, sim, ram, cursor } = board();
  const system = new Ao486System(sim, media);
  ram.set([65, 31], 128);
  ram.set([3, 4], 128 + 4000);
  const page = system.screen();
  const bytes = system.read(0xb8000, 2);
  ram.fill(0);
  assert.equal(cursor(), 8192);
  assert.equal(page.length, 4002);
  assert.deepEqual([...page.slice(0, 2)], [65, 31]);
  assert.deepEqual([...page.slice(-2)], [3, 4]);
  assert.deepEqual([...bytes], [65, 31]);
});
