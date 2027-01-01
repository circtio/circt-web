import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { parseIrMeta } from '../../../app/core/lib/ir_meta_utils';
import { sampleTensor } from '../../../app/components/processors/tensor';
import { ProcessorBoard } from '../../../app/components/processors/board';

const load = (path: string) => readFileSync(new URL('../../../assets/' + path, import.meta.url));

function model(id: string) {
  const wasm = load('pkg/' + id + '_verilator.wasm');
  const ir = load('processors/' + id + '/ports.json').toString();
  const instance = new WebAssembly.Instance(new WebAssembly.Module(wasm), createWasmImportObject());
  const sim = new WasmIrSimulator(instance, ir, 'verilator');
  const pins = parseIrMeta(ir);
  assert.deepEqual(sim.output_names(), pins.names);
  for (const [index, name] of pins.names.entries()) {
    assert.equal(sim.get_signal_idx(name), index);
    assert.equal(sim.signal_width(name), pins.widths.get(name));
  }
  return sim;
}

test('nv_small chains five layers and writes the ten MNIST scores to AXI', { timeout: 180000 }, t => {
  const sim = model('nvdla');
  t.after(() => sim.destroy());
  const { processor_reset: reset, processor_run: run } = sim.instance.exports;
  // From the independent quantized software model, one test image per class.
  const scores = [
    [40, -63, -12, -39, -30, -13, 7, -41, -10, 5],
    [-20, 36, -11, -38, 0, -16, -8, -5, -11, -10],
    [-6, -17, 68, -16, -30, -81, -35, -45, -27, -53],
    [-30, -55, -18, 28, -47, -3, -63, -33, -3, -3],
    [-46, -34, -20, -56, 63, -37, -17, -29, -10, 20],
    [-56, -100, -60, -36, -69, 48, 21, -78, 18, -9],
    [23, -94, -34, -45, -28, 6, 62, -95, 11, -21],
    [-32, -19, 9, 5, -51, -39, -92, 64, -14, 1],
    [-9, -71, 7, -4, -42, -20, -31, -68, 53, 5],
    [-41, -45, -27, -15, -3, -16, -59, -14, -10, 42]
  ];
  for (const [digit, expected] of scores.entries()) {
    assert.equal(reset(sim.ctx, 3 + digit), 1);
    assert.equal(sim.peek('digit'), 15);
    assert.equal(sim.peek('layers_done'), 0);
    let previous = 0;
    const milestones = [[25073, 4608], [30971, 6544], [35223, 7840], [37159, 8224]];
    for (const [i, [clock, checked]] of milestones.entries()) {
      assert.equal(run(sim.ctx, clock - previous), clock - previous);
      assert.equal(sim.peek('layers_done'), i + 1);
      assert.equal(sim.peek('checked'), checked);
      assert.equal(sim.peek('status'), 0);
      assert.equal(sim.peek('digit'), 15);
      assert.equal(sim.peek('irq'), 0);
      previous = clock;
    }
    assert.equal(run(sim.ctx, 5000), 39455 - previous);
    const result = { status: 1, layers_done: 5, digit, checked: 8240, irq: 1, csb_writes: 378,
      reads: 3756, writes: 1030, failure: 0 };
    for (const [signal, value] of Object.entries(result)) assert.equal(sim.peek(signal), value, signal);
    assert.deepEqual(Array.from(Int8Array.from(sim.memory_read(0x7000, 10))), expected);
  }
});

test('a custom image is copied on reset and can change the result without a label', { timeout: 60000 }, t => {
  const sim = model('nvdla');
  t.after(() => sim.destroy());
  const board = new ProcessorBoard(sim, 'nvdla', 3);
  const pixelData = () => {
    const words = sim.memory_read(0, 28 * 28 * 8);
    return Uint8Array.from({ length: 784 }, (_, i) => words[8 * i] * 2);
  };
  const zero = pixelData();
  board.reset(10);
  const seven = Buffer.from(pixelData());
  assert.throws(() => board.reset(13), /image/i);
  assert.throws(() => board.reset(13, new Uint8Array(783)), /image/i);
  assert.throws(() => board.reset(0, seven), /image/i);
  for (const [image, digit] of [[zero, 0], [seven, 7]] as const) {
    board.reset(13, image);
    assert.equal(sim.peek('sample_index'), 65535);
    const previous = new Uint8Array(image);
    image.fill(0);
    board.reset();
    assert.deepEqual(pixelData(), previous);
    assert.equal(board.run(50000, false), 39455);
    assert.equal(board.finished, 'passed');
    assert.equal(sim.peek('digit'), digit);
  }
  board.reset(6);
  assert.equal(sim.peek('sample_index'), 18);
  assert.throws(() => board.reset(13), /image/i);
});

test('nv_small writes all 512 bytes before the SDP interrupt for every filter', { timeout: 120000 }, t => {
  const sim = model('nvdla');
  t.after(() => sim.destroy());
  const { processor_reset: reset, processor_run: run } = sim.instance.exports;
  assert.equal(reset(sim.ctx, 14), 0);
  for (const [variant, row] of [
    [8, 8, 8, 48, 48, 8, 8, 8],
    [40, -16, -96, 127, 127, -96, -16, 40],
    [24, 16, -64, 127, 127, -64, 16, 24]
  ].entries()) {
    assert.equal(reset(sim.ctx, variant), 1);
    assert.equal(sim.peek('coverage_lo'), 0);
    assert.equal(sim.peek('coverage_hi'), 0);
    assert.equal(sim.peek('filter'), variant);
    assert.deepEqual(sim.memory_read(0x800, 512), new Uint8Array(512));
    assert.equal(run(sim.ctx, 8297), 8297);
    assert.equal(sim.peek('flushed'), 0);
    assert.equal(run(sim.ctx, 1), 1);
    assert.equal(sim.peek('flushed'), 1);
    assert.equal(run(sim.ctx, 681), 681);
    assert.equal(sim.peek('started'), 8453);
    assert.equal(sim.peek('csb_writes'), 70);
    assert.equal(sim.peek('writes'), 0);
    assert.equal(run(sim.ctx, 1), 1);
    assert.equal(sim.peek('coverage_lo'), 1);
    assert.equal(sim.peek('writes'), 1);
    assert.equal(run(sim.ctx, 691), 691);
    assert.equal(sim.peek('status'), 0);
    assert.equal(run(sim.ctx, 10000), 1);
    assert.equal(run(sim.ctx, 1), 0);
    const result = { status: 1, cycles: 9672, reads: 144, writes: 64, checked: 512, irq: 1, failure: 0,
      coverage_lo: 0xffffffff, coverage_hi: 0xffffffff };
    for (const [signal, value] of Object.entries(result)) assert.equal(sim.peek(signal), value, signal);
    const mem = sim.memory_read(0, 0xa00);
    const tensor = sampleTensor(mem, sim.peek('coverage_lo'), sim.peek('coverage_hi'));
    assert.deepEqual(tensor.output.slice(0, 8), row);
    for (let k = 0; k < 8; ++k) {
      const slice = sampleTensor(mem, 0xffffffff, 0xffffffff, 6, k);
      for (let i = 0; i < 64; ++i) {
        assert.equal(slice.output[i], Math.max(-128, Math.min(127, slice.dot(i))));
      }
    }
  }
});

// Independent native runs with the same boot image and memory latency.
// The completion cycle must be invariant under batching, including overshoot.
const shortRuns = {
  boom: [
    { cycles: 461, recoveries: 12, pattern: 0x55555555 },
    { cycles: 509, recoveries: 19, pattern: 0x0000ffff },
    { cycles: 583, recoveries: 26, pattern: 0x96a53cc3 }
  ].map(row => ({ ...row, commits: 188, pixels: 32, stores: 2, result: 16, check: 17 })),
  sparc_t2: [
    { cycles: 422, enabled: 3, dual_picks: 0, stores: 4 },
    { cycles: 418, enabled: 17, dual_picks: 6, stores: 4 },
    { cycles: 525, enabled: 255, dual_picks: 97, stores: 16 }
  ].map(row => ({ ...row, picked: row.enabled, drawn: row.enabled, inverted: row.enabled })),
  a2o: [15, 3].map(span => ({
    cycles: 1190, span, groups: 16, multiplies: 64, stores: 2, result: 0x797ebd01, check: 0x797ebd02
  }))
};

for (const [id, variants] of Object.entries(shortRuns)) {
  test(id + ' executes each ROM in the corresponding Verilated hardware', { timeout: 60000 }, t => {
    const sim = model(id);
    t.after(() => sim.destroy());
    const { processor_reset: reset, processor_run: run } = sim.instance.exports;
    assert.equal(reset(sim.ctx, variants.length), 0);
    for (const [index, expected] of variants.entries()) {
      assert.equal(reset(sim.ctx, index), 1);
      assert.equal(sim.peek('cycles'), 0);
      assert.equal(sim.peek('status'), 0);
      assert.equal(run(sim.ctx, 1), 1);
      assert.equal(run(sim.ctx, expected.cycles - 2), expected.cycles - 2);
      assert.equal(sim.peek('status'), 0);
      assert.equal(run(sim.ctx, 30000), 1);
      assert.equal(run(sim.ctx, 1), 0);
      for (const [name, value] of Object.entries({ ...expected, status: 1 })) {
        assert.equal(sim.peek(name), value, name + ' variant ' + index);
      }
      if (id === 'sparc_t2' && index === 2) {
        assert.equal(sim.peek('rows_lo'), 0x18244281);
        assert.equal(sim.peek('rows_hi'), 0x81422418);
        assert.equal(sim.peek('inverse_lo'), 0xe7dbbd7e);
        assert.equal(sim.peek('inverse_hi'), 0x7ebddbe7);
      }
    }
  });
}

test('T1 advances physical events and can restart from the same preload', { timeout: 120000 }, t => {
  const sim = model('sparc_t1');
  t.after(() => sim.destroy());
  const { processor_reset: reset, processor_run: run } = sim.instance.exports;
  for (let i = 0; i < 2; ++i) {
    assert.equal(reset(sim.ctx, 0), 1);
    assert.equal(sim.peek('cycles'), 0);
    assert.equal(sim.peek('pad_events'), 0);
    // The worker must yield during cold reset, before the first CMP edge.
    assert.equal(run(sim.ctx, 2, 1), 0);
    assert.equal(sim.peek('pad_events'), 64);
    assert.equal(sim.peek('cycles'), 0);
    assert.equal(sim.peek('good'), 0);
    assert.equal(sim.peek('status'), 0);
  }
});

test('T1 reaches 32 good traps and validates all 129 L2 bytes', {
  skip: !process.env.CIRCT_WEB_CHIP8_FULL, timeout: 3600000
}, t => {
  const sim = model('sparc_t1');
  t.after(() => sim.destroy());
  const { processor_reset: reset, processor_run: run } = sim.instance.exports;
  assert.equal(reset(sim.ctx, 0), 1);
  for (const [target, expected] of [
    [22398, { arrived: 0xffffffff, left: 0 }],
    [22527, { left: 0 }],
    [27040, { good: 0xffffffff, stores: 128, status: 0 }],
    [27168, { good: 0xffffffff, checked: 129, barrier: 32, retired: 21053, dram_reads: 18, status: 1 }]
  ] as const) {
    const count = target - sim.peek('cycles');
    assert.equal(run(sim.ctx, count), count);
    for (const [name, value] of Object.entries(expected)) assert.equal(sim.peek(name), value, name);
  }
  assert.equal(run(sim.ctx, 10), 0);
});
