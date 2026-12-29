import assert from 'node:assert/strict';
import test from 'node:test';
import { sparcDisplayState } from '../../../app/components/sparc64/display';
import { readSparcProgress } from '../../../app/components/sparc64/progress';

function sample(reads: number) {
  return readSparcProgress(new Uint8Array(128), new Uint8Array(64), reads, 0, 0, 0);
}

test('the SPARC display distinguishes reads, two partials, two totals and guest verification', () => {
  const progress = sample(0x31);
  assert.deepEqual(sparcDisplayState(progress), { stage: '3 of 8 read', result: '—' });
  const full = sample(0xff);
  const [left, right] = full.cores;
  const display = () => sparcDisplayState(full);
  right.partial = 940n;
  assert.equal(display().stage, '1 of 2 partials');
  left.partial = 87n;
  assert.equal(display().stage, 'Partials shared');
  right.reduction = 1027n;
  assert.equal(display().stage, '1 of 2 totals');
  left.reduction = 1027n;
  assert.deepEqual(display(), { stage: 'Both totals stored', result: '—' });
  full.result = 1027n;
  assert.deepEqual(display(), { stage: 'Result stored', result: '1,027' });
  full.status = 'passed';
  assert.deepEqual(display(), { stage: 'Verified', result: '1,027' });
});

test('the display preserves mailbox values on failure and clears them without a sample', () => {
  const progress = sample(0xff);
  progress.result = 1066n;
  progress.status = 'failed';
  assert.deepEqual(sparcDisplayState(progress), { stage: 'Check failed', result: '1,066' });
  progress.result = 0xffff_ffff_ffff_ffffn;
  assert.equal(sparcDisplayState(progress).result, '18,446,744,073,709,551,615');
  progress.status = 'timeout';
  progress.result = 0n;
  assert.deepEqual(sparcDisplayState(progress), { stage: 'Timed out', result: '0' });
  assert.deepEqual(sparcDisplayState(null), { stage: 'Awaiting data', result: '—' });
  assert.deepEqual(sparcDisplayState(sample(0)), { stage: '0 of 8 read', result: '—' });
});
