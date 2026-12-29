import { describeLocalPlan, validatePlan } from '../app/components/sim/runtime/execution_plan';
import { WasmIrSimulator } from '../app/components/sim/runtime/wasm_ir_simulator';
import { createWasmImportObject } from '../app/components/sim/controllers/runtime_controller';
import {
  readGameBoyFrame, restoreGameBoyCheckpoint, setGameBoyButtons, type GameBoyCheckpoint
} from '../app/components/gameboy/lib/board';
import { GameBoyPad } from '../app/components/gameboy/lib/controls';
import { createApple2 } from './apple2/machine';
import { createMos6502 } from './mos6502/machine';
import { createRiscv } from './riscv/machine';
import type { Command, Demo, Sample } from './protocol';

export type { Demo } from './protocol';
export type ReadAsset = (path: string) => Promise<Uint8Array>;

export interface Machine {
  current(): Sample;
  apply(command: Command): Sample;
  close(): void;
}

const firmware = 'assets/fixtures/gameboy/roms/';

async function handheld(sim: WasmIrSimulator, json: string, read: ReadAsset) {
  const [boot, cartridge, states] = await Promise.all(
    ['dmg_boot.bin', 'pop.gb', 'pop.verilator.checkpoints'].map(name => read(firmware + name))
  );
  let scene: GameBoyCheckpoint = 'level1';
  let ticks = 0;
  const pad = new GameBoyPad(mask => setGameBoyButtons(sim, mask));
  function restore() {
    pad.clear();
    ticks = restoreGameBoyCheckpoint(sim, boot, cartridge, json, states, scene);
    if (!sim.runner_set_gameboy_schedule(true)) throw new Error('Frame scheduling unavailable');
  }
  restore();
  function current(): Sample {
    return { ticks, pixels: readGameBoyFrame(sim), pins: {
      pc: sim.peek('debug_pc'), frame: sim.runner_frame_count(), buttons: sim.peek('joystick') ^ 255
    } };
  }
  return {
    current,
    apply(command: Command) {
      switch (command.type) {
        case 'reset':
          scene = command.scene ?? scene;
          restore();
          break;
        case 'key':
          if (command.down) pad.down(command.source, command.bit);
          else pad.up(command.source, true);
          break;
        case 'release':
          pad.clear();
          break;
        case 'step': {
          const result = sim.runner_run_cycles(456 * 154, 0, false, true);
          if (!result || !result.cycles_run || result.frames_completed !== 1) {
            throw new Error('LCD did not reach the next vertical blank');
          }
          ticks += result.cycles_run;
          pad.advance(result.cycles_run);
          break;
        }
      }
      return current();
    }
  };
}

function processor(sim: WasmIrSimulator) {
  let lhs = 5, rhs = 3, ticks = 0;
  function load() {
    // CPU8 instructions at $20. Immediate operands occupy an extra byte.
    // Direct memory addresses are the low nibble of STA and ADD.
    const program = Uint8Array.of(0xa0, lhs, 0x2e, 0xa0, rhs, 0x3e, 0x2f, 0xf0);
    if (!sim.runner_load_memory(program, 0x20) || !sim.runner_load_memory(Uint8Array.of(0, 0), 0x0e)
        || !sim.runner_set_reset_vector(0x20)) throw new Error('Unable to load the CPU8 program');
    sim.reset();
    ticks = 0;
  }
  function current(): Sample {
    const [temp, result] = sim.runner_read_memory(0x0e, 2);
    return { ticks, pins: {
      lhs, rhs, temp, result, pc_out: sim.peek('pc_out'), acc_out: sim.peek('acc_out'),
      zero: sim.peek('zero_flag_out'), halted: sim.peek('halted')
    } };
  }
  load();
  return {
    current,
    apply(command: Command) {
      if (command.type === 'reset') {
        lhs = (command.lhs ?? lhs) & 255;
        rhs = (command.rhs ?? rhs) & 255;
        load();
      }
      if (command.type === 'step' && !sim.peek('halted')) {
        // One user-visible step ends at S_FETCH or S_HALT. The initial
        // transition from S_RESET to S_FETCH hasn't retired an instruction.
        for (let cycles = 0; cycles < 16; cycles++) {
          if (sim.runner_run_cycles(1)?.cycles_run !== 1) throw new Error('CPU clock stalled');
          ticks++;
          if (sim.peek('halted') || (ticks > 1 && sim.peek('state_out') === 1)) return current();
        }
        throw new Error('CPU did not reach an instruction boundary');
      }
      return current();
    }
  };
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
export async function createMachine(demo: Demo, read: ReadAsset): Promise<Machine> {
  if (demo === 'mos6502') return createMos6502(read);
  if (demo === 'apple2') return createApple2(read);
  if (demo === 'riscv') return createRiscv(read);
  const game = demo === 'gameboy';
  const [wasm, plan, metadata] = await Promise.all([
    read('assets/pkg/' + (game ? 'gameboy_verilator' : 'ir_interpreter') + '.wasm'),
    read('widgets/models/' + demo + '.rhdp'),
    game ? read('widgets/models/gameboy.json') : undefined
  ]);
  const json = metadata ? new TextDecoder().decode(metadata) : describeLocalPlan(plan);
  if (metadata) validatePlan(plan, JSON.parse(json).rhdl_model);
  const module = await WebAssembly.compile(wasm as Uint8Array<ArrayBuffer>);
  const instance = new WebAssembly.Instance(module, createWasmImportObject());
  const sim = new WasmIrSimulator(instance, json, game ? 'verilator' : 'interpreter', 14, plan);
  const close = () => sim.destroy();
  try {
    const machine = game ? await handheld(sim, json, read) : demo === 'cpu' ? processor(sim) : chip(sim, demo);
    return { ...machine, close };
  } catch (error) {
    close();
    throw error;
  }
}
