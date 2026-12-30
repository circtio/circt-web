import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createApple2AudioRuntimeService, speakerOutput
} from '../../../../app/components/apple2/services/audio_runtime_service';

class Parameter {
  value = 0;
  events: [number, number][] = [];
  cancelScheduledValues(start: number) { this.events = this.events.filter(([, t]) => t < start); }
  setTargetAtTime(target: number, time: number) { this.events.push([target, time]); }
}

function speaker(mode = 'pc_speaker') {
  const frequency = new Parameter();
  const gains: Parameter[] = [];
  const node = { connect() {} };
  class Audio {
    currentTime = 2;
    createOscillator() { return { ...node, frequency, start() {} }; }
    createGain() {
      const gain = new Parameter();
      gains.push(gain);
      return { ...node, gain, context: this };
    }
    createAnalyser() {
      return { ...node, getFloatTimeDomainData(data: Float32Array) { data[5] = -0.025; } };
    }
    resume() {}
  }
  const state = {
    cycle: 100000,
    apple2: {
      soundEnabled: false, ioConfig: { sound: { enabled: mode !== 'disabled', mode } }
    }
  };
  const service = createApple2AudioRuntimeService({
    state,
    setApple2SoundEnabledState: (value: boolean) => { state.apple2.soundEnabled = value; },
    updateIoToggleUi: () => {},
    windowRef: { AudioContext: Audio }
  });
  return { service, state, frequency, gains };
}

test('volume applies before activation and immediately to a running speaker, meter reads actual post-volume samples', async () => {
  const { service, state, gains } = speaker();
  const level = speakerOutput(state.apple2);
  assert.equal(level.percent, 65);
  assert.equal(level.peak(), 0);
  level.percent = 80;
  await service.setApple2SoundEnabled(true);
  assert.equal(gains[1].value, .8);
  level.percent = 30;
  assert.deepEqual(gains[1].events.at(-1), [.3, 2]);
  level.percent = -10;
  assert.deepEqual(gains[1].events.at(-1), [0, 2]);
  level.percent = 200;
  assert.equal(level.percent, 100);
  assert.ok(Math.abs(level.peak() - .5) < .00001);
  assert.equal(speakerOutput({}).percent, 65);
});

test('speaker estimates the batch frequency using the board clock and releases without a further frame', async () => {
  const { service, state, frequency, gains } = speaker();
  await service.setApple2SoundEnabled(true);
  service.updateApple2SpeakerAudio(4, 60000);
  assert.deepEqual(frequency.events.at(-1), [1000, 2]);
  const [attack, release] = gains[0].events;
  assert.ok(attack[0] > 0 && attack[0] <= .05);
  assert.ok(release[1] > attack[1] && release[0] === 0);
  // The runner reports only non-empty batches to the service. The other
  // 14,000 intervening clocks still count when estimating edge spacing.
  state.cycle += 15000;
  service.updateApple2SpeakerAudio(1, 1000);
  assert.deepEqual(frequency.events.at(-1), [1000, 2]);
  await service.setApple2SoundEnabled(false);
  assert.equal(state.apple2.soundEnabled, false);
  assert.deepEqual(gains[0].events.at(-1), [0, 2]);
  const apple = speaker('apple2_special');
  await apple.service.setApple2SoundEnabled(true);
  apple.service.updateApple2SpeakerAudio(4, 2000);
  assert.deepEqual(apple.frequency.events.at(-1), [1000, 2]);
});

test('a disabled device cannot start the speaker through a scripted toggle', async () => {
  const { service, state, gains } = speaker('disabled');
  await service.setApple2SoundEnabled(true);
  assert.equal(state.apple2.soundEnabled, false);
  assert.deepEqual(gains, []);
});
