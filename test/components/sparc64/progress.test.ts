import assert from 'node:assert/strict';
import test from 'node:test';
import { readSparcProgress } from '../../../app/components/sparc64/progress';

function frame() {
  // The mailbox and table are slices of a single worker reply.
  const bytes = new Uint8Array(200);
  const view = new DataView(bytes.buffer);
  const operands = [3n, 6n, 7n, 0n, 10n, 12n, 16n, 21n];
  operands.forEach((value, i) => view.setBigUint64(128 + i * 8, value));
  let writes = 0;
  function store(address: number, value: bigint) {
    const offset = address - 0x1000;
    view.setBigUint64(offset, value);
    writes |= 1 << (offset / 8);
  }
  function sample(reads = 0, cycles = 0, faults = 0) {
    return readSparcProgress(bytes.subarray(0, 128), bytes.subarray(128, 192), reads, faults, cycles, writes, 50);
  }
  return { view, operands, store, sample };
}

test('only acknowledged reads contribute to each strand’s running sum', () => {
  const { store, sample, operands } = frame();
  const initial = sample();
  assert.equal(initial.status, 'pending');
  assert.equal(initial.result, null);
  assert.deepEqual(initial.cores[0], {
    strand: null, inputs: operands.slice(0, 4), readMask: 0, count: 0, sum: null, partial: null, reduction: null
  });
  store(0x1040, 0xff00_0000_0000_c001n);
  store(0x1060, 0x401n);
  const [first, second] = sample(0b1010_0001).cores;
  assert.equal(first.strand, 0);
  assert.equal(first.sum, 9n);
  assert.equal(second.strand, 4);
  assert.equal(second.count, 2);
  assert.equal(second.readMask, 10);
  assert.equal(second.sum, 12n ** 2n + 21n ** 2n);
  assert.equal(second.partial, null);
  assert.equal(sample(8).cores[0].sum, 0n);
});

test('separate stores publish partials, both reductions and a result before guest completion', () => {
  const { sample, store } = frame();
  store(0x1048, 94n);
  assert.equal(sample(0xff).cores[1].partial, null);
  store(0x1068, 941n);
  store(0x1070, 1035n);
  const [first, second] = sample(0xff).cores;
  assert.equal(first.partial, 94n);
  assert.equal(first.reduction, null);
  assert.equal(second.partial, 941n);
  assert.equal(second.reduction, 1035n);
  store(0x1050, 1035n);
  store(0x1008, 1035n);
  assert.equal(sample(0xff).result, 1035n);
  assert.equal(sample(0xff).status, 'pending');
  store(0x1000, 1n);
  assert.equal(sample(0xff, 50).status, 'passed');
  assert.equal(sample(0xff, 50, 1).status, 'failed');
});

test('guest failure, timeout and a parked core never produce an inferred success', () => {
  const { view, sample, store } = frame();
  view.setBigUint64(0, 1n); // Prior RAM contents without a matching store.
  store(0x1040, 1n);
  store(0x1048, 94n);
  assert.equal(sample(15, 49).status, 'pending');
  assert.equal(sample(15, 50).status, 'timeout');
  assert.equal(sample(15, 50).cores[1].strand, null);
  store(0x1008, 0n);
  store(0x1000, 0xffff_ffff_ffff_ffffn);
  assert.equal(sample().result, 0n);
  assert.equal(sample().status, 'failed');
});

test('SPARC arithmetic wraps to 64 bits and a missing operand stays unknown', () => {
  const { view, sample } = frame();
  view.setBigUint64(128, 0xffff_ffff_ffff_ffffn);
  assert.equal(sample(3).cores[0].sum, 37n);
  const empty = new Uint8Array();
  const missing = readSparcProgress(empty, empty, 1, 0, 500, 0xffff);
  assert.equal(missing.status, 'pending');
  assert.equal(missing.result, null);
  assert.equal(missing.cores[0].sum, null);
});
