import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import type { Machine, ReadAsset } from '../../machine';
import type { Command, Sample } from '../../protocol';
import { accepts } from '../catalog';
import config from './config';
import image from './image.json';

const defaults = Object.fromEntries(config.inputs.map(({ name, value }) => [name, value]));
const signals = {
  addr: 'ram_addr', we: 'ram_we', byte: 'd', ram_do: 'ram_do',
  pc: 'pc_debug', opcode: 'opcode_debug', a: 'a_debug', x: 'x_debug', y: 'y_debug', p: 'p_debug',
  reset: 'reset', speaker: 'speaker', ps2_clk: 'ps2_clk', ps2_data: 'ps2_data'
};
const aliases = Object.keys(signals);
const names = Object.values(signals);
const frames: Record<number, number[]> = image.frames;

// A text-page memory inspector. The board's serial video pin is a separate path.
function display(page: Uint8Array) {
  const decode = (start: number, size: number) => Array.from(page.subarray(start, start + size),
    byte => byte ? String.fromCharCode(byte & 0x7f) : '·').join('');
  return [
    'RAM   01–04   38–40',
    'Row 1  ' + decode(0, 4) + '     ' + decode(37, 3),
    'Row 2  ' + decode(128, 4) + '     ' + decode(165, 3),
    'Row 9  ' + decode(40, 4) + '     ' + decode(77, 3)
  ].join('\n');
}

export async function create(read: ReadAsset): Promise<Machine> {
  const module = await WebAssembly.compile(await read('assets/pkg/apple2_verilator.wasm') as Uint8Array<ArrayBuffer>);
  let sim: WasmIrSimulator;
  let indices: number[];
  let scans: number[];
  let inputs = { ...defaults };
  let limit = config.limit;
  let ticks = 0;
  let trace: Sample[] = [];
  let text = '';

  function drive(pin: string, value: number) {
    if (!sim.poke(pin, value)) throw new Error('Missing Apple II input ' + pin);
  }

  function record() {
    const bus = sim.peekSignals(names, indices);
    const pins: Sample['pins'] = { ...inputs };
    aliases.forEach((alias, i) => { pins[alias] = bus[i]; });
    const page = sim.runner_read_memory(0x400, 168);
    pins.left = page[0];
    pins.last = page[39];
    pins.ninth = page[40];
    pins.second = page[128];
    if (inputs.program === 1) {
      [pins.game, pins.slot, pins.disk] = sim.runner_read_memory(0x300, 3);
    }
    if (inputs.program === 2) {
      const [lo, hi] = sim.runner_read_memory(0, 2);
      pins.base = (hi << 8) | lo;
    }
    text = display(page);
    trace.push({ ticks, pins });
    if (trace.length > 64) trace.shift();
  }

  function boot() {
    // Reinstantiate to clear RAM, keyboard state and the clock dividers. The
    // bridge's reset() would consume clock periods outside the trace.
    sim?.destroy();
    sim = new WasmIrSimulator(new WebAssembly.Instance(module, createWasmImportObject()), '{}', 'verilator');
    indices = names.map(name => sim.get_signal_idx(name));
    const program = Uint8Array.from([image.echo, image.diagnostic, image.terminal][inputs.program]);
    if (inputs.program === 0) {
      program[14] = inputs.ack; // BIT $C0xx
      program[18] = inputs.columns; // CPX #columns
    } else if (inputs.program === 2) program[38] = inputs.stride; // EOR #mask
    if (!sim.runner_load_memory(program, image.entry) || !sim.runner_set_reset_vector(image.entry)) {
      throw new Error('Unable to load the Apple II program');
    }
    scans = [inputs.first, 0x32];
    if (inputs.program === 2) scans.push(0x1e);
    limit = config.limits?.find(rule => rule.when.program === inputs.program)?.max ?? config.limit;
    drive('gameport', inputs.program === 1 ? inputs.port : 0);
    drive('reset', 1);
    drive('ps2_clk', 1);
    drive('ps2_data', 1);
    sim.evaluate();
    ticks = 0;
    trace = [];
    record();
  }

  function seek(value: number) {
    const target = Math.max(0, Math.min(limit, Math.trunc(value)));
    if (target < ticks) boot();
    while (ticks < target) {
      ticks++;
      if (ticks === image.reset + 1) drive('reset', 0);
      const time = ticks - image.first_tick;
      if (time >= 0 && time % image.spacing % image.dwell === 0) {
        const frame = frames[scans[Math.floor(time / image.spacing)]];
        const phase = (time % image.spacing) / image.dwell;
        if (frame && phase < frame.length * 3) {
          drive('ps2_data', frame[Math.floor(phase / 3)]);
          drive('ps2_clk', Number(phase % 3 !== 1));
        }
      }
      sim.tick();
      if (ticks > target - 64) record();
    }
  }

  function current(): Sample {
    return { ...trace[trace.length - 1], ended: ticks >= limit, text, trace: trace.slice() };
  }

  function apply(command: Command) {
    if (command.type === 'reset') {
      inputs = { ...defaults };
      boot();
    }
    if (command.type === 'step') seek(ticks + 1);
    if (command.type === 'control' && Number.isFinite(command.value)) {
      const { name, value } = command;
      if (name === 'seek') seek(value);
      else {
        const input = config.inputs.find(item => item.name === name);
        if (input && accepts(input, value) && inputs[name] !== value) {
          const target = ticks;
          inputs[name] = value;
          boot();
          seek(target);
        }
      }
    }
    return current();
  }

  const close = () => sim?.destroy();
  try {
    boot();
    return { current, apply, close };
  } catch (error) {
    close();
    throw error;
  }
}
