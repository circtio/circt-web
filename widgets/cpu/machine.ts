import type { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';
import type { Command, Sample } from '../protocol';
import { base, cell, columns, displayProgram, displays, rows } from './display';

const blankDisplay = new Uint8Array(rows * columns);
const probes = [
  'state_out', 'mem_addr', 'mem_read_en', 'mem_data_out', 'mem_data_latched',
  'alu__a', 'alu__b', 'alu__result', 'alu__cout', 'alu__overflow', 'acc__en',
  'decoder__instruction', 'decoder__sta_indirect', 'indirect_addr'
];

export function createCpu(sim: WasmIrSimulator, inspect = false) {
  let lhs = 5, rhs = 3, ticks = 0, program = 0, target = base;
  let trace: Sample[] = [];

  function sample(): Sample {
    const [temp, result] = sim.runner_read_memory(0x0e, 2);
    const pins: Sample['pins'] = {
      lhs, rhs, temp, result, program, pc_out: sim.peek('pc_out'), acc_out: sim.peek('acc_out'),
      mem_write_en: sim.peek('mem_write_en'), zero: sim.peek('zero_flag_out'), halted: sim.peek('halted')
    };
    if (inspect) for (const probe of probes) pins[probe] = sim.peek(probe);
    if (program) {
      pins.target = target;
      pins.display = sim.runner_read_memory(target, 1)[0];
    }
    return { ticks, pins };
  }

  function current(): Sample {
    return inspect ? { ...trace[trace.length - 1], trace: trace.slice() } : sample();
  }

  function load() {
    const entry = program ? 0 : 0x20;
    const code = program ? displayProgram(target, displays[program - 1].glyph)
      : Uint8Array.of(0xa0, lhs, 0x2e, 0xa0, rhs, 0x3e, 0x2f, 0xf0);
    if (!sim.runner_load_memory(code, entry)
        || !sim.runner_load_memory(Uint8Array.of(0, 0), 0x0e)
        || (program && !sim.runner_load_memory(blankDisplay, base))
        || !sim.runner_set_reset_vector(entry)) throw new Error('Unable to load the CPU8 program');
    sim.reset();
    ticks = 0;
    trace = inspect ? [sample()] : [];
  }

  function cycle() {
    if (sim.runner_run_cycles(1)?.cycles_run !== 1) throw new Error('CPU clock stalled');
    ticks++;
    if (inspect) {
      trace.push(sample());
      if (trace.length > 64) trace.shift();
    }
  }

  function seek(clock: number) {
    if (clock < ticks) load();
    while (ticks < Math.min(clock, 64) && !sim.peek('halted')) cycle();
  }

  function apply(command: Command): Sample {
    if (command.type === 'reset') {
      lhs = (command.lhs ?? lhs) & 255;
      rhs = (command.rhs ?? rhs) & 255;
      load();
    }
    if (command.type === 'control' && Number.isInteger(command.value)) {
      const { name, value } = command;
      if (name === 'program' && value >= 0 && value <= displays.length) {
        program = value;
        const preset = displays[value - 1];
        if (preset) target = base + cell(preset.row, preset.column);
        load();
      }
      if (name === 'cell' && program && value >= 0 && value < blankDisplay.length) {
        target = base + value;
        load();
        seek(26); // First edge after the indirect write.
      }
      if (name === 'seek') seek(value);
      if (name === 'cycle' && value === 1 && !sim.peek('halted')) cycle();
    }
    if (command.type === 'step' && !sim.peek('halted')) {
      // One user-visible step ends at S_FETCH or S_HALT. The initial
      // transition from S_RESET to S_FETCH hasn't retired an instruction.
      for (let cycles = 0; cycles < 16; cycles++) {
        cycle();
        if (sim.peek('halted') || (ticks > 1 && sim.peek('state_out') === 1)) return current();
      }
      throw new Error('CPU did not reach an instruction boundary');
    }
    return current();
  }

  load();
  return { current, apply };
}
