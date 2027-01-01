import test from 'node:test';
import assert from 'node:assert/strict';
import { getRunSpeed, setRunSpeed, RunPacer } from '../../../../app/components/sim/services/speed';

test('speed is scoped to a simulator and defaults to Normal', () => {
  const runtime = {};
  assert.equal(getRunSpeed(runtime), 'normal');
  setRunSpeed(runtime, 'slow');
  assert.equal(getRunSpeed(runtime), 'slow');
  assert.equal(getRunSpeed({}), 'normal');
  setRunSpeed(runtime, 'max');
  assert.equal(getRunSpeed(runtime), 'max');
});

test('Slow exposes each tick and discards missed time across stalls, pauses and resets', () => {
  const clock = new RunPacer();
  const budget = (now: number, cycle: number) => clock.budget('slow', 'riscv', 20000, now, cycle);
  assert.equal(budget(0, 99), 1);
  assert.equal(budget(124, 100), 0);
  assert.equal(budget(125, 100), 1);
  assert.equal(budget(30000, 101), 1);
  assert.equal(budget(30001, 102), 0);
  assert.equal(budget(30001, 0), 1);
  clock.reset();
  assert.equal(budget(30002, 1), 1);
});

test('Normal charges actual worker progress and Max bypasses the wall clock', () => {
  const clock = new RunPacer();
  assert.equal(clock.budget('normal', 'apple2', 20000, 0, 0), 16667);
  assert.equal(clock.budget('normal', 'apple2', 20000, 4, 4096), 0);
  assert.equal(clock.budget('normal', 'apple2', 20000, 4.1, 4096), 16667);
  assert.equal(clock.budget('max', 'apple2', 20000, 4.1, 8192), 20000);
  assert.equal(clock.budget('max', 'gameboy', 20000, 4.1, 28192), 20000);
  assert.equal(clock.budget('slow', 'apple2', 20000, 4.1, 48192), 1);
});

test('fast workers retain a consistent pace on slow and high-refresh displays', () => {
  for (const [kind, batch, speed, target] of [
    ['cpu8bit', 2000, 'normal', 120000],
    [null, 16, 'normal', 960],
    ['mos6502', 20000, 'normal', 1000000],
    ['riscv', 20000, 'normal', 1200000],
    ['gameboy', 20000, 'slow', 524288]
  ] as const) {
    for (const refresh of [30, 60, 144]) {
      const clock = new RunPacer();
      let cycle = 0;
      for (let i = 0; i < 10 * refresh; i++) {
        for (let n = 0; n < 10; n++) {
          const budget = clock.budget(speed, kind, batch, i * 1000 / refresh, cycle);
          if (!budget) break;
          assert(budget <= batch);
          cycle += budget;
        }
      }
      assert(Math.abs(cycle - 10 * target) <= target / refresh + 1,
        `${kind} at ${refresh} Hz ran ${cycle} cycles in 10 seconds`);
    }
  }
});

test('a paced worker can recover brief presentation delays and still forget a long suspension', () => {
  const pacer = new RunPacer();
  const next = (ms: number, cycles: number) => pacer.budget('normal', 'processor', 1000, ms, cycles, 60000);
  assert.equal(next(0, 0), 1000);
  // A busy rendering task held the reply for four display intervals.
  for (let i = 1; i <= 4; ++i) assert.equal(next(75, i * 1000), 1000);
  assert.equal(next(75, 5000), 0);
  assert.equal(next(10000, 5000), 1000);
  assert.equal(next(10000, 6000), 0);
});

test('a timed board at Normal charges partial replies against the board rate', () => {
  const clock = new RunPacer();
  const budget = (now: number, cycle: number) => clock.budget('normal', 'processor', 500000, now, cycle, 27e6);
  assert.equal(budget(0, 0), 450000);
  assert.equal(budget(1, 54000), 0);
  assert.equal(budget(2, 54000), 450000);
  assert.equal(budget(10, 54000 + 270000), 0);
  assert.equal(budget(12, 54000 + 270000), 450000);
  assert.equal(clock.budget('slow', 'processor', 450000, 12, 0, 27e6), 1);
  assert.equal(clock.budget('max', 'processor', 900000, 12, 1, 27e6), 900000);
});
