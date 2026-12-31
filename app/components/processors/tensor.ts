// Each AXI word holds all eight signed channels. For each tap, the weights
// are packed as eight such words, one for each output kernel.
export function sampleTensor(memory: Uint8Array, lo: number, hi: number, inputChannel = 0, outputChannel = 0) {
  if (memory.length !== 0xa00) throw new Error('Unexpected NVDLA memory size');
  if (![inputChannel, outputChannel].every(c => Number.isInteger(c) && c >= 0 && c < 8)) {
    throw new Error('Invalid NVDLA channel');
  }
  const signed = new Int8Array(memory.buffer, memory.byteOffset, memory.byteLength);
  const weight = (tap: number, c: number) => signed[0x400 + tap * 64 + outputChannel * 8 + c];
  const input = Array.from({ length: 64 }, (_, i) => signed[i * 8 + inputChannel]);
  const kernel = Array.from({ length: 9 }, (_, i) => weight(i, inputChannel));
  const output = input.map((_, i) =>
    (((i < 32 ? lo : hi) >>> (i & 31)) & 1) ? signed[0x800 + i * 8 + outputChannel] : null);

  // Show the unclipped arithmetic next to the separately sampled AXI byte.
  function contribution(i: number, channel = inputChannel) {
    let sum = 0;
    for (let tap = 0; tap < 9; ++tap) {
      const x = i % 8 + tap % 3 - 1;
      const y = (i >> 3) + Math.floor(tap / 3) - 1;
      if (x < 0 || x >= 8 || y < 0 || y >= 8) continue;
      sum += signed[(8 * y + x) * 8 + channel] * weight(tap, channel);
    }
    return sum;
  }
  function dot(i: number) {
    let sum = 0;
    for (let c = 0; c < 8; ++c) sum += contribution(i, c);
    return sum;
  }
  return { input, kernel, output, contribution: (i: number) => contribution(i), dot };
}
