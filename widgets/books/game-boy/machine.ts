import { initializeGameBoy, readGameBoyFrame, setGameBoyButtons } from '../../../app/components/gameboy/lib/board';
import type { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import type { Machine, ReadAsset } from '../../machine';
import probes from '../../models/probe_names.json';
import type { Sample } from '../../protocol';
import { accepts } from '../catalog';
import type { Values } from '../types';
import config from './config';
import image from './image.json';

// The dot schedule is for this boot program with the LCD enabled at $0011.
// Fail loudly if the board's VBlank timing changes under the fixture.
const vblank = [66_107, 136_331, 206_555];
const historySize = 64;

function difference(a: Uint8Array, b: Uint8Array) {
  let count = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count++;
  return count;
}

export async function create(
  sim: WasmIrSimulator, _metadata: string, _read: ReadAsset
): Promise<Omit<Machine, 'close'>> {
  const defaults = Object.fromEntries(config.inputs.map(input => [input.name, input.value]));
  const inputs: Values = { ...defaults };
  const trace: Sample[] = [];
  let ticks = 0;
  let frame = 0;
  let first: Uint8Array | undefined;
  let previous: Uint8Array | undefined;
  let changed = 0;
  let fromFirst = 0;
  let firstShades = 0;

  function record() {
    const pins = { ...inputs, frame, changed, from_first: fromFirst, firstShades, ly: sim.runner_get_v_cnt() } as Values;
    for (const pin of probes.gameboy) pins[pin] = sim.peek(pin);
    trace.push({ ticks, pins });
    if (trace.length > historySize) trace.shift();
  }

  function restart() {
    const boot = Uint8Array.from(image.boot);
    boot[image.tile] = inputs.tile;
    const cartridge = new Uint8Array(32_768);
    const program = image.programs[inputs.program];
    cartridge.set(program.code, image.entry);
    cartridge.set(program.handler, image.vector);
    cartridge[program.row] = inputs.row;
    cartridge[program.palette] = inputs.palette;
    if (program.route !== undefined) cartridge[program.route] = inputs.route;
    if (program.timer !== undefined) cartridge[program.timer] = inputs.timer;
    initializeGameBoy(sim, boot, cartridge);
    ticks = frame = changed = fromFirst = firstShades = 0;
    first = previous = undefined;
    trace.length = 0;
    record();
  }

  function finishFrame() {
    if (sim.runner_frame_count() !== frame + 1 || sim.peek('lcd_vsync') !== 1) {
      throw new Error('Expected Game Boy VBlank at dot ' + ticks);
    }
    const pixels = readGameBoyFrame(sim).slice();
    first ??= pixels;
    changed = previous ? difference(pixels, previous) : 0;
    fromFirst = difference(pixels, first);
    previous = pixels;
    firstShades = 0;
    for (let i = 0; i < 8; i++) firstShades = (firstShades << 2) | pixels[i];
    frame++;
    if (frame <= 2) setGameBoyButtons(sim, frame === 1 ? inputs.button : 0);
  }

  // Never skip a frame boundary or a host input edge when seeking.
  function advance(goal: number) {
    while (ticks < goal) {
      const count = Math.min(goal, vblank[frame] ?? goal) - ticks;
      if (sim.runner_run_cycles(count, 0, false, false)?.cycles_run !== count) {
        throw new Error('Incomplete Game Boy simulation at dot ' + ticks);
      }
      ticks += count;
      if (ticks === vblank[frame]) finishFrame();
    }
  }

  function seek(dot: number) {
    const goal = Math.min(config.limit, Math.max(0, dot));
    if (goal < ticks) restart();
    if (goal - ticks >= historySize) {
      trace.length = 0;
      advance(goal - historySize + 1);
      record();
    }
    while (ticks < goal) {
      advance(ticks + 1);
      record();
    }
  }

  function current(): Sample {
    return {
      ...trace[trace.length - 1], trace: trace.slice(),
      pixels: readGameBoyFrame(sim).slice(), ended: ticks >= config.limit
    };
  }

  restart();
  return {
    current,
    apply(command) {
      if (command.type === 'reset') {
        Object.assign(inputs, defaults);
        restart();
      } else if (command.type === 'step') {
        seek(ticks + 1);
      } else if (command.type === 'control') {
        const { name, value } = command;
        const input = config.inputs.find(item => item.name === name);
        if (name === 'seek' && Number.isSafeInteger(value)) seek(value);
        else if (input && accepts(input, value) && inputs[name] !== value) {
          const goal = ticks;
          inputs[name] = value;
          restart();
          seek(goal);
        }
      }
      return current();
    }
  };
}
