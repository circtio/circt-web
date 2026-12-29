import assert from 'node:assert/strict';
import { mock, test } from 'bun:test';
import { RUNNER_PRESETS } from '../../../app/components/runner/config/presets';

// The registry also imports the browser-only waveform renderer.
mock.module('p5', () => ({ default: class {} }));
const { createRunnerClockDefaults } = await import('../../../app/core/controllers/registry');

function controls() {
  const input = (value: string) => Object.assign(new EventTarget(), { value, defaultValue: value });
  const dom = { stepTicks: input('1'), runBatch: input('20000'), uiUpdateCycles: input('20000') };
  const apply = createRunnerClockDefaults(dom);
  return { dom, load: (id: string) => apply(RUNNER_PRESETS[id].defaults),
    values: () => [dom.stepTicks.value, dom.runBatch.value, dom.uiUpdateCycles.value] };
}

test('switching from CPU8 restores standard clock settings before the next board runs', () => {
  const { load, values } = controls();
  for (const runner of ['gameboy', 'apple2', 'mos6502', 'riscv', 'riscv_linux', 'generic']) {
    load('cpu');
    assert.deepEqual(values(), ['100', '2000', '2000']);
    load(runner);
    assert.deepEqual(values(), ['1', '20000', '20000'], runner);
  }
});

test('explicit clock choices survive board switches and reloads independently', () => {
  const { dom, load, values } = controls();
  load('cpu');
  dom.stepTicks.value = '7';
  dom.stepTicks.dispatchEvent(new Event('input'));
  dom.runBatch.dispatchEvent(new Event('input')); // Explicitly chose the same value.
  load('apple2');
  assert.deepEqual(values(), ['7', '2000', '20000']);
  dom.uiUpdateCycles.value = '512';
  for (const runner of ['gameboy', 'cpu', 'cpu', 'riscv']) {
    load(runner);
    assert.deepEqual(values(), ['7', '2000', '512'], runner);
  }
});
