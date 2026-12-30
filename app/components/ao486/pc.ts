import type { WasmIrSimulator } from '../sim/runtime/wasm_ir_simulator';
import { checkInt12Chain, isPostInitEip, isRom, prepareBoot } from './bootstrap';
import { PcPeripherals } from './peripherals';

export interface BootMedia {
  boot0: Uint8Array;
  boot1: Uint8Array;
  disk: Uint8Array;
}

// The HDL exports the same low-phase event mask as the native HostBridge.
// Negative responses mean idle. 0xffffffff is a valid unsigned bus word.
const MEMORY_WRITE = 1, MEMORY_READ = 2, IO_READ = 4, IO_WRITE = 8, IRQ_DONE = 16;
interface Cpu {
  ao486_low(ctx: number, reset: number, irq: number, memory: number, io: number, ack: number): number;
  ao486_high(ctx: number): number;
  ao486_read(ctx: number, index: number): number;
}

const bus = [
  'avm_address', 'avm_writedata', 'avm_byteenable', 'avm_burstcount',
  'io_read_address', 'io_read_length', 'io_write_address', 'io_write_length', 'io_write_data',
  'trace_wr_eip', 'pipeline_inst__decode_inst__eip'
] as const;

export const pcCounters = [
  'floppy_sectors_read', 'floppy_sectors_written', 'floppy_last_lba', 'keyboard_count', 'floppy_boot_file', 'startup_key_sent'
];

// All PC state belongs to the simulation worker. Only the selected signal
// samples and the visible VGA page are transferred to the main thread.
export class Ao486Pc {
  readonly ram = new Uint8Array(16 * 1024 * 1024);
  private readonly data = new DataView(this.ram.buffer);
  private readonly io: PcPeripherals;
  private readonly cpu: Cpu;
  private readonly ctx: number;
  private readonly indices: Record<typeof bus[number], number>;
  private ivt?: Uint8Array;
  private cycle = 0;
  private word = 0;
  private beats = 0;
  private ready = 0;
  private ioData = -1;
  private ack = 0;
  private readRequest = -1;
  private writeRequest = -1;
  private writeData = 0;

  constructor(sim: WasmIrSimulator, readonly media: BootMedia, readonly autoStartupKey = true) {
    this.cpu = sim.instance.exports;
    this.ctx = sim.ctx;
    this.indices = Object.fromEntries(bus.map(name => {
      const idx = sim.get_signal_idx(name);
      if (idx < 0) throw new Error('Missing AO486 pin ' + name);
      return [name, idx];
    })) as typeof this.indices;
    prepareBoot(this.ram, media.boot0, media.boot1, media.disk);
    this.ivt = this.ram.slice(0, 0x400);
    this.io = new PcPeripherals(this.ram, media.disk, autoStartupKey);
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
    return [this.io.readCount, this.io.writeCount, this.io.lastSector >>> 0, this.io.keyCount, this.io.bootFile,
      Number(this.io.startupKeySent)];
  }

  enqueue(byte: number) {
    this.io.enqueue(byte);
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

  private pin(name: typeof bus[number]) {
    return this.cpu.ao486_read(this.ctx, this.indices[name]) >>> 0;
  }

  private commit() {
    const addr = this.pin('avm_address') * 4;
    if (addr >= this.ram.length || isRom(addr)) return;
    const lanes = this.pin('avm_byteenable');
    const value = this.pin('avm_writedata');
    for (let i = 0; i < 4; i++) {
      if (lanes & (1 << i)) this.ram[addr + i] = value >>> (8 * i);
    }
    if (addr === 0x48) checkInt12Chain(this.ram);
  }

  private queueIo(events: number) {
    this.ioData = -1;
    this.ack = 0;
    if (events & IO_READ) {
      const port = this.pin('io_read_address');
      const length = Math.max(1, this.pin('io_read_length'));
      const request = port * 8 + length;
      if (request !== this.readRequest) this.ioData = this.io.read(port, length);
      this.readRequest = request;
    } else this.readRequest = -1;
    if (events & IO_WRITE) {
      const port = this.pin('io_write_address');
      const length = Math.max(1, this.pin('io_write_length'));
      const request = port * 8 + length;
      const data = this.pin('io_write_data');
      if (request !== this.writeRequest || data !== this.writeData) {
        this.io.write(port, length, data);
        this.ack = 1;
      }
      this.writeRequest = request;
      this.writeData = data;
    } else this.writeRequest = -1;
  }

  run(count: number) {
    const end = this.cycle + count;
    for (; this.cycle < end; this.cycle++) {
      const reset = this.cycle === 0;
      const returning = this.beats > 0 && this.cycle >= this.ready;
      const memory = returning ? (this.word < this.ram.length ? this.data.getUint32(this.word, true) : 0) : -1;
      const events = this.cpu.ao486_low(this.ctx, +reset, this.io.irqVector(), memory, this.ioData, this.ack);
      if (!reset) {
        if (events & IRQ_DONE) this.io.acknowledge();
        if (events & MEMORY_WRITE) this.commit();
        if (events & MEMORY_READ && !this.beats) {
          // A cache fill needs an extra cycle to select the replacement way.
          this.word = this.pin('avm_address') * 4;
          this.beats = Math.max(1, this.pin('avm_burstcount'));
          this.ready = this.cycle + (this.beats === 8 ? 2 : 1);
        }
        this.queueIo(events);
      }
      const high = this.cpu.ao486_high(this.ctx);
      if (reset) continue;
      if (high & MEMORY_WRITE) this.commit();
      if (this.ivt && (isPostInitEip(this.pin('trace_wr_eip')) || isPostInitEip(this.pin('pipeline_inst__decode_inst__eip')))) {
        this.ram.set(this.ivt);
        this.ivt = undefined;
        this.io.seedPostInit();
      }
      this.io.tick();
      if (returning) {
        this.word += 4;
        this.beats--;
      }
    }
  }
}
