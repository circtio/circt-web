import assert from 'node:assert/strict';
import test from 'node:test';
import { assemble } from '../../../../app/components/editor/assembler';
import {
  addressWindow, memoryRegion, programCounters, SampleHistory, signalPath
} from '../../../../app/components/overview/lib/live_panels';

function pins(initial: Record<string, number>) {
  const reads: string[] = [];
  return {
    values: initial, reads,
    has_signal: (name: string) => Object.hasOwn(initial, name),
    peek(name: string) { reads.push(name); return initial[name]; }
  };
}

test('preview regions select the machine display or RV32 RAM, without touching control registers', () => {
  assert.equal(memoryRegion('generic'), undefined);
  for (const id of ['ao486', 'ao486_cpu'] as const) {
    const region = memoryRegion(id)!;
    assert.equal(region.address, 0xb8000);
    assert.equal(region.length, 4000);
  }
  assert.equal(memoryRegion('apple2')!.address, 0x400);
  assert.equal(memoryRegion('apple2', true)!.address, 0x2000);
  assert.equal(memoryRegion('mos6502')!.address, 0x400);
  assert.equal(memoryRegion('mos6502', true)!.address, 0x2000);
  assert.equal(memoryRegion('cpu')!.address, 0x800);
  assert.equal(memoryRegion('gameboy')!.address, 0x8000);
  assert.equal(memoryRegion('sparc64')!.address, 0x2000);
  for (const id of ['riscv', 'riscv_linux', 'riscv_pipeline'] as const) {
    assert.equal(memoryRegion(id)!.address, 0x80000000);
  }
});

test('navigation respects partial pages, unsigned RV32 addresses and PC following until manually paged', () => {
  const region = { address: 0x80000000, length: 85 };
  assert.deepEqual(addressWindow(region, 32, [0x80000028]), {
    offset: 32, address: 0x80000020, length: 32, previous: true, next: true
  });
  assert.deepEqual(addressWindow(region, 32, [0x80000028], 0), {
    offset: 0, address: 0x80000000, length: 32, previous: false, next: true
  });
  assert.deepEqual(addressWindow(region, 32, [], 999), {
    offset: 64, address: 0x80000040, length: 21, previous: true, next: false
  });
  assert.equal(addressWindow(region, 64, [0x80000010], 32).offset, 0);
  assert.equal(addressWindow(region, 32, [0x70000000, 0x80000052]).offset, 64);
});

test('program RAM uses physical image addresses and a live PC, never a segment offset', () => {
  const image = assemble('ao486_cpu', 'org 100h\nstart: mov al, 42\n hlt');
  const region = memoryRegion('ao486_cpu', false, image)!;
  assert.equal(region.address, 0x20100);
  assert.equal(region.length, 3);
  const sim = pins({ trace_wr_eip: 0x102 });
  assert.deepEqual(programCounters('ao486_cpu', sim), []);
  assert.deepEqual(programCounters('ao486_cpu', sim, { pc: 0x20102 }), [0x20102]);
  assert.deepEqual(programCounters('sparc64', sim, {
    pc: 0x10044, pcs: [0x10008, 0x10044]
  }), [0x10044, 0x10008]);
  assert.deepEqual(programCounters('sparc64', sim, { pcs: [0, 4] }), [0, 4]);
  assert.deepEqual(sim.reads, []);
  assert.deepEqual(programCounters('riscv_linux', pins({ debug_pc: 0xc0000010, inst_addr: 0x80400010 })), [0x80400010]);
  assert.deepEqual(programCounters('riscv_pipeline', pins({
    inst_addr: 0x80000014, ex_pc: 0, ex_is_bubble: 1
  })), [0x80000014]);
  assert.deepEqual(programCounters('cpu', pins({ pc_out: 0 })), [0]);
  assert.deepEqual(programCounters('gameboy', pins({ debug_pc: 0x150 })), [0x150]);
});

test('stock W1 shows only valid execute addresses in the physical memory window', () => {
  const sim = pins({
    core0_execute_valid: 1, core0_execute_pc_hi: 0, core0_execute_pc_lo: 0x10000,
    core1_execute_valid: 0, core1_execute_pc_hi: 1, core1_execute_pc_lo: 0x10008
  });
  assert.deepEqual(programCounters('sparc64', sim), [0x10000]);
  sim.values.core1_execute_valid = 1;
  assert.deepEqual(programCounters('sparc64', sim), [0x10000]);
  sim.values.core1_execute_pc_hi = 0;
  assert.deepEqual(programCounters('sparc64', sim), [0x10000, 0x10008]);
});

test('sample history records observed values once per cycle and drops old, removed and reset samples', () => {
  const sim = pins({ gate: 0, bus: 0xffffffff, other: 1 });
  const watches = new Map([['gate', { width: 1 }], ['bus', { width: 32 }]]);
  const history = new SampleHistory();
  history.capture(sim, watches, 0);
  history.capture(sim, watches, 0);
  assert.equal(history.view().cycles.length, 1);
  for (let i = 1; i < 66; i++) {
    sim.values.gate = i % 2;
    sim.values.bus = 0x80000000 + i;
    history.capture(sim, watches, i * 1000);
  }
  const { cycles, lanes } = history.view();
  assert.equal(cycles.length, 48);
  assert.equal(cycles[0], 18000);
  assert.equal(cycles.at(-1), 65000);
  assert.deepEqual(lanes[0].samples.slice(-3), [1, 0, 1]);
  assert.equal(lanes[1].samples.at(-1), 0x80000041);
  history.capture(sim, watches, 0);
  assert.deepEqual(history.view().cycles, [0]);
  watches.delete('gate');
  watches.set('other', { width: 1 });
  history.capture(sim, watches, 5);
  assert.deepEqual(history.view().cycles, [5]);
  assert.deepEqual(history.view().lanes.map(l => l.name), ['bus', 'other']);
});

test('sample preview skips unavailable, released and over-wide pins and bounds read count', () => {
  const sim = {
    ...pins({ inst_data: 0, data_rdata: 0, wide: 1, ok: 7 }),
    features: { sampledPins: true }, runner_kind: () => 'riscv'
  };
  const watches = new Map(['inst_data', 'data_rdata', 'missing', 'wide', 'ok'].map(name =>
    [name, { width: name === 'wide' ? 64 : 32 }]));
  const history = new SampleHistory();
  history.capture(sim, watches, 8);
  assert.deepEqual(sim.reads, ['ok']);
  sim.reads.length = 0;
  history.capture({ ...sim, features: { sampledPins: true, settledBus: true } }, watches, 9);
  assert.deepEqual(sim.reads, ['inst_data', 'data_rdata', 'ok']);
  for (let n = 0; n < 100; n++) {
    sim.values['q' + n] = 1;
    watches.set('q' + n, { width: 1 });
  }
  sim.reads.length = 0;
  history.capture(sim, watches, 9);
  assert.ok(sim.reads.length <= 10);
});

test('digital edges and bus crossings come only from observed changes', () => {
  assert.equal(signalPath([], 1), '');
  assert.doesNotMatch(signalPath([1, 1, 1], 1), /V/);
  assert.equal(signalPath([0, 1, 1, 0], 1).match(/V/g)?.length, 2);
  assert.doesNotMatch(signalPath([2, 2], 8), /L/);
  assert.equal(signalPath([2, 7], 8).match(/L/g)?.length, 2);
});
