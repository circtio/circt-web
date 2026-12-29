import type { WasmIrSimulator } from '../app/components/sim/runtime/wasm_ir_simulator';
import type { Command, Sample } from './protocol';

export const operations = ['ADD','SUB','AND','OR','XOR','NOT','SHL','SHR','SAR','ROL','ROR','MUL','DIV','MOD','INC','DEC'];
export const situations = ['EX/MEM wins', 'MEM/WB wins', 'Load-use', 'Redirect', 'Ignore x0'];
export type Component = 'register' | 'ram' | 'alu' | 'pipeline';
const initial: Record<Component, Record<string, number>> = {
  register: { en: 1, d: 42, rst: 0 },
  ram: { addr: 16, din: 65, we: 1 },
  alu: { a: 127, b: 1, op: 0, cin: 0 },
  pipeline: { example: 0 }
};

export function isComponent(name: string): name is Component {
  return Object.hasOwn(initial, name);
}

function valid(demo: Component, name: string, value: number) {
  if (!Object.hasOwn(initial[demo], name) || !Number.isInteger(value) || value < 0) return false;
  if (name === 'example') return value < situations.length;
  if (name === 'op') return value < operations.length;
  return value < (['rst','en','we','cin'].includes(name) ? 2 : 256);
}

// Each row is a set of input wires, never the expected forwarding or stall decision.
function pipelineInputs(example: number) {
  const load = example === 2 || example === 3;
  const source = example === 4 ? 0 : 5;
  return {
    ex_rs1_addr: source, ex_rs2_addr: 7, mem_rd_addr: example === 1 ? 6 : source,
    mem_reg_write: Number(!load), wb_rd_addr: source, wb_reg_write: Number(!load),
    id_rs1_addr: source, id_rs2_addr: 8, ex_rd_addr: source, ex_mem_read: Number(load || example === 4),
    mem_mem_read: 0, branch_taken: Number(example === 3), jump: 0
  };
}

/** Combinational probes and clocked storage share the interpreter. RAM has no
 * reset pin, so Reset gives it a fresh instance with zero-initialized memory. */
export function createComponent(demo: Component, factories: (() => WasmIrSimulator)[]) {
  let sims: WasmIrSimulator[] = [];
  let ticks = 0;
  let state = { ...initial[demo] };
  const clocked = demo === 'register' || demo === 'ram';
  function drive() {
    const values: Record<string, number> = demo === 'pipeline' ? pipelineInputs(state.example) : state;
    for (const sim of sims) {
      for (const pin of sim.input_names() as string[]) {
        if (!sim.poke(pin, pin === 'clk' ? 0 : values[pin])) throw new Error('Invalid pin ' + pin);
      }
      sim.evaluate();
    }
  }
  const close = () => { for (const sim of sims.splice(0)) sim.destroy(); };
  function reset() {
    close();
    try {
      for (const make of factories) sims.push(make());
      state = { ...initial[demo] };
      ticks = 0;
      drive();
    } catch (error) { close(); throw error; }
  }
  function current(): Sample {
    const pins: Record<string, number> = {};
    for (const sim of sims) {
      for (const name of [...sim.input_names(), ...sim.output_names()] as string[]) pins[name] = sim.peek(name);
    }
    if (demo === 'pipeline') pins.example = state.example;
    return { ticks, pins };
  }
  reset();
  return {
    close, current,
    apply(command: Command) {
      if (command.type === 'reset') reset();
      if (command.type === 'control' && valid(demo, command.name, command.value)) {
        state[command.name] = command.value;
        drive();
        if (!clocked) ticks++;
      }
      if (command.type === 'step' && clocked) {
        drive();
        sims[0].poke('clk', 1);
        sims[0].tick();
        sims[0].evaluate();
        ticks++;
      }
      return current();
    }
  };
}
