import type { WasmIrSimulator } from '../sim/runtime/wasm_ir_simulator';
import { bootSectors } from './boot_progress';
import { isRom, prepareBoot } from './bootstrap';
import { firmware } from './media';

export interface BootMedia {
  boot0: Uint8Array;
  boot1: Uint8Array;
  disk: Uint8Array;
}

// Both C++ runners accept an unsigned 32-bit batch. Reject truncation
// before releasing input or advancing the machine, including on retry.
export function checkClockCount(count: number) {
  if (!Number.isInteger(count) || count < 0 || count > 0xffffffff) {
    throw new RangeError('AO486 clock count must be an unsigned 32-bit integer');
  }
}

interface PcExports {
  ao486_pc_mount(ctx: number, disk: number, bootMap: number, disableStartupKey: number, unixSeconds: number): number;
  ao486_key(ctx: number, byte: number): number;
  ao486_counter(ctx: number, index: number): number;
}

export const pcCounters = [
  'floppy_sectors_read', 'floppy_sectors_written', 'floppy_last_lba', 'keyboard_count', 'floppy_boot_file', 'startup_key_sent'
];

// The PC owns the bus and peripherals inside WebAssembly. The worker
// mounts each cold boot into that same RAM and copies out display samples.
export class Ao486Pc {
  readonly ram: Uint8Array;
  private readonly pc: PcExports;

  constructor(private readonly sim: WasmIrSimulator, readonly media: BootMedia, readonly autoStartupKey = true) {
    this.pc = sim.instance.exports;
    for (const name of ['ao486_pc_mount', 'ao486_key', 'ao486_counter'] as const) {
      if (typeof this.pc[name] !== 'function') throw new Error('Missing AO486 CPU export ' + name);
    }
    // The loader verifies digests. Check sizes again before the module
    // copies the fixed-length disk image and its FAT12 boot map.
    for (const file of firmware) {
      const bytes = media[file.id];
      if (!(bytes instanceof Uint8Array) || bytes.length !== file.size) {
        throw new Error('Expected ' + file.name + ' (' + file.size + ' bytes)');
      }
    }
    const start = sim.withAllocatedBytes(media.disk, (disk: number) =>
      sim.withAllocatedBytes(bootSectors(media.disk), (map: number) =>
        this.pc.ao486_pc_mount(sim.ctx, disk, map, Number(!autoStartupKey), Math.floor(Date.now() / 1000))));
    if (!start) throw new Error('Could not mount AO486 boot media');
    this.ram = new Uint8Array(sim.memoryBuffer(), start, 16 * 1024 * 1024);
    prepareBoot(this.ram, media.boot0, media.boot1, media.disk);
  }

  screen() {
    const page = this.ram[0x462] & 7;
    const start = 0xb8000 + 4000 * page;
    const cursor = 0x450 + 2 * page;
    const result = new Uint8Array(4002);
    result.set(this.ram.subarray(start, start + 4000));
    result.set(this.ram.subarray(cursor, cursor + 2), 4000);
    return result;
  }

  counters() {
    return pcCounters.map((_, index) => this.pc.ao486_counter(this.sim.ctx, index) >>> 0);
  }

  enqueue(byte: number) {
    this.pc.ao486_key(this.sim.ctx, byte);
  }

  read(address: number, length: number) {
    return this.ram.slice(address, address + length);
  }

  write(address: number, bytes: Uint8Array) {
    if (!Number.isSafeInteger(address) || address < 0 || address + bytes.length > this.ram.length) return false;
    for (let i = 0; i < bytes.length; i++) if (isRom(address + i)) return false;
    this.ram.set(bytes, address);
    return true;
  }

  run(count: number) {
    checkClockCount(count);
    const result = this.sim.runner_run_cycles(count);
    if (result?.cycles_run !== count) throw new Error('AO486 CPU failed to advance');
    return result;
  }
}
