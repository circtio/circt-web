import test from 'node:test';
import assert from 'node:assert/strict';
import { invalidateWaveforms, observeWaveformChanges } from '../../../../app/components/watch/lib/waveform_updates';

test('waveform repaint requests only reach subscribed surfaces for the current simulator', () => {
  const runtime = {};
  const calls: string[] = [];
  const closeSignals = observeWaveformChanges(runtime, () => calls.push('signals'));
  const closeSecond = observeWaveformChanges(runtime, () => calls.push('second'));
  invalidateWaveforms({});
  invalidateWaveforms(runtime);
  closeSecond();
  invalidateWaveforms(runtime);
  closeSignals();
  invalidateWaveforms(runtime);
  const closeNew = observeWaveformChanges(runtime, () => calls.push('reopened'));
  closeSignals();
  invalidateWaveforms(runtime);
  closeNew();
  assert.deepEqual(calls, ['signals', 'second', 'signals', 'reopened']);
});
