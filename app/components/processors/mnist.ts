import { scoreAddress } from './experiments';

export const maps = [
  { address: 0x2000, side: 24, groups: 1 },
  { address: 0x4000, side: 11, groups: 2 },
  { address: 0x5000, side: 9, groups: 2 },
  { address: 0x6000, side: 4, groups: 3 }
] as const;

export function featureMaps(memory: Uint8Array, layer: number, group: number) {
  const shape = maps[layer];
  if (!shape || !Number.isInteger(group) || group < 0 || group >= shape.groups) {
    throw new Error('Invalid NVDLA feature map');
  }
  const pixels = shape.side ** 2;
  const base = shape.address + group * pixels * 8;
  if (base + pixels * 8 > memory.length) throw new Error('Incomplete NVDLA feature map');
  return Array.from({ length: 8 }, (_, lane) =>
    Uint8Array.from({ length: pixels }, (_, i) => memory[base + i * 8 + lane]));
}

// Read the ten signed bytes written by the last convolution. No softmax
// or label lookup is needed to inspect the accelerator's actual scores.
export function digitScores(memory: Uint8Array) {
  if (memory.length < scoreAddress + 10) throw new Error('Incomplete NVDLA scores');
  return Array.from(new Int8Array(memory.buffer, memory.byteOffset + scoreAddress, 10));
}

export const padSize = 112;

// Follow the original MNIST preprocessing: fit the ink in a 20 × 20 box,
// preserve its aspect ratio and center its mass in the 28 × 28 field.
// Integrate pixel overlap so thin strokes survive the reduction.
export function normalizeDigit(ink: Uint8Array) {
  if (ink.length !== padSize * padSize) throw new Error('Unexpected drawing size');
  let left = padSize, top = padSize, right = 0, bottom = 0;
  let mass = 0, mx = 0, my = 0;
  ink.forEach((v, i) => {
    if (!v) return;
    const x = i % padSize, y = Math.floor(i / padSize);
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
    mass += v;
    mx += v * (x + .5);
    my += v * (y + .5);
  });
  if (!mass) return;
  const scale = 20 / Math.max(right - left, bottom - top);
  const dx = Math.max(-left * scale, Math.min(28 - right * scale, 14 - mx / mass * scale));
  const dy = Math.max(-top * scale, Math.min(28 - bottom * scale, 14 - my / mass * scale));
  const pixels = new Float64Array(28 * 28);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const value = ink[y * padSize + x];
      if (!value) continue;
      const x0 = dx + x * scale, y0 = dy + y * scale;
      for (let j = Math.max(0, Math.floor(y0)); j < Math.min(28, y0 + scale); j++) {
        const height = Math.min(j + 1, y0 + scale) - Math.max(j, y0);
        for (let i = Math.max(0, Math.floor(x0)); i < Math.min(28, x0 + scale); i++) {
          const width = Math.min(i + 1, x0 + scale) - Math.max(i, x0);
          pixels[j * 28 + i] += width * height * value;
        }
      }
    }
  }
  return Uint8Array.from(pixels, v => Math.min(255, Math.round(v)));
}
