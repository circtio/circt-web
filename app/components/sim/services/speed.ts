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
const recoveryScale = 0.9;
const burstMs = 6 * 1000 / refreshHz;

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
  private recovery = 0;
  private dispatched = 0;
  delayMs = 0;

  reset() { this.rate = 0; }

  budget(speed: RunSpeed, kind: string | null, batch: number, now: number, cycle: number, boardHz?: number) {
    const rate = boardHz && speed === 'normal' ? boardHz : targetHz(speed, kind, batch);
    if (!Number.isFinite(rate)) {
      this.reset();
      return batch;
    }
    if (rate !== this.rate || cycle < this.cycle) {
      this.rate = rate;
      this.cycle = cycle;
      this.deadline = this.recovery = this.dispatched = now;
    }
    const timed = !!boardHz && speed === 'normal';
    const elapsed = (cycle - this.cycle) * 1000 / rate;
    const due = this.deadline + elapsed;
    // Keep the hardware timebase through short periods of contention.
    // A second deadline limits catch-up to six display intervals up front,
    // then at most 10 guest ms per 9 wall ms. Charge only committed clocks.
    const recovery = this.recovery + elapsed * recoveryScale;
    const next = timed ? Math.max(due, recovery) : due;
    this.delayMs = Math.max(0, next - now);
    if (now < next) return 0;
    if (timed) {
      // A gap between dispatches means the page stopped making progress.
      // Cumulative lag while continuously running is a different case.
      const suspended = now - this.dispatched >= 250;
      this.deadline = suspended ? now : Math.max(due, now - 500);
      this.recovery = suspended ? now : Math.max(recovery, now - burstMs * recoveryScale);
      this.dispatched = now;
    } else {
      this.deadline = now - due >= Math.max(1000 / rate, 3 * 1000 / refreshHz) ? now : due;
    }
    this.cycle = cycle;
    return Math.min(batch, Math.ceil(rate / refreshHz));
  }
}
