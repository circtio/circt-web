import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { parseIrMeta } from '../../../app/core/lib/ir_meta_utils';
import { sampleTensor } from '../../../app/components/processors/tensor';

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

test('nv_small writes all 512 bytes before the SDP interrupt for every filter', { timeout: 120000 }, t => {
  const sim = model('nvdla');
  t.after(() => sim.destroy());
  const { processor_reset: reset, processor_run: run } = sim.instance.exports;
  assert.equal(reset(sim.ctx, 3), 0);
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
