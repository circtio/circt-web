import type { WasmIrSimulator } from '../sim/runtime/wasm_ir_simulator';
import type { Execution } from '../sim/runtime/machine_protocol';
import { guest } from './model';

const boot = new Uint8Array(guest.boot);
const program = new Uint8Array(guest.program);

// The worker copies the mailbox, bus witnesses and 1-bit raster between
// advances. Reading them in separate messages could expose a partial row.
export const FLAGS = guest.mailboxSize;
export const FRAME = FLAGS + 12;
export const FRAME_SIZE = guest.width * guest.height / 8;
export const PACKET_SIZE = FRAME + FRAME_SIZE;

export class SparcBoard {
  private cycles = 0;
  finished?: Execution['finished'];

  constructor(private sim: WasmIrSimulator, private image?: { bytes: Uint8Array; address: number; entry: number }) {
    if (sim.runner_kind() !== 'sparc64') throw new Error('SPARC64 requires the W1 model');
    this.reset();
  }

  reset() {
    const { sim } = this;
    let romBytes = boot, codeBytes = program;
    if (this.image) {
      const { address, bytes, entry } = this.image;
      // Keep all four aliases and reset branches. Set %g6 and jump to
      // the actual entry, including when a user places data before code.
      romBytes = boot.slice();
      const view = new DataView(romBytes.buffer);
      view.setUint32(32, 0x0d000000 | (entry >>> 10));
      view.setUint32(36, 0x81c1a000 | (entry & 1023));
      codeBytes = new Uint8Array(address - guest.programBase + bytes.length);
      codeBytes.set(bytes, address - guest.programBase);
    }
    const ok = sim.withAllocatedBytes(romBytes, (rom: number, size: number) =>
      sim.withAllocatedBytes(codeBytes, (code: number, length: number) =>
        sim.instance.exports.sparc64_load(sim.ctx, rom, size, code, length, 0)));
    if (!ok) throw new Error('Could not load SPARC64 firmware');
    this.cycles = 0;
    this.finished = undefined;
  }

  run(count: number) {
    if (this.finished) return 0;
    const budget = this.image ? count : Math.min(count, guest.maxCycles - this.cycles);
    const ran = this.sim.instance.exports.sparc64_run(this.sim.ctx, budget);
    if (!(ran > 0 && ran <= budget)) throw new Error('Invalid SPARC64 cycle count');
    this.cycles += ran;
    const status = this.sim.peek('mailbox_status');
    if (this.sim.peek('wb_faults') || (status && status !== 1)) this.finished = 'failed';
    else if (status === 1) this.finished = 'passed';
    else if (!this.image && this.cycles === guest.maxCycles) this.finished = 'timeout';
    return ran;
  }

  screen() {
    const packet = new Uint8Array(PACKET_SIZE);
    packet.set(this.sim.memory_read(guest.mailboxBase, guest.mailboxSize));
    packet.set(this.sim.memory_read(guest.frameBase, FRAME_SIZE), FRAME);
    const view = new DataView(packet.buffer, FLAGS);
    view.setUint16(0, this.sim.peek('mailbox_writes'), true);
    view.setUint32(4, this.sim.peek('wb_faults'), true);
    view.setUint32(8, this.cycles, true);
    return packet;
  }
}
