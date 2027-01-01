import { isAo486Runner } from '../../ao486/preset';
import { SystemActivitySampler, systemComponents, type SystemActivity } from '../../ao486/system_activity';
import type { ActivitySnapshot, Reading } from './activity';
import { isSerial, type Block, type Runner } from './catalog';

export const HISTORY_SIZE = 48;
const REGIONS = 32;

// The map, plots and region highlights share a clock. Settings, tab changes
// and status repaints while paused must not erase the last visible activity.
export class ActivityTime {
  private last?: number;
  private elapsed = 0;

  at(now: number, running: boolean) {
    if (running && this.last != null) this.elapsed += Math.max(0, now - this.last);
    this.last = running ? now : undefined;
    return this.elapsed;
  }

  pause() { this.last = undefined; }
}

// Each column covers 125 ms of running time. Accumulate the events in each
// batch so that a short burst survives until the next paint.
export class EventHistory {
  private cursor = 0;
  private time = -1;
  private counts = new Float64Array(HISTORY_SIZE);

  add(events: number, now: number) {
    if (this.time < 0) this.time = now;
    const advance = Math.floor((now - this.time) / 125);
    if (advance > 0) {
      this.time += 125 * advance;
      for (let i = 0; i < Math.min(HISTORY_SIZE, advance); i++) {
        this.cursor = (this.cursor + 1) % HISTORY_SIZE;
        this.counts[this.cursor] = 0;
      }
    }
    this.counts[this.cursor] += events;
  }

  // A single SVG path per history avoids updating dozens of nodes per paint.
  path(scale = 1.65) {
    let path = '';
    for (let i = 0; i < HISTORY_SIZE; i++) {
      const count = this.counts[(this.cursor + i + 1) % HISTORY_SIZE];
      if (count) path += `M${i * 4 + 2} 28v-${Math.min(28, 4 + Math.round(scale * Math.log2(count + 1)))}`;
    }
    return path;
  }
}

// Other map probes expose sampled values. Count changes, retaining the
// previous known byte across idle cycles with no driven data.
export class History extends EventHistory {
  private previous: number | null = null;

  constructor(readonly source: Block) { super(); }

  observe(reading: Reading, now: number) {
    const changed = reading.value !== null && this.previous !== null && reading.value !== this.previous;
    // A speaker toggle or a strobe can begin and end in one batch.
    // Count the batch once, even if both the event and its value changed.
    this.add(Number(reading.event || (!reading.baseline && changed)), now);
    if (reading.value !== null) this.previous = reading.value;
  }

  path() { return super.path(6); }
}

export class BoardHistory {
  private readonly sampler: SystemActivitySampler;
  private readonly histories = new Map(systemComponents.map(({ id }) => [id, new EventHistory()]));
  activity?: SystemActivity;

  constructor(pins: ConstructorParameters<typeof SystemActivitySampler>[0]) {
    this.sampler = new SystemActivitySampler(pins);
  }

  sample(cycle: number, elapsed: number) {
    this.activity = this.sampler.sample(cycle, elapsed);
    for (const [id, history] of this.histories) history.add(this.activity[id].delta, elapsed);
  }

  path(id: keyof SystemActivity) { return this.histories.get(id)?.path() ?? ''; }
}

export class MemoryActivity {
  private previous?: Uint8Array;
  readonly level = new Float32Array(REGIONS);
  readonly writes = new Uint8Array(REGIONS);
  start = 0;
  length = 0;
  readonly screen: boolean;
  private time = -1;

  constructor(private readonly runner: Runner) {
    this.screen = runner === 'cpu' || runner === 'apple2' || runner === 'mos6502' || isAo486Runner(runner) || runner === 'sparc64';
    if (runner === 'gameboy') this.length = 65536;
    if (isSerial(runner)) {
      this.start = 0x80000000;
      // The stock xv6 fast boot sets PHYSTOP to $80200000. Linux boots
      // with the full 128 MiB region described by its device tree.
      this.length = runner === 'riscv_linux' ? 0x8000000 : 0x200000;
    }
  }

  // A screen that wasn't being sampled may have changed minutes ago.
  // Establish a fresh baseline on its next frame.
  forgetScreen() {
    this.previous = undefined;
    this.level.fill(0);
  }

  // Screen reads are already needed for painting. Never issue a second read,
  // or read memory-mapped I/O just to light up the map.
  screenBytes(start: number, bytes: Uint8Array) {
    if (!this.screen || !bytes.length || bytes.length > 8192) return false;
    if (!this.previous || this.length !== bytes.length || this.start !== start) {
      this.previous = bytes.slice();
      this.start = start;
      this.length = bytes.length;
      this.level.fill(0);
      return false;
    }
    let changed = false;
    for (let i = 0; i < bytes.length; i++) {
      if (this.previous[i] === bytes[i]) continue;
      this.level[Math.floor(i * REGIONS / this.length)] = 1;
      changed = true;
    }
    this.previous.set(bytes);
    return changed;
  }

  observe(snapshot: ActivitySnapshot, now: number) {
    const fade = this.time < 0 ? 0 : Math.min(1, Math.max(0, now - this.time) / 1000);
    this.time = now;
    if (fade) {
      for (let i = 0; i < this.level.length; i++) this.level[i] = Math.max(0, this.level[i] - fade);
    }
    const { address, operation } = snapshot;
    if (this.screen || !this.length || address == null || !operation) return;
    if (this.runner === 'riscv_linux') {
      // Linux also presents addresses in the linear kernel mapping at
      // $C0000000. Label the sampled range directly and never combine
      // observations from different ranges in one strip.
      const base = address >= 0xc0000000 ? 0xc0000000 : 0x80000000;
      if (address >= base && address < base + this.length && this.start !== base) {
        this.level.fill(0);
        this.writes.fill(0);
        this.start = base;
      }
    }
    const region = Math.floor((address - this.start) * REGIONS / this.length);
    if (region < 0 || region >= REGIONS) return;
    this.level[region] = 1;
    this.writes[region] = Number(operation === 'write');
  }

  range(i: number) {
    const stride = this.length / REGIONS;
    return [this.start + Math.ceil(i * stride), this.start + Math.ceil((i + 1) * stride) - 1];
  }

  get label() {
    if (this.runner === 'gameboy') return 'Cartridge bus';
    if (isAo486Runner(this.runner)) return 'VGA text RAM';
    if (this.runner === 'sparc64') return 'Triangle framebuffer';
    return this.screen ? 'Screen RAM' : 'Data addresses';
  }
}

export function formatValue(reading: Reading) {
  if (reading.value === null) return '—';
  if (reading.label === 'Frame' || reading.label === 'TX bytes' || reading.label === 'Sectors' || reading.label === 'Transfers' ||
      reading.label === 'Keys' || reading.label === 'Pad events' || reading.label === 'W-stage samples' ||
      reading.label === 'Translated stores' || reading.label === 'DRAM reads' || reading.bits === 1) {
    return String(reading.value);
  }
  return hex(reading.value, Math.ceil(reading.bits / 4));
}

export function hex(value: number, digits = 4) {
  return '$' + value.toString(16).padStart(digits, '0').toUpperCase();
}
