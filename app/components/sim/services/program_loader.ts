import { startRealMode } from '../../ao486/program';
import { SparcBoard } from '../../sparc64/board';
import type { MachineProgram } from '../runtime/machine_protocol';
import type { WasmIrSimulator } from '../runtime/wasm_ir_simulator';
import { bootstrapMos6502Runner, restoreRiscvStartPc } from './initializer_runtime_service';
import { resetBoard } from './reset_sequence';

export function validateProgram(program: MachineProgram, runner: unknown) {
  const { id, bytes, address, entry } = program;
  if (id !== runner || !Number.isInteger(address) || !Number.isInteger(entry) ||
      !(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 65536 ||
      entry < address || entry >= address + bytes.length) {
    throw new Error('Invalid program image or target');
  }
  function range(start: number, end: number) {
    if (address < start || address + bytes.length > end) {
      throw new Error('Program must fit in 0x' + start.toString(16) + '–0x' + (end - 1).toString(16));
    }
  }
  switch (id) {
    case 'cpu': return range(0, 0x10000);
    case 'mos6502': return range(0, 0xfffc);
    case 'apple2': return range(0, 0xc000);
    case 'ao486': case 'ao486_cpu': return range(0x20000, 0x30000);
    case 'gameboy': return range(0x150, 0x8000);
    case 'sparc64':
      if (entry % 4) throw new Error('Align the SPARC entry to four bytes');
      return range(0x10000, 0x20000);
    case 'riscv': case 'riscv_linux': case 'riscv_pipeline':
      if (entry % 4) throw new Error('Align the RISC-V entry to four bytes');
      return range(0x80000000, 0x80010000);
    default: throw new Error('Select a machine with a program loader');
  }
}

export async function loadProgram(sim: WasmIrSimulator, program: MachineProgram, runner: unknown) {
  validateProgram(program, runner);
  const { bytes, address, entry, id } = program;
  if (id === 'ao486' || id === 'ao486_cpu') return { pc: startRealMode(sim, id === 'ao486', program) };
  if (id === 'sparc64') return { sparc: new SparcBoard(sim, program) };
  const rv = id.startsWith('riscv');
  // Clear any previous guest and screen in the program window. A program
  // does not share a reset vector, UART history or text page with a demo.
  const base = rv ? 0x80000000 : 0;
  const ram = new Uint8Array(id === 'apple2' ? 0xc000 : 65536);
  ram.set(bytes, address - base);
  if (!sim.runner_load_memory(ram, base)) throw new Error('This backend could not load program RAM');
  if (!sim.runner_set_reset_vector(entry)) throw new Error('The reset vector could not be set');
  if (id === 'apple2') {
    // A normal HDL reset also releases the board for ten clocks and can
    // skip short programs. Stop at the end of the reset pulse instead.
    resetBoard(sim, 0);
  } else {
    sim.reset();
    if (rv) {
      sim.runner_riscv_clear_uart_tx();
      restoreRiscvStartPc({ sim }, entry);
    }
    if (id === 'mos6502') await bootstrapMos6502Runner({ sim });
  }
  return {};
}
