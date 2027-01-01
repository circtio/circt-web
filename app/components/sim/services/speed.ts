import { GAME_BOY_DOTS_PER_SECOND } from '../../gameboy/lib/controls';

export type RunSpeed = 'slow' | 'normal' | 'max';

export const DEFAULT_RUN_SPEED: RunSpeed = 'max';

export function isRunSpeed(value: string | null): value is RunSpeed {
  return value === 'slow' || value === 'normal' || value === 'max';
}

// The choice belongs to this simulator window. Keep it when a runner is
// reloaded, without changing its configured batch size or single-step size.
const speeds = new WeakMap<object, RunSpeed>();

export function getRunSpeed(runtime: object): RunSpeed {
  return speeds.get(runtime) ?? DEFAULT_RUN_SPEED;
}

export function setRunSpeed(runtime: object, speed: RunSpeed): void {
  speeds.set(runtime, speed);
}

const refreshHz = 60;

function targetHz(speed: RunSpeed, kind: string | null, batch: number) {
  if (speed === 'max') return Infinity;
  // A DMG tap is extended for two LCD frames. Slow that clock by 8x so
  // input and animation remain usable. Elsewhere expose one tick at a time.
  if (kind === 'gameboy') return GAME_BOY_DOTS_PER_SECOND / (speed === 'slow' ? 8 : 1);
  if (speed === 'slow') return 8;
  const configured = refreshHz * batch;
  // The Apple II audio path also assumes a 1 MHz processor clock.
  return kind === 'apple2' || kind === 'mos6502' ? Math.min(1_000_000, configured) : configured;
}

// Budget by actual committed cycles. A busy worker can complete only a
// fraction of the requested batch, and a slow host must keep making progress
// without waiting for a paint between every partial reply.
export class RunPacer {
  private rate = 0;
  private cycle = 0;
  private deadline = 0;

  reset() { this.rate = 0; }

  budget(speed: RunSpeed, kind: string | null, batch: number, now: number, cycle: number) {
    const rate = targetHz(speed, kind, batch);
    if (!Number.isFinite(rate)) {
      this.reset();
      return batch;
    }
    if (rate !== this.rate || cycle < this.cycle) {
      this.rate = rate;
      this.cycle = cycle;
      this.deadline = now;
    }
    const due = this.deadline + (cycle - this.cycle) * 1000 / rate;
    if (now < due) return 0;
    // Carry fractional time across refreshes, but discard missed frames
    // after a stall instead of racing to catch up.
    const maxLag = Math.max(1000 / rate, 3 * 1000 / refreshHz);
    this.deadline = now - due >= maxLag ? now : due;
    this.cycle = cycle;
    return Math.min(batch, Math.ceil(rate / refreshHz));
  }
}
