import assert from 'node:assert/strict';
import test from 'node:test';
import { ArchiveMeter } from '../../../app/components/archive/session';
import type { WorkerSimulator } from '../../../app/components/sim/runtime/worker_simulator';

test('archive clock rates use committed cycles across a 32-bit wrap, pause and reset', () => {
  const meter = new ArchiveMeter();
  const sim = { runnerId: 'pdp1', has_signal: () => false } as unknown as WorkerSimulator;
  const start = 2 ** 32 - 15;
  assert.equal(meter.sample(sim, start, true, 'normal', false, 0)?.hz, 0);
  assert.equal(meter.sample(sim, start + 5, true, 'normal', false, 10), undefined);
  const next = meter.sample(sim, start + 25_000_000, true, 'normal', false, 500);
  assert.equal(next?.hz, 50_000_000);
  assert.equal(next?.cycles, start + 25_000_000);
  assert.equal(meter.sample(sim, start + 25_000_000, false, 'normal', false, 550)?.hz, 0);
  assert.equal(meter.sample(sim, 1, true, 'normal', true, 600)?.hz, 0);
  assert.equal(meter.sample(sim, 1001, true, 'normal', false, 1100)?.hz, 2000);
  assert.equal(meter.sample(sim, 0, true, 'normal', true, 1150)?.hz, 0);
});

test('Atari publishes a picture between meter refreshes and counts completed frames', () => {
  let frames = 0xfffffff0;
  const sim = { runnerId: 'atari2600', has_signal: (name: string) => name === 'frames',
    peek: () => frames >>> 0 } as unknown as WorkerSimulator;
  const meter = new ArchiveMeter();
  meter.sample(sim, 0, true, 'max', false, 0);
  frames++;
  assert.equal(meter.sample(sim, 80000, true, 'max', false, 16)?.pins, sim);
  assert.equal(meter.sample(sim, 80100, true, 'max', false, 17), undefined);
  frames += 29;
  assert.equal(meter.sample(sim, 2400000, true, 'max', false, 500)?.fps, 60);
  assert.equal(meter.sample(sim, 2400000, false, 'max', false, 500)?.fps, 0);
});

test('slow video counts elapsed time between frames independently of the board clock meter', () => {
  let frames = 0;
  const sim = { runnerId: 'snes', has_signal: () => true, peek: () => frames } as unknown as WorkerSimulator;
  const meter = new ArchiveMeter();
  const sample = (ms: number) => meter.sample(sim, ms * 100, true, 'max', false, ms)!;
  for (let ms = 0; ms < 4000; ms += 400) assert.equal(sample(ms).fps, 0);
  frames++;
  assert.equal(sample(4000).fps, 0.25);
  assert.equal(sample(4400).hz, 100000);
  assert.equal(sample(4800).fps, 0.25);
  frames++;
  assert.equal(sample(8000).fps, 0.25);
  assert.equal(sample(17000).fps, 0, 'a stopped video signal must not look active');
  assert.equal(meter.sample(sim, 0, true, 'max', true, 18000)?.fps, 0);
});
