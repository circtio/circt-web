// Optional offline audit of the actual browser board. Generate vectors with
// examples/nvdla/utilities/mnist.py --vectors in the workspace first.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ProcessorBoard } from '../../app/components/processors/board';
import { drawingVariant, scoreAddress } from '../../app/components/processors/experiments';
import { createWasmImportObject } from '../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';

const [directory, start = '0', count, ...extra] = process.argv.slice(2);
const first = Number(start);
const end = count == null ? 10000 : first + Number(count);
if (!directory || extra.length || !Number.isInteger(first) || !Number.isInteger(end) ||
    first < 0 || end <= first || end > 10000) {
  throw new Error('Usage: bun test/scripts/check_mnist.ts VECTOR_DIR [START [COUNT]]');
}

function vectors(name: string, width: number) {
  const data = readFileSync(join(directory, name + '.bin'));
  assert.equal(data.length, 10000 * width, 'Incorrect size for ' + name);
  return data;
}

const images = vectors('images', 784);
const labels = vectors('labels', 1);
const expected = vectors('scores', 10);
const asset = (file: string) => readFileSync(new URL('../../assets/' + file, import.meta.url));
const wasm = new WebAssembly.Module(asset('pkg/nvdla_verilator.wasm'));
const instance = new WebAssembly.Instance(wasm, createWasmImportObject());
const sim = new WasmIrSimulator(instance, asset('processors/nvdla/ports.json').toString(), 'verilator');
const digest = createHash('sha256');
let correct = 0;
try {
  const board = new ProcessorBoard(sim, 'nvdla', undefined);
  for (let i = first; i < end; i++) {
    // Use the handwriting input for every example, independent of the label.
    board.reset(drawingVariant, images.subarray(i * 784, (i + 1) * 784));
    assert.equal(board.run(100000, false), 39455);
    assert.equal(board.finished, 'passed', 'Incomplete inference at image ' + i);
    assert.equal(sim.peek('layers_done'), 5);
    assert.equal(sim.peek('checked'), 8240);
    const actual = Buffer.from(sim.memory_read(scoreAddress, 10));
    assert.deepEqual(actual, expected.subarray(i * 10, i * 10 + 10), 'Score mismatch at image ' + i);
    digest.update(actual);
    const signed = Int8Array.from(actual);
    const prediction = signed.indexOf(Math.max(...signed));
    assert.equal(sim.peek('digit'), prediction);
    if (prediction === labels[i]) correct++;
    if ((i + 1 - first) % 100 === 0) console.log(i + 1 - first, 'of', end - first, 'checked');
  }
} finally {
  sim.destroy();
}
console.log('Correct', correct, 'of', end - first, 'for test indices', first, 'through', end - 1);
console.log('Test scores SHA-256', digest.digest('hex'));
