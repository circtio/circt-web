import type { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import type { Machine } from '../../machine';
import type { Command, Sample } from '../../protocol';
import { cpuPins } from '../../cpu/pins';
import config from './config';
import image from './image.json';

export function create(sim: WasmIrSimulator): Omit<Machine, 'close'> {
  const defaults = Object.fromEntries(config.inputs.map(input => [input.name, input.value]));
  const inputs = { ...defaults };
  const trace: Sample[] = [];

  function record() {
    const [ram13, ram14, ram15] = sim.runner_read_memory(13, 3);
    const display = sim.runner_read_memory(0x800 + inputs.column, 1)[0];
    const pins = { ...cpuPins(sim), ...inputs, ram13, ram14, ram15, display };
    trace.push({ ticks: trace.length, pins });
  }

  function load() {
    // Clear previous code, scratch and screen contents together. Mirror the
    // Ruby loader's 16-bit address mask when the image crosses $FFFF.
    const memory = new Uint8Array(0x10000);
    const entry = inputs.program ? 0 : inputs.entry;
    if (inputs.program) {
      memory.set(image.display);
      memory[4] = inputs.column;
      memory[7] = inputs.glyph;
    } else {
      image.bytes.forEach((byte, offset) => { memory[(entry + offset) & 0xffff] = byte; });
      memory[entry + 1] = inputs.immediate;
      memory[(entry + 2) & 0xffff] = (image.bytes[2] & 0xf0) | inputs.destination;
    }
    if (!sim.runner_load_memory(memory, 0) || !sim.runner_set_reset_vector(entry)) {
      throw new Error('Unable to load CPU8 memory');
    }
    sim.reset();
    trace.length = 0;
    record();
  }

  function seek(target: number) {
    if (target < trace.length - 1) load();
    while (trace.length - 1 < Math.min(target, config.limit) && !sim.peek('halted')) {
      if (sim.runner_run_cycles(1)?.cycles_run !== 1) throw new Error('CPU8 clock stalled');
      record();
    }
  }

  function current(): Sample {
    const sample = trace[trace.length - 1];
    const glyph = sample.pins.display ? String.fromCharCode(sample.pins.display) : 'empty';
    const text = inputs.program ? 'Row 0, column ' + inputs.column + ' · ' + glyph : undefined;
    return { ...sample, text, trace: trace.slice() };
  }

  function apply(command: Command): Sample {
    if (command.type === 'reset') {
      Object.assign(inputs, defaults);
      load();
    } else if (command.type === 'step') {
      seek(trace.length);
    } else if (command.type === 'control' && Number.isInteger(command.value)) {
      const { name, value } = command;
      const field = config.inputs.find(input => input.name === name);
      if (name === 'seek') seek(value);
      else if (field && (field.choices ? field.choices.some(([id]) => id === value)
        : value >= field.min && value <= field.max)) {
        const tick = trace.length - 1;
        inputs[name] = value;
        load();
        seek(tick);
      }
    }
    return current();
  }

  load();
  return { current, apply };
}
