import test from 'node:test';
import assert from 'node:assert/strict';
import { ao486CpuPreset, ao486Preset } from '../../../../app/components/ao486/preset';
import { resolveRunnerIoConfig } from '../../../../app/components/runner/lib/io_config';
import { soundSource, stereoSample } from '../../../../app/components/overview/ui/sound_panel';

test('only the full AO486 system and Apple II expose a speaker, Game Boy provides sampled pins', () => {
  const sim = { has_signal: (name: string) => name === 'audio_l' || name === 'audio_r' };
  assert.equal(soundSource('ao486', sim), 'PC speaker');
  assert.equal(soundSource('apple2', sim), 'Apple II speaker');
  assert.equal(soundSource('gameboy', sim), 'Stereo pin monitor');
  assert.equal(soundSource('gameboy', { has_signal: () => false }), undefined);
  for (const board of ['ao486_cpu', 'mos6502', 'cpu', 'riscv', 'sparc64', 'generic']) {
    assert.equal(soundSource(board, sim), undefined);
  }
  assert.equal(resolveRunnerIoConfig(ao486Preset).sound.enabled, true);
  assert.equal(resolveRunnerIoConfig(ao486Preset).sound.mode, 'pc_speaker');
  assert.equal(resolveRunnerIoConfig(ao486CpuPreset).sound.enabled, false);
});

test('stereo meters sign-extend both 16-bit Game Boy audio pins', () => {
  assert.deepEqual(stereoSample(0x8000), { value: -32768, magnitude: 1 });
  assert.deepEqual(stereoSample(0xffff), { value: -1, magnitude: 1 / 32768 });
  assert.deepEqual(stereoSample(0x4000), { value: 16384, magnitude: .5 });
  assert.deepEqual(stereoSample(0), { value: 0, magnitude: 0 });
});
