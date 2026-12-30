import type { WasmIrSimulator } from '../sim/runtime/wasm_ir_simulator';
import type { Execution } from '../sim/runtime/machine_protocol';
import { guest } from './model';

const boot = new Uint8Array(guest.boot);
const program = new Uint8Array(guest.program);

// One coherent sample of the two memory windows and the bus acknowledgments
// that make the words valid. Clock and stores belong to the same worker tick.
export const INPUTS = guest.mailboxSize;
export const FLAGS = INPUTS + 64;
export const PACKET_SIZE = FLAGS + 12;

export class SparcBoard {
  private cycles = 0;
  finished?: Execution['finished'];

  constructor(private sim: WasmIrSimulator) {
    if (sim.runner_kind() !== 'sparc64') throw new Error('SPARC64 requires the W1 model');
    this.reset();
  }

  reset() {
    const { sim } = this;
    const ok = sim.withAllocatedBytes(boot, (rom: number, size: number) =>
      sim.withAllocatedBytes(program, (code: number, length: number) =>
        sim.instance.exports.sparc64_load(sim.ctx, rom, size, code, length, guest.inputBase)));
    if (!ok) throw new Error('Could not load SPARC64 firmware');
    this.cycles = 0;
    this.finished = undefined;
  }

  run(count: number) {
    if (this.finished) return 0;
    const budget = Math.min(count, guest.maxCycles - this.cycles);
    const ran = this.sim.instance.exports.sparc64_run(this.sim.ctx, budget);
    if (!(ran > 0 && ran <= budget)) throw new Error('Invalid SPARC64 cycle count');
    this.cycles += ran;
    const status = this.sim.peek('mailbox_status');
    if (this.sim.peek('wb_faults') || (status && status !== 1)) this.finished = 'failed';
    else if (status === 1) this.finished = 'passed';
    else if (this.cycles === guest.maxCycles) this.finished = 'timeout';
    return ran;
  }

  screen() {
    const packet = new Uint8Array(PACKET_SIZE);
    packet.set(this.sim.memory_read(guest.mailboxBase, guest.mailboxSize));
    packet.set(this.sim.memory_read(guest.inputBase, 64), INPUTS);
    const view = new DataView(packet.buffer, FLAGS);
    view.setUint8(0, this.sim.peek('input_reads'));
    view.setUint16(2, this.sim.peek('mailbox_writes'), true);
    view.setUint32(4, this.sim.peek('wb_faults'), true);
    view.setUint32(8, this.cycles, true);
    return packet;
  }
}
