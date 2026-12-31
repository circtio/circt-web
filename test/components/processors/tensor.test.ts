import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleTensor } from '../../../app/components/processors/tensor';

test('the NVDLA display reads real signed lanes and waits for the AXI store', () => {
  const memory = new Uint8Array(0xa00).fill(0);
  memory[0] = 48;
  memory[8] = 8;
  memory[0x400 + 4 * 64] = 8;
  memory[0x400 + 5 * 64] = 255;
  memory[0x800] = 127;
  memory[0x800 + 63 * 8] = 128;
  const pending = sampleTensor(memory, 0, 0);
  assert.equal(pending.output[0], null);
  assert.equal(pending.output[63], null);
  assert.deepEqual(pending.kernel, [0, 0, 0, 0, 8, -1, 0, 0, 0]);
  const stored = sampleTensor(memory, 1, 0x80000000);
  assert.equal(stored.output[0], 127);
  assert.equal(stored.output[63], -128);
  assert.equal(stored.output[1], null);
  assert.equal(stored.dot(0), 376);
  assert.equal(stored.dot(63), 0);
  // A wrong result must be visible, even if the mathematical answer is 127.
  memory[0x800] = 55;
  assert.equal(sampleTensor(memory, 1, 0).output[0], 55);
});

test('zero padding keeps edges from wrapping into an adjacent row', () => {
  const memory = new Uint8Array(0xa00).fill(0);
  memory[7 * 8] = 12;
  memory[0x400 + 3 * 64] = 255;
  assert.equal(sampleTensor(memory, 0, 0).dot(8), 0);
  assert.throws(() => sampleTensor(memory.subarray(0, 4), 0, 0), /memory/);
});

test('an NVDLA kernel slice shows one contribution while the sum includes every input channel', () => {
  const memory = new Uint8Array(0xa00);
  memory[0] = 10;
  memory[6] = 253; // −3
  const center = 0x400 + 4 * 64 + 7 * 8;
  memory[center] = 2;
  memory[center + 6] = 5;
  memory[0x800 + 7] = 6; // Deliberately different from the sum.
  const tensor = sampleTensor(memory, 1, 0, 6, 7);
  assert.equal(tensor.input[0], -3);
  assert.equal(tensor.kernel[4], 5);
  assert.equal(tensor.contribution(0), -15);
  assert.equal(tensor.dot(0), 5);
  assert.equal(tensor.output[0], 6);
  assert.equal(sampleTensor(memory, 0, 0, 0, 7).output[0], null);
  assert.throws(() => sampleTensor(memory, 0, 0, -1, 0), /channel/);
  assert.throws(() => sampleTensor(memory, 0, 0, 0, 8), /channel/);
});
