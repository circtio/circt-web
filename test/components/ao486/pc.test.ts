import test from 'node:test';
import assert from 'node:assert/strict';
import { Ao486Pc } from '../../../app/components/ao486/pc';
import type { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';

function fixture() {
  const pins: Record<string, number> = {};
  const names: string[] = [];
  const inputs: number[][] = [];
  let low = 0, high = 0;
  const sim = {
    ctx: 1,
    get_signal_idx(name: string) { return names.push(name) - 1; },
    instance: { exports: {
      ao486_read: (_: number, idx: number) => pins[names[idx]] || 0,
      ao486_low: (_: number, ...args: number[]) => { inputs.push(args); return low; },
      ao486_high: () => high
    } }
  } as unknown as WasmIrSimulator;
  const pc = new Ao486Pc(sim, {
    boot0: new Uint8Array(65536).fill(0xfe),
    boot1: new Uint8Array(32768),
    disk: new Uint8Array(1440 * 1024)
  });
  return { pc, pins, inputs, run(n: number, lo = 0, hi = 0) { low = lo; high = hi; pc.run(n); } };
}

test('AO486 restores the POST vectors once from either public EIP output', () => {
  for (const name of ['trace_arch_eip', 'trace_wr_eip']) {
    const { pc, pins, run } = fixture();
    const before = pc.ram[0];
    pc.ram[0] ^= 0xff;
    run(2);
    assert.notEqual(pc.ram[0], before);
    pins[name] = 0x8bf3;
    run(1);
    assert.equal(pc.ram[0], before, name);
    pc.ram[0] ^= 0xff;
    run(1);
    assert.notEqual(pc.ram[0], before, 'leave the guest interrupt table intact after POST');
  }
});

test('AO486 holds reset a full cycle and delays a cache line fill by two cycles', () => {
  const { pc, pins, run, inputs } = fixture();
  pins.avm_address = 0x2000;
  pins.avm_burstcount = 8;
  pc.ram.fill(0xff, 0x8000, 0x8004);
  pc.ram[0x8004] = 21;
  run(2, 2);
  run(10);
  assert.deepEqual(inputs.map(input => input[0]), [1, ...Array(11).fill(0)]);
  assert.deepEqual(inputs.map(input => input[2]), [-1, -1, -1, 0xffffffff, 21, 0, 0, 0, 0, 0, 0, -1]);
});

test('AO486 honors byte lanes, both write phases, ROM protection and active page', () => {
  const { pc, pins, run } = fixture();
  run(1);
  pins.avm_address = 0xb8000 / 4;
  pins.avm_writedata = 0xffffffff;
  pins.avm_byteenable = 5;
  run(1, 1);
  pins.avm_byteenable = 10;
  pins.avm_writedata = 0x55112233;
  run(1, 0, 1);
  assert.deepEqual(Array.from(pc.screen().slice(0, 4)), [255, 0x22, 255, 0x55]);
  pc.ram[0x462] = 1;
  pc.ram[0x452] = 45;
  assert.equal(pc.screen()[0], 0);
  assert.equal(pc.screen()[4000], 45);
  pins.avm_address = 0xf0000 / 4;
  run(1, 1);
  assert.equal(pc.ram[0xf0001], 0xfe);
});

test('AO486 acknowledges I/O on the next cycle, once per request', () => {
  const { pins, run, inputs } = fixture();
  run(1);
  pins.io_write_address = 0x21;
  pins.io_write_length = 1;
  pins.io_write_data = 0x5f;
  run(2, 8);
  pins.io_read_address = 0x21;
  pins.io_read_length = 1;
  run(3, 4);
  assert.deepEqual(inputs.map(input => input[4]), [0, 0, 1, 0, 0, 0]);
  assert.deepEqual(inputs.map(input => input[3]), [-1, -1, -1, -1, 0x5f, -1]);
});
