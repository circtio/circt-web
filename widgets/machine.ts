import { create as palette } from './books/game-boy/machine';
import { create as echoRiscV } from './books/risc-v/machine';
import { create as echoApple } from './books/apple-ii/machine';
import { create as checksum6502 } from './books/mos-6502/machine';
import { create as checksum8 } from './books/cpu8/machine';
import { create as wrap } from './books/foundations/machine';
import { describeLocalPlan, validatePlan } from '../app/components/sim/runtime/execution_plan';
import { WasmIrSimulator } from '../app/components/sim/runtime/wasm_ir_simulator';
import { createWasmImportObject } from '../app/components/sim/controllers/runtime_controller';
import { createGameBoy } from './gameboy/machine';
import { createCpu } from './cpu/machine';
import { createApple2 } from './apple2/machine';
import { createMos6502 } from './mos6502/machine';
import { createRiscv } from './riscv/machine';
import { createComponent, isComponent } from './components';
import type { Command, Demo, Sample } from './protocol';

export type { Demo } from './protocol';
export type ReadAsset = (path: string) => Promise<Uint8Array>;

export interface Machine {
  current(): Sample;
  apply(command: Command): Sample;
  close(): void;
}

function chip(sim: WasmIrSimulator, demo: Demo) {
  const names = [...sim.input_names(), ...sim.output_names()] as string[];
  let ticks = 0;
  function drive(pin: string, value: number) {
    if (!sim.poke(pin, value)) throw new Error('Invalid pin ' + pin);
  }
  function clock(reset: number) {
    drive('rst', reset);
    drive('clk', 0);
    sim.evaluate();
    drive('clk', 1);
    sim.tick();
    if (reset) drive('rst', 0);
    ticks = reset ? 0 : ticks + 1;
  }
  function current(): Sample {
    return { ticks, pins: Object.fromEntries(names.map(name => [name, sim.peek(name)])) };
  }
  if (demo === 'counter') clock(1);
  else sim.evaluate();
  return {
    current,
    apply(command: Command) {
      if (command.type === 'inputs' && demo !== 'counter') {
        drive('a', command.a);
        drive('b', command.b);
        if (demo === 'adder') drive('cin', command.cin ?? 0);
        sim.evaluate();
      } else if (demo === 'counter' && (command.type === 'step' || command.type === 'reset')) {
        clock(Number(command.type === 'reset'));
      }
      return current();
    }
  };
}

/** Only the worker and tests import this module. Every instance owns its own
 * Wasm memory and clock. The hosted page only ever sees sampled outputs. */
export async function createMachine(demo: Demo, read: ReadAsset, inspect = false, preset = ''): Promise<Machine> {
  if (demo === 'mos6502' && preset === 'checksum') return checksum6502(read);
  if (demo === 'mos6502') return createMos6502(read, inspect);
  if (demo === 'apple2' && preset === 'echo') return echoApple(read);
  if (demo === 'apple2') return createApple2(read, inspect);
  if (demo === 'riscv' && preset === 'echo') return echoRiscV(read);
  if (demo === 'riscv') return createRiscv(read, inspect, preset);
  const game = demo === 'gameboy';
  const plans = demo === 'pipeline' ? ['forwarding', 'hazard'] : [demo];
  const [module, models, metadata] = await Promise.all([
    read('assets/pkg/' + (game ? 'gameboy_verilator' : 'ir_interpreter') + '.wasm')
      .then(wasm => WebAssembly.compile(wasm as Uint8Array<ArrayBuffer>)),
    Promise.all(plans.map(name => read('widgets/models/' + name + '.rhdp'))),
    game ? read('widgets/models/gameboy.json') : undefined
  ]);
  const factories = models.map(plan => {
    const json = metadata ? new TextDecoder().decode(metadata) : describeLocalPlan(plan);
    if (metadata) validatePlan(plan, JSON.parse(json).rhdl_model);
    return () => new WasmIrSimulator(new WebAssembly.Instance(module, createWasmImportObject()),
      json, game ? 'verilator' : 'interpreter', 14, plan);
  });
  if (isComponent(demo)) return createComponent(demo, factories);
  const sim = factories[0]();
  const close = () => sim.destroy();
  try {
    if (game && preset === 'palette') return { ...await palette(sim, new TextDecoder().decode(metadata), read), close };
    if (demo === 'cpu' && preset === 'wrap') return { ...wrap(sim), close };
    if (demo === 'cpu' && preset === 'checksum') return { ...checksum8(sim), close };
    const machine = game ? await createGameBoy(sim, new TextDecoder().decode(metadata), read, inspect, preset) : demo === 'cpu' ? createCpu(sim, inspect) : chip(sim, demo);
    return { ...machine, close };
  } catch (error) {
    close();
    throw error;
  }
}
