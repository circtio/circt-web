import type { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import type { Machine } from '../../machine';
import type { Command, Sample } from '../../protocol';
import { cpuPins } from '../../cpu/pins';
import config from './config';
import image from './image.json';

const blank = new Uint8Array(0x10000);
const defaults: Record<string, number> = Object.fromEntries(config.inputs.map(input => [input.name, input.value]));

export function create(sim: WasmIrSimulator): Omit<Machine, 'close'> {
  const inputs = { ...defaults };
  let ticks = 0;
  let target = 0;
  let trace: Sample[] = [];

  function record() {
    const pins = cpuPins(sim);
    const sample = { ticks, ended: ticks >= config.limit, pins: {
      ...inputs, ...pins, target, display: sim.runner_read_memory(target, 1)[0],
      sum: sim.runner_read_memory(0x0d, 1)[0]
    } };
    trace.push(sample);
    if (trace.length > 64) trace.shift();
  }

  function current(): Sample {
    const sample = trace[trace.length - 1];
    const offset = target - image.base;
    const glyph = sample.pins.display ? String.fromCharCode(sample.pins.display) : 'empty';
    const text = 'Row ' + Math.floor(offset / 80) + ', column ' + (offset % 80) + ' · ' + glyph;
    return { ...sample, text, trace: trace.slice() };
  }

  function load() {
    const entry = inputs.program ? 0 : image.entry;
    const code = Uint8Array.from(inputs.program ? image.mandelbrot : image.code);
    target = image.base + (inputs.program ? 0 : inputs.cell);
    if (!inputs.program) {
      code[image.offsets.high] = target >> 8;
      code[image.offsets.low] = target & 255;
      code[image.offsets.data] = inputs.data;
      code[image.offsets.check_byte] = inputs.check_byte;
    }
    // Both programs use low memory for scratch and can overwrite loaded bytes.
    if (!sim.runner_load_memory(blank, 0) || !sim.runner_load_memory(code, entry)
        || !sim.runner_set_reset_vector(entry)) throw new Error('Unable to load CPU8 memory');
    sim.reset();
    ticks = 0;
    trace = [];
    record();
  }

  function advance(count: number) {
    if (sim.runner_run_cycles(count)?.cycles_run !== count) throw new Error('CPU8 clock stalled');
    ticks += count;
    record();
  }

  function seek(clock: number) {
    const to = Math.max(0, Math.min(clock, config.limit));
    if (to < ticks) load();
    // This fixed program does not halt within the preview. Run older edges in
    // one batch, preserving one real snapshot for each of the last 64 clocks.
    if (inputs.program && to - ticks >= 64) advance(to - ticks - 63);
    while (ticks < to && !sim.peek('halted')) advance(1);
  }

  function apply(command: Command): Sample {
    if (command.type === 'reset') {
      Object.assign(inputs, defaults);
      load();
    } else if (command.type === 'step') {
      seek(ticks + 1);
    } else if (command.type === 'control' && Number.isInteger(command.value)) {
      const { name, value } = command;
      const input = config.inputs.find(control => control.name === name);
      if (name === 'seek') seek(value);
      else if (input && inputs[name] !== value && (input.choices
        ? input.choices.some(([choice]) => choice === value)
        : value >= input.min && value <= input.max)) {
        const to = ticks;
        inputs[name] = value;
        load();
        seek(to);
      }
    }
    return current();
  }

  load();
  return { current, apply };
}
