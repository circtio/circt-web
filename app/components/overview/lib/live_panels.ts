import type { WatchEntryModel } from '../../../types/models';
import type { ProgramImage } from '../../editor/assembler';
import { canSamplePin, type SnapshotSource } from '../../sim/runtime/backend_defs';
import type { Runner } from './catalog';
import { firstDigit, scoreAddress } from '../../processors/experiments';
import { isHistorical } from '../../processors/history';
import { historicalExperiments } from '../../processors/historical_models';
import { instruments } from '../../processors/instruments';
import { HISTORY_SIZE } from './history';

export interface PreviewPins extends SnapshotSource {
  has_signal(name: string): boolean;
  peek(name: string): number;
}

export function memoryRegion(runner: Runner, hires = false, image?: ProgramImage, variant?: number) {
  if (image) return { name: 'Program', short: 'Program', address: image.address, length: image.bytes.length };
  if (isHistorical(runner)) {
    const { region: name } = instruments[runner];
    const { addressSpace: length } = historicalExperiments[runner].memory;
    return { name, short: name, address: 0, length };
  }
  switch (runner) {
    case 'boom': return { name: 'Result mailbox', short: 'Result', address: 0x10020000, length: 8 };
    case 'a2o': return { name: 'Product and reload', short: 'Result', address: 0x1000, length: 68 };
    case 'sparc_t2': return { name: 'Rows and inverse', short: 'Rows', address: 0x1000, length: 128 };
    case 'sparc_t1': return { name: 'L2 readback window', short: 'L2', address: 0, length: 129 };
    case 'nvdla': return variant != null && variant < firstDigit
      ? { name: 'INT8 output tensor', short: 'Output', address: 0x800, length: 512 }
      : { name: 'MNIST scores · digits 0–9', short: 'Scores', address: scoreAddress, length: 10 };
    case 'ao486':
    case 'ao486_cpu':
      return { name: 'VGA text', short: 'VGA', address: 0xb8000, length: 4000 };
    case 'apple2':
    case 'mos6502':
      if (hires) return { name: 'Hi-res page 1', short: 'Hi-res', address: 0x2000, length: 0x2000 };
      return { name: 'Text page 1', short: 'Text', address: 0x400, length: 0x400 };
    case 'cpu':
      return { name: 'Text RAM', short: 'Text', address: 0x800, length: 80 * 24 };
    case 'gameboy':
      return { name: 'Video RAM', short: 'VRAM', address: 0x8000, length: 0x2000 };
    case 'sparc64':
      return { name: 'Framebuffer', short: 'Frame', address: 0x2000, length: 4096 };
    case 'riscv':
    case 'riscv_linux':
    case 'riscv_pipeline':
      return { name: 'RAM', short: 'RAM', address: 0x80000000, length: runner === 'riscv_linux' ? 0x8000000 : 0x200000 };
  }
}

// Page offsets are relative to the start of the region. Keep unsigned RV32
// addresses intact and read just the available bytes on the last page.
export function addressWindow(
  region: { address: number; length: number }, capacity: number, pcs: readonly number[], pinned?: number
) {
  const pc = pcs.find(n => n >= region.address && n < region.address + region.length);
  const target = pinned ?? (pc == null ? 0 : pc - region.address);
  const offset = Math.floor(Math.max(0, Math.min(target, region.length - 1)) / capacity) * capacity;
  return {
    offset, address: region.address + offset, length: Math.min(capacity, region.length - offset),
    previous: offset > 0, next: offset + capacity < region.length
  };
}

export function programCounters(
  runner: Runner, sim: PreviewPins, program?: { pc?: number | null; pcs?: readonly number[] }
) {
  // Keep the stopped core's location first, while marking every core in view.
  const pc = program?.pc;
  const pcs = program?.pcs;
  if (pc != null) return [...new Set([pc, ...(pcs ?? [])])];
  if (pcs?.length) return pcs;
  function first(...names: string[]) {
    const name = names.find(name => sim.has_signal(name));
    return name ? [sim.peek(name) >>> 0] : [];
  }
  switch (runner) {
    // An x86 EIP without CS is not a physical address.
    case 'ao486':
    case 'ao486_cpu': return first('physical_pc');
    case 'cpu': return first('pc_out');
    case 'a2o': return first('pc');
    case 'mos6502': return first('reg_pc', 'pc_debug');
    case 'apple2': return first('pc_debug', 'cpu__debug_pc');
    case 'gameboy': return first('debug_pc');
    case 'riscv_pipeline':
      return first('ex_is_bubble')[0] ? first('inst_addr') : first('ex_pc', 'inst_addr');
    case 'riscv_linux': return first('inst_addr', 'debug_pc');
    case 'riscv': return first('debug_pc', 'inst_addr');
    case 'sparc64': return [0, 1].flatMap(core => {
      const prefix = 'core' + core + '_execute_';
      if (!first(prefix + 'valid')[0] || first(prefix + 'pc_hi')[0]) return [];
      return first(prefix + 'pc_lo');
    });
    default: return [];
  }
}

interface Pin { name: string; width: number }
interface Snapshot { cycle: number; values: number[] }

// Select from the actual watch list. Defer reset and clock inputs so the
// preview also fits changing pins when the board always stops on one edge.
function watched(sim: PreviewPins, watches: ReadonlyMap<string, WatchEntryModel>) {
  const pins: Pin[] = [];
  const controls: Pin[] = [];
  for (const [name, info] of watches) {
    const width = info.width ?? 1;
    if (width < 1 || width > 32 || !sim.has_signal(name) || !canSamplePin(sim, name)) continue;
    const group = /^(?:clk|clock|clk_sys|clock_rate|rst|reset)$/i.test(name) ? controls : pins;
    group.push({ name, width });
    if (pins.length === 10) break;
  }
  return pins.concat(controls).slice(0, 10);
}

/** Samples share the accepted machine boundary. No VCD subscription or clock commands. */
export class SampleHistory {
  private pins: Pin[] = [];
  private ring: Snapshot[] = [];
  private next = 0;

  capture(sim: PreviewPins, watches: ReadonlyMap<string, WatchEntryModel>, cycle: number) {
    const pins = watched(sim, watches);
    const same = pins.length === this.pins.length &&
      pins.every((pin, i) => pin.name === this.pins[i].name && pin.width === this.pins[i].width);
    const latest = this.ring[(this.next + HISTORY_SIZE - 1) % HISTORY_SIZE];
    if (!same || (latest && cycle < latest.cycle)) {
      this.pins = pins;
      this.ring = [];
      this.next = 0;
    } else if (latest?.cycle === cycle) {
      return;
    }
    if (!pins.length) return;
    this.ring[this.next] = { cycle, values: pins.map(pin => sim.peek(pin.name) >>> 0) };
    this.next = (this.next + 1) % HISTORY_SIZE;
  }

  view(limit = HISTORY_SIZE) {
    const count = Math.min(this.ring.length, limit);
    const rows = Array.from({ length: count }, (_, i) => this.ring[(this.next - count + i + HISTORY_SIZE) % HISTORY_SIZE]);
    return {
      cycles: rows.map(row => row.cycle),
      lanes: this.pins.map((pin, i) => ({ ...pin, samples: rows.map(row => row.values[i]) }))
    };
  }
}

// Each sample owns ten horizontal units. Digital edges and paired bus rails
// meet exactly where the corresponding observed value changed.
export function signalPath(samples: readonly number[], width: number) {
  if (!samples.length) return '';
  const rail = (start: number) => {
    let y = start;
    let path = 'M' + (samples.length === 1 ? 9 : 0) + ' ' + y;
    for (let i = 1; i < samples.length; i++) {
      if (samples[i] === samples[i - 1]) continue;
      y = 24 - y;
      path += width === 1 ? 'H' + i * 10 + 'V' + y : 'H' + (i * 10 - 1) + 'L' + (i * 10 + 1) + ' ' + y;
    }
    return path + 'H' + samples.length * 10;
  };
  return width === 1 ? rail(samples[0] ? 5 : 19) : rail(6) + rail(18);
}
