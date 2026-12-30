const fullScale = 0.05;

// Keep the user's volume independent of the speaker envelope. Changing the
// slider must not open the gate or restart an idle oscillator.
class SpeakerOutput {
  private volume = 65;
  private level?: GainNode;
  private meter?: AnalyserNode;
  private samples = new Float32Array(256);

  connect(context: AudioContext, input: AudioNode) {
    const level = this.level = context.createGain();
    level.gain.value = this.volume / 100;
    const meter = this.meter = context.createAnalyser();
    meter.fftSize = this.samples.length;
    input.connect(level);
    level.connect(meter);
    meter.connect(context.destination);
  }

  get percent() { return this.volume; }

  set percent(value: number) {
    if (!Number.isFinite(value)) return;
    this.volume = Math.min(100, Math.max(0, Math.round(value)));
    const level = this.level;
    if (level) level.gain.setTargetAtTime(this.volume / 100, level.context.currentTime, 0.005);
  }

  peak() {
    if (!this.meter) return 0;
    this.meter.getFloatTimeDomainData(this.samples);
    let peak = 0;
    for (const sample of this.samples) peak = Math.max(peak, Math.abs(sample));
    return Math.min(1, peak / fullScale);
  }
}

const outputs = new WeakMap<object, SpeakerOutput>();

export function speakerOutput(io: object) {
  let output = outputs.get(io);
  if (!output) outputs.set(io, output = new SpeakerOutput());
  return output;
}

function requireFn(name: string, fn: unknown) {
  if (typeof fn !== 'function') {
    throw new Error(`createApple2AudioRuntimeService requires function: ${name}`);
  }
}

function formatError(err: unknown) {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

export function createApple2AudioRuntimeService({
  state,
  setApple2SoundEnabledState,
  updateIoToggleUi,
  log = () => {},
  windowRef = globalThis.window
}: Unsafe = {}) {
  if (!state) {
    throw new Error('createApple2AudioRuntimeService requires state');
  }
  requireFn('setApple2SoundEnabledState', setApple2SoundEnabledState);
  requireFn('updateIoToggleUi', updateIoToggleUi);
  requireFn('log', log);
  let lastEdgeBatch: number | undefined;

  function ensureApple2AudioGraph() {
    if (state.apple2.audioCtx && state.apple2.audioOsc && state.apple2.audioGain) {
      return true;
    }

    const AudioCtx = windowRef?.AudioContext || windowRef?.webkitAudioContext;
    if (!AudioCtx) {
      return false;
    }

    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'square';
    osc.frequency.value = 440;
    gain.gain.value = 0;

    osc.connect(gain);
    speakerOutput(state.apple2).connect(ctx, gain);
    osc.start();

    state.apple2.audioCtx = ctx;
    state.apple2.audioOsc = osc;
    state.apple2.audioGain = gain;
    return true;
  }

  async function setApple2SoundEnabled(enabled: unknown) {
    setApple2SoundEnabledState(!!enabled && state.apple2.ioConfig?.sound?.enabled !== false);
    updateIoToggleUi();

    if (!state.apple2.soundEnabled) {
      silence();
      return;
    }

    try {
      if (!ensureApple2AudioGraph()) throw new Error('Web Audio unavailable');
      await state.apple2.audioCtx.resume();
    } catch (err: unknown) {
      silence();
      setApple2SoundEnabledState(false);
      updateIoToggleUi();
      log(`Failed to enable audio: ${formatError(err)}`);
    }
  }

  function silence() {
    lastEdgeBatch = undefined;
    const { audioCtx, audioGain } = state.apple2;
    if (!audioCtx || !audioGain) return;
    audioGain.gain.cancelScheduledValues(audioCtx.currentTime);
    audioGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.01);
  }

  function updateApple2SpeakerAudio(toggles: unknown, cyclesRun: unknown) {
    if (!state.apple2.soundEnabled) {
      return;
    }
    if (!state.apple2.audioCtx || !state.apple2.audioOsc || !state.apple2.audioGain) {
      return;
    }

    const ctx = state.apple2.audioCtx;
    const gain = state.apple2.audioGain.gain;
    const freq = state.apple2.audioOsc.frequency;

    const toggleCount = Number(toggles);
    const cycleCount = Number(cyclesRun);
    if (!Number.isFinite(toggleCount) || !Number.isFinite(cycleCount) || toggleCount <= 0 || cycleCount <= 0) {
      silence();
      return;
    }

    // system.v uses a 30 MHz board clock. Apple II batches count CPU
    // cycles. Include silent batches between edges of a slow square wave.
    const clock = state.apple2.ioConfig?.sound?.mode === 'pc_speaker' ? 30_000_000 : 1_000_000;
    const elapsed = lastEdgeBatch == null ? 0 : state.cycle - lastEdgeBatch;
    lastEdgeBatch = state.cycle;
    const ticks = elapsed > cycleCount && elapsed < clock / 20 ? elapsed : cycleCount;
    const hz = (toggleCount * clock) / (2 * Math.max(1, ticks));
    const clampedHz = Math.max(40, Math.min(6000, hz));
    freq.setTargetAtTime(clampedHz, ctx.currentTime, 0.006);
    // The runner sends only batches containing transitions. Schedule a
    // release now so a final click cannot sustain a tone indefinitely.
    gain.cancelScheduledValues(ctx.currentTime);
    gain.setTargetAtTime(fullScale, ctx.currentTime, 0.005);
    gain.setTargetAtTime(0, ctx.currentTime + 0.075, 0.012);
  }

  return {
    setApple2SoundEnabled,
    updateApple2SpeakerAudio
  };
}
