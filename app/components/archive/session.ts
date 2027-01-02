// SPDX-License-Identifier: MIT
import { parseIrMeta } from '../../core/lib/ir_meta_utils';
import type { RuntimeContext } from '../../types/runtime';
import type { RunnerDomainController } from '../../types/services';
import type { RunnerBundle } from '../runner/controllers/bundle_controller';
import { historicalModels } from '../processors/historical_models';
import type { Historical } from '../processors/history';
import { createSimRuntimeController } from '../sim/controllers/runtime_controller';
import { getBackendDef } from '../sim/runtime/backend_defs';
import { readExecutionPlan } from '../sim/runtime/execution_plan';
import { WorkerSimulator } from '../sim/runtime/worker_simulator';
import { RunPacer, type RunSpeed } from '../sim/services/speed';
import type { ArchiveSnapshot } from './panel';

export type ArchiveSpeed = Exclude<RunSpeed, 'slow'>;

// The count is the total host-side board clock. The 32-bit output pin can
// roll over in under two minutes on a 50 MHz board.
export class ArchiveMeter {
  private baseline?: { at: number; cycles: number };
  private videoStart?: { at: number; frames: number };
  private painted = -Infinity;
  private lastPicture = -1;
  private hz = 0;
  private fps = 0;

  sample(worker: WorkerSimulator, cycles: number, running: boolean, speed: RunSpeed, force = false,
         now = performance.now()): ArchiveSnapshot | undefined {
    const video = worker.has_signal('frames');
    const frames = video ? worker.peek('frames') : 0;
    if (!running || cycles < (this.baseline?.cycles ?? 0)) {
      this.baseline = this.videoStart = undefined;
      this.hz = this.fps = 0;
    }
    if (running) {
      const start = this.baseline;
      if (!start || now - start.at >= 400) {
        this.hz = start ? (cycles - start.cycles) * 1000 / (now - start.at) : 0;
        this.baseline = { at: now, cycles };
      }
      // A frame can span several seconds of wall time. Keep the window
      // open until a picture arrives, independent of the faster Hz meter.
      if (video) {
        const first = this.videoStart ??= { at: now, frames };
        const elapsed = now - first.at;
        if (frames !== first.frames && elapsed >= 400) {
          this.fps = ((frames - first.frames) >>> 0) * 1000 / elapsed;
          this.videoStart = { at: now, frames };
        } else if (this.fps && elapsed > Math.max(1200, 2000 / this.fps)) {
          this.fps = 0;
        }
      }
    }
    // Present each new Atari picture, but avoid rebuilding inspector rows
    // for every partial worker result on the other boards.
    const picture = worker.runnerId === 'atari2600' && frames !== this.lastPicture;
    if (!force && running && !picture && now - this.painted < 33) return;
    this.lastPicture = frames;
    this.painted = now;
    return { pins: worker, cycles, running, speed, hz: this.hz, fps: this.fps };
  }
}

interface PreviewCallbacks {
  update(snapshot: ArchiveSnapshot): void;
  fail(error: Error): void;
}

// A different preview needs a second worker, never a second application.
// Use the simulator's actual bindings and verification, but keep the active
// editor, explorer, instance and paused session untouched until Open.
export async function preparePreview(
  id: Historical, runner: RunnerDomainController, runtime: RuntimeContext,
  signal: AbortSignal, callbacks: PreviewCallbacks
) {
  const preset = runner.getPreset(id);
  const backend = 'verilator';
  const controller = createSimRuntimeController({
    state: { backend }, runtime: { backendInstances: runtime.backendInstances },
    currentRunnerPreset: () => preset, getBackendDef
  });
  const [instance, bundle] = await Promise.all([
    controller.ensureBackendInstance(backend),
    runner.loadBundle(preset, { preview: true }) as Promise<RunnerBundle>
  ]);
  signal.throwIfAborted();
  const meta = parseIrMeta(bundle.simJson);
  await readExecutionPlan(meta.ir, historicalModels[id], fetch);
  signal.throwIfAborted();
  const worker = new WorkerSimulator({ instance, ir: bundle.simJson, backend }, {
    preset, names: meta.names, clocks: meta.clockCandidates, baseURL: document.baseURI, traceEnabled: false
  }, callbacks.fail);
  const cancel = () => worker.destroy();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await worker.boot();
    signal.throwIfAborted();
    return new PreviewSession(worker, bundle, preset.defaults!.runBatch!, callbacks);
  } catch (error) {
    worker.destroy();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

export class PreviewSession {
  private readonly pace = new RunPacer();
  private meter = new ArchiveMeter();
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<void>;
  private running = false;
  private cycles = 0;
  private speed: ArchiveSpeed = 'normal';
  private closed = false;

  constructor(private readonly worker: WorkerSimulator, private readonly bundle: RunnerBundle,
              private readonly batch: number, private readonly callbacks: PreviewCallbacks) {}

  private publish(force = false) {
    if (this.closed || this.worker.closed) return;
    const snapshot = this.meter.sample(this.worker, this.cycles, this.running, this.speed, force);
    if (snapshot) this.callbacks.update(snapshot);
  }

  private async advance(count: number, interactive: boolean) {
    const result = await this.worker.advance({ count, interactive, clock: null });
    if (this.closed) return;
    this.cycles += result.cycles_run;
    if (result.finished) this.running = false;
    this.publish();
  }

  private pump = () => {
    if (!this.running || this.closed || this.pending || this.worker.closed || document.hidden) return;
    const count = this.pace.budget(this.speed, 'processor', this.batch, performance.now(), this.cycles, this.worker.boardHz);
    if (!count) {
      this.timer = setTimeout(this.pump, Math.ceil(this.pace.delayMs));
      return;
    }
    this.pending = this.advance(count, true).catch(error => {
      this.running = false;
      if (!this.closed && !this.worker.closed) this.callbacks.fail(error);
    }).finally(() => {
      this.pending = undefined;
      this.pump();
    });
  };

  private stopClock() {
    clearTimeout(this.timer);
    this.pace.reset();
    this.meter = new ArchiveMeter();
  }

  visibilityChanged() {
    this.stopClock();
    this.pump();
  }

  start() {
    if (this.running || this.closed) return;
    this.running = true;
    this.publish(true);
    this.pump();
  }

  changeSpeed(speed: ArchiveSpeed) {
    this.speed = speed;
    this.stopClock();
    this.publish(true);
    this.pump();
  }

  async pause() {
    const changed = this.running || this.pending;
    this.running = false;
    this.stopClock();
    if (!changed) return;
    // Account for the in-flight batch before exposing a stable clock or
    // handing the worker to the simulator. No next batch can be queued.
    await this.pending;
    this.publish(true);
  }

  async toggle() {
    if (this.running) return this.pause();
    if (this.worker.finished) return this.reset(undefined, true);
    this.start();
  }

  async step() {
    await this.pause();
    if (this.worker.finished) await this.reset();
    await this.advance(1, false);
  }

  async reset(media?: Uint8Array | null, resume = media !== undefined) {
    await this.pause();
    await this.worker.reset(undefined, 0, undefined, media);
    this.cycles = 0;
    if (resume) this.start();
    else this.publish(true);
  }

  input(word: number, start: boolean) {
    void this.worker.panelInput(word).catch(error => {
      if (!this.closed && !this.worker.closed) this.callbacks.fail(error);
    });
    if (start) this.start();
  }

  async handoff() {
    const running = this.running;
    await this.pause();
    if (this.closed || this.worker.closed) throw new Error('The preview is no longer available.');
    return { worker: this.worker, cycles: this.cycles, bundle: this.bundle, speed: this.speed,
      running: running && !this.worker.finished };
  }

  dispose() {
    this.closed = true;
    this.running = false;
    this.stopClock();
    this.worker.destroy();
  }
}
