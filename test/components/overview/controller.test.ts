import assert from 'node:assert/strict';
import test from 'node:test';
import { SystemOverview } from '../../../app/components/overview/controller';
import { RunPacer } from '../../../app/components/sim/services/speed';

test('resuming a running timed board discards time spent hidden between callbacks', () => {
  const pacer = new RunPacer();
  const budget = (ms: number, cycles: number) => pacer.budget('normal', 'processor', 1000, ms, cycles, 60000);
  let resets = 0;
  let forgottenScreens = 0;
  const overview = Object.assign(Object.create(SystemOverview.prototype), {
    runtime: { sim: { boardHz: 60000 } }, state: { running: true },
    app: { sim: { resetThroughputSampling() { resets++; pacer.reset(); } } },
    memory: { forgetScreen() { forgottenScreens++; } },
    activityTime: { pause() {} }, sync() {}
  });
  assert.equal(budget(0, 0), 1000);
  assert.equal(budget(1, 1000), 0);
  // No callback ran while hidden, so runFrame could not pause the pacer.
  overview.onVisibilityChange(true);
  assert.equal(forgottenScreens, 1);
  assert.equal(resets, 0);
  overview.onVisibilityChange(false);
  assert.equal(budget(150, 1000), 1000);
  assert.equal(budget(150, 2000), 0);
  overview.state.running = false;
  overview.onVisibilityChange(false);
  overview.state.running = true;
  overview.runtime.sim = {};
  overview.onVisibilityChange(false);
  assert.equal(forgottenScreens, 1);
  assert.equal(resets, 1);
});
