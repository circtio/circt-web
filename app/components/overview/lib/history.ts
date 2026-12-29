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

// Each column counts observed changes over 125 ms of running time. Retain
// aggregate counts only, even if the worker is delivering thousands of batches.
export class History {
  private cursor = 0;
  private time = -1;
  private counts = new Uint8Array(HISTORY_SIZE);
  private previous: number | null = null;

  constructor(readonly source: Block) {}

  observe(reading: Reading, now: number) {
    if (this.time < 0) this.time = now;
    const advance = Math.floor((now - this.time) / 125);
    if (advance > 0) {
      this.time += 125 * advance;
      for (let i = 0; i < Math.min(HISTORY_SIZE, advance); i++) {
        this.cursor = (this.cursor + 1) % HISTORY_SIZE;
        this.counts[this.cursor] = 0;
      }
    }
    // An idle bus has no driven data. Compare the next transfer against the
    // previous known byte even when there were idle cycles in between.
    if (reading.value === null) return;
    if (reading.value !== this.previous && this.previous !== null) {
      if (this.counts[this.cursor] < 255) this.counts[this.cursor]++;
    }
    this.previous = reading.value;
  }

  // A single SVG path per history avoids updating dozens of nodes per paint.
  path() {
    let path = '';
    for (let i = 0; i < HISTORY_SIZE; i++) {
      const count = this.counts[(this.cursor + i + 1) % HISTORY_SIZE];
      if (count) path += `M${i * 4 + 2} 28v-${Math.min(28, 4 + Math.round(6 * Math.log2(count + 1)))}`;
    }
    return path;
  }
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
    this.screen = runner === 'cpu' || runner === 'apple2' || runner === 'mos6502' || runner === 'ao486' || runner === 'sparc64';
    if (runner === 'gameboy') this.length = 65536;
    if (isSerial(runner)) {
      this.start = 0x80000000;
      // The stock xv6 fast boot sets PHYSTOP to $80200000. Linux boots
      // with the full 128 MiB region described by its device tree.
      this.length = runner === 'riscv_linux' ? 0x8000000 : 0x200000;
    }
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
    if (this.runner === 'ao486') return 'VGA text RAM';
    if (this.runner === 'sparc64') return 'Shared mailbox';
    return this.screen ? 'Screen RAM' : 'Data addresses';
  }
}

export function formatValue(reading: Reading) {
  if (reading.value === null) return '—';
  if (reading.label === 'Frame' || reading.label === 'TX bytes' || reading.label === 'Sectors' || reading.label === 'Transfers' ||
      reading.label === 'Keys' || reading.bits === 1) {
    return String(reading.value);
  }
  return hex(reading.value, Math.ceil(reading.bits / 4));
}

export function hex(value: number, digits = 4) {
  return '$' + value.toString(16).padStart(digits, '0').toUpperCase();
}
