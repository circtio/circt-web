// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import test from 'node:test';
import { archiveGroups, archiveGuide, archiveName, archiveRate, archiveSignals, formatSignal } from '../../../app/components/archive/catalog';
import { historicIds } from '../../../app/components/processors/history';
import { historicalExperiments, historicalPanels } from '../../../app/components/processors/historical_models';
import { historicalHz } from '../../../app/components/processors/historical_timing';

test('each packaged historical design has exactly one archive link', () => {
  const ids = archiveGroups.flatMap(group => group.ids);
  assert.equal(ids.length, 12);
  assert.deepEqual(ids.slice().sort(), historicIds.slice().sort());
  assert.deepEqual(archiveGroups[0].ids, ['atari2600', 'amiga', 'psx', 'snes']);
  assert.equal(archiveName('apollo'), 'Apollo AGC');
  assert.equal(archiveName('pdp1'), 'DEC PDP-1');
  for (const id of ids) {
    assert.ok(archiveName(id).length > 0);
    const files = ['source.tar.gz', 'NOTICE', 'LICENSE.hardware', 'LICENSE.workspace', 'LICENSE.web', 'LICENSE.runtime'];
    if (historicalPanels[id].rom) files.push('demo.bin');
    for (const file of files) {
      assert.ok(statSync(new URL('../../../assets/processors/' + id + '/' + file, import.meta.url)).size > 0);
    }
  }
});

test('clock readouts distinguish processor rates and FPGA board ticks', () => {
  for (const id of historicIds) {
    const target = historicalHz(id);
    if (target) {
      assert.equal(archiveRate(id, target).ratio, '1.00×');
      assert.equal(archiveRate(id, target / 2).ratio, '0.50×');
      assert.equal(archiveRate(id, 0).ratio, '—');
    } else {
      assert.equal(archiveRate(id, 1234).ratio, '');
      assert.equal(archiveRate(id, 1234).target, '');
    }
  }
  assert.equal(archiveRate('apollo', 25_000_000).actual, '1,024,000 Hz');
  assert.equal(archiveRate('pdp1', 25_000_000).actual, '100,000 slots/s');
  assert.equal(archiveRate('atari2600', historicalHz('atari2600')!, 60.37).actual, '60.4 FPS');
  assert.equal(archiveRate('atari2600', historicalHz('atari2600')!).actual, '1,193,182 Hz');
  assert.equal(archiveRate('snes', 100000, 0.25).actual, '0.25 FPS');
  assert.equal(archiveRate('psx', 94000, 2).actual, '2.0 updates/s');
  assert.equal(archiveRate('psx', 0, 0).actual, '— updates/s');
  assert.equal(archiveSignals('psx', false).find(s => s.pin === 'frames')?.label, 'Display starts');
  assert.equal(archiveRate('hp35', historicalHz('hp35')!).actual, '3,500 µops/s');
  assert.equal(archiveRate('apollo', Number.NaN).actual, '—');
});

test('the inspector labels real pins and never presents game RAM as the score of another cartridge', () => {
  for (const id of historicIds) {
    const widths: Record<string, number> = historicalPanels[id].widths;
    for (const local of [false, true]) {
      const signals = archiveSignals(id, local);
      assert.equal(signals.length, 5);
      assert.equal(new Set(signals.map(signal => signal.pin)).size, 5);
      for (const signal of signals) {
        assert.equal(signal.bits, widths[signal.pin]);
        if (local) assert.ok(!['skimmer', 'sprite_x', 'score', 'pollen'].includes(signal.pin));
      }
    }
  }
  assert.equal(formatSignal(0, true), '$0');
  assert.equal(formatSignal(65535, true), '$FFFF');
  assert.equal(formatSignal(65535, false), '65,535');
  assert.equal(formatSignal(undefined, false), '—');
});

test('the downloadable guide covers the open program, hardware limits and supported inputs without a network request', () => {
  for (const id of historicIds) {
    const guide = archiveGuide(id);
    const demo = historicalExperiments[id].variants[0];
    const panel = historicalPanels[id];
    assert.ok(guide.includes(demo.label));
    assert.ok(guide.includes(demo.description));
    assert.ok(guide.includes(panel.scope));
    assert.ok(guide.includes('#archive/' + id));
    if (panel.media) assert.ok(guide.includes(panel.media));
    for (const signal of archiveSignals(id, false)) assert.ok(guide.includes(signal.pin));
  }
});
