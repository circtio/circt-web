import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeDigit, digitScores, featureMaps } from '../../../app/components/processors/mnist';
import { memoryRegion } from '../../../app/components/overview/lib/live_panels';

test('handwriting is cropped, scaled and centered before the 28 × 28 worker upload', () => {
  const canvas = new Uint8Array(112 * 112);
  assert.equal(normalizeDigit(canvas), undefined);
  for (let y = 8; y < 88; y++) canvas.fill(255, 112 * y + 5, 112 * y + 17);
  const pixels = normalizeDigit(canvas)!;
  assert.equal(pixels.length, 784);
  assert.equal(pixels[0], 0);
  assert.equal(pixels[14 * 28 + 14], 255);
  const rows = new Set<number>();
  let mass = 0, x = 0, y = 0;
  pixels.forEach((v, i) => {
    if (v) rows.add(Math.floor(i / 28));
    mass += v;
    x += v * (i % 28);
    y += v * Math.floor(i / 28);
  });
  assert.equal(rows.size, 20);
  assert.equal(x / mass, 13.5);
  assert.equal(y / mass, 13.5);
  assert.deepEqual(normalizeDigit(canvas.slice().reverse()), pixels);
});

test('scores are signed in class order and ignore the six alignment lanes', () => {
  const memory = new Uint8Array(0x7010);
  memory.set([-1, -128, 21, 5, 0, -2, 33, 11, 50, 4, 127], 0x7000);
  assert.deepEqual(digitScores(memory), [-1, -128, 21, 5, 0, -2, 33, 11, 50, 4]);
  assert.throws(() => digitScores(new Uint8Array(0x7009)));
  assert.equal(memoryRegion('nvdla', false, undefined, 1)?.address, 0x800);
  assert.equal(memoryRegion('nvdla', false, undefined, 10)?.address, 0x7000);
});

test('each feature map reads the correct eight-lane surface in AXI memory', () => {
  const memory = new Uint8Array(0x7010);
  memory[0x4000 + (121 + 3) * 8 + 6] = 51;
  const maps = featureMaps(memory, 1, 1);
  assert.equal(maps.length, 8);
  assert.equal(maps[6][3], 51);
  assert.equal(maps[6].length, 121);
  assert.equal(featureMaps(memory, 1, 0)[6][3], 0);
  assert.throws(() => featureMaps(memory, 0, 1));
});
