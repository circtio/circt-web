import type { WasmIrSimulator } from '../sim/runtime/wasm_ir_simulator';
import { firmware } from './media';
import { checkClockCount, type BootMedia } from './pc';

interface SystemExports {
  ao486_mount(ctx: number, boot0: number, boot1: number, disk: number, disableStartupKey: number): number;
  ao486_key(ctx: number, byte: number): number;
  ao486_screen(ctx: number): number;
  ao486_read_memory(ctx: number, address: number, dst: number, length: number): number;
}

// system.v and the external devices advance together inside the module.
// Only media, key presses and copies of the current display and RAM cross
// the JS boundary. The board handles peripheral I/O in HDL.
export class Ao486System {
  private readonly board: SystemExports;
  private readonly pending: number[] = [];

  constructor(private readonly sim: WasmIrSimulator, media: BootMedia, autoStartupKey = true) {
    this.board = sim.instance.exports;
    for (const name of ['ao486_mount', 'ao486_key', 'ao486_screen', 'ao486_read_memory'] as const) {
      if (typeof this.board[name] !== 'function') throw new Error('Missing AO486 system export ' + name);
    }
    // The loader verifies the digests. Recheck lengths at this boundary as
    // ao486_mount copies fixed-size buffers and retains them across resets.
    for (const file of firmware) {
      const bytes = media[file.id];
      if (!(bytes instanceof Uint8Array) || bytes.length !== file.size) {
        throw new Error('Expected ' + file.name + ' (' + file.size + ' bytes)');
      }
    }
    const mounted = sim.withAllocatedBytes(media.boot0, (boot0: number) =>
      sim.withAllocatedBytes(media.boot1, (boot1: number) =>
        sim.withAllocatedBytes(media.disk, (disk: number) =>
          this.board.ao486_mount(sim.ctx, boot0, boot1, disk, Number(!autoStartupKey)))));
    if (mounted !== 1) throw new Error('Could not mount AO486 firmware and boot disk');
  }

  reset() {
    this.pending.length = 0;
    this.sim.reset();
  }

  enqueue(byte: number) {
    // A return value of zero means the physical keyboard queue is full.
    // -1 denotes an unsupported character and must not stall later input.
    if (this.pending.length || this.board.ao486_key(this.sim.ctx, byte) === 0) this.pending.push(byte);
  }

  run(count: number) {
    checkClockCount(count);
    let sent = 0;
    while (sent < this.pending.length && this.board.ao486_key(this.sim.ctx, this.pending[sent]) !== 0) sent++;
    if (sent) this.pending.splice(0, sent);
    const result = this.sim.runner_run_cycles(count);
    if (result?.cycles_run !== count) throw new Error('AO486 system failed to advance');
    return result;
  }

  screen(): Uint8Array {
    const start = this.board.ao486_screen(this.sim.ctx);
    if (!start) throw new Error('AO486 VGA page unavailable');
    return this.sim.u8().slice(start, start + 80 * 25 * 2 + 2);
  }

  read(address: number, length: number) {
    return this.sim.readBytesViaExport(this.board.ao486_read_memory, address, length);
  }
}
