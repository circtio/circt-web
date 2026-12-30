import type { SourcePoint, SourceRun } from '../runtime/machine_protocol';
import type { WasmIrSimulator } from '../runtime/wasm_ir_simulator';

export const instructionClockLimit = 8192;

function sourceMatcher(source: SourceRun) {
  if ('addresses' in source) {
    const stops = new Set(source.addresses);
    return (address: number) => stops.has(address);
  }
  const { start, instructionBits } = source;
  return (address: number) => {
    const offset = address - start;
    return offset >= 0 && offset < instructionBits.length * 8 &&
      !!(instructionBits[offset >>> 3] & (1 << (offset & 7)));
  };
}

type Sample = () => number;
type Probe = { pc: Sample; ready: Sample; preview?: Sample };

// A PC used for display may point into an operand or a speculative fetch.
// Check the opcode boundary on this particular board for a source stop.
export function programClock(sim: WasmIrSimulator, id: string) {
  function pin(name: string): Sample {
    const idx = sim.get_signal_idx(name);
    if (idx >= 0) return () => sim.peek_by_idx(idx) >>> 0;
    if (sim.has_signal(name)) return () => sim.peek(name) >>> 0;
    throw new Error('Missing instruction signal ' + name);
  }
  const high = () => 1;
  const match = (name: string, value: number) => {
    const read = pin(name);
    return () => Number(read() === value);
  };
  const ordinary = (signal: string, ready: Sample = high): Probe[] =>
    [{ pc: pin(signal), ready }];
  function probes(): Probe[] {
    switch (id) {
      case 'cpu': return ordinary('pc_out', match('state_out', 1));
      case 'mos6502': return ordinary('reg_pc', pin('sync'));
      case 'apple2': return ordinary('pc_debug', pin('cycle2_debug'));
      case 'gameboy': {
        const m = pin('debug_m_cycle'), t = pin('debug_t_state');
        return ordinary('debug_pc', () => Number(m() === 1 && t() === 1));
      }
      case 'riscv': case 'riscv_linux': return ordinary('debug_pc');
      case 'riscv_pipeline': {
        const pc = pin('ex_pc'), ready = match('ex_is_bubble', 0);
        const decode = pin('id_pc'), opcode = pin('id_opcode'), fetch = pin('current_pc');
        // Stalls, reset and taken branches clear EX. Show the oldest
        // incoming instruction, but break only once it reaches valid EX.
        return [{ pc, ready, preview: () => ready() ? pc() : opcode() ? decode() : fetch() }];
      }
      case 'ao486': return ordinary('physical_pc', pin('trace_wr_finished'));
      case 'ao486_cpu': return [{
        pc: () => sim.instance.exports.ao486_program_pc(sim.ctx) >>> 0, ready: pin('trace_wr_finished')
      }];
      case 'sparc64':
        return [0, 1].map(core => {
          const valid = pin('core' + core + '_execute_valid'), hi = pin('core' + core + '_execute_pc_hi');
          return { pc: pin('core' + core + '_execute_pc_lo'), ready: () => Number(valid() && !hi()) };
        });
      default: throw new Error('This model has no program counter');
    }
  }
  const cores = probes();
  const positions = () => cores.map(c => (c.preview ?? c.pc)());
  // Apple II resets into a synthetic JMP at PC zero to read the vector.
  // Ignore that initial latch even when a user program starts at $0000.
  let resetJump = id === 'apple2';
  function check(source: SourceRun) {
    const matches = sourceMatcher(source);
    return (advanced: boolean): SourcePoint | undefined => {
      if (!advanced && (source.resume || resetJump)) return;
      resetJump = false;
      for (let core = 0; core < cores.length; core++) {
        const c = cores[core];
        if (!c.ready()) continue;
        const address = c.pc();
        if (matches(address)) return { address, core };
      }
    };
  }
  return { positions, check, clear: () => { resetJump = false; } };
}
