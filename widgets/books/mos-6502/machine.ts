import type { Machine, ReadAsset } from '../../machine';
import type { Command, Sample } from '../../protocol';
import { createBoard } from '../../mos6502/board';
import { accepts } from '../catalog';
import config from './config';
import image from './image.json';

const defaults = Object.fromEntries(config.inputs.map(({ name, value }) => [name, value]));

export async function create(read: ReadAsset): Promise<Machine> {
  const board = await createBoard(read);
  let inputs = { ...defaults };
  let ticks = 0;
  let trace: Sample[] = [];

  function record(pins: Sample['pins']) {
    // Stop the checksum at the boundary immediately before the target fetch.
    // Only the sort reaches the core's own BRK halt state.
    const memory = {
      m10: board.read(0x10), m11: board.read(0x11), m12: board.read(0x12),
      m13: board.read(0x13), m14: board.read(0x14)
    };
    trace.push({ ticks, pins: { ...inputs, ...pins, ...memory, result: board.read(0x20), halted: pins.cpuHalted } });
    if (trace.length > 64) trace.shift();
  }

  function boot() {
    // The bridge keeps RAM across reset. Restore all writable locations and
    // the longer ROM tail so replay cannot inherit a prior sort or call.
    board.load(0x10, new Uint8Array(5));
    board.load(0x20, [0, 0]);
    board.load(0x01fb, [0, 0, 0]);
    board.load(image.entry, new Uint8Array(image.sort.length));
    board.load(0xfffc, [image.entry & 0xff, image.entry >> 8]);
    if (inputs.program) {
      board.load(image.entry, image.sort);
      board.load(0x10, [inputs.first, ...image.items.slice(1)]);
    } else {
      const code = image.checksum.slice();
      const bytes = image.buffer.slice();
      code[6] = inputs.pointer;
      code[12] = inputs.carry;
      bytes[2] = inputs.byte2;
      board.load(image.entry, code);
      board.load(0x0300, bytes);
      for (const [address, byte] of Object.entries(image.pointers)) board.load(Number(address), [byte]);
      board.load(0x1200, [inputs.high]);
    }
    board.reset(image.entry);
    ticks = 0;
    trace = [];
    record(board.registers());
  }

  function current(): Sample {
    return { ...trace[trace.length - 1], ended: ticks >= (inputs.program ? config.limit : image.clocks), trace: trace.slice() };
  }

  function seek(target: number) {
    if (target < ticks) boot();
    const limit = inputs.program ? config.limit : image.clocks;
    while (ticks < Math.min(target, limit) && !trace[trace.length - 1].pins.halted) {
      const pins = board.step();
      ticks++;
      record(pins);
    }
  }

  function apply(command: Command): Sample {
    if (command.type === 'step') seek(ticks + 1);
    if (command.type === 'reset') {
      inputs = { ...defaults };
      boot();
    }
    if (command.type === 'control' && Number.isFinite(command.value)) {
      const { name, value } = command;
      if (name === 'seek') {
        seek(Math.max(0, Math.min(config.limit, Math.trunc(value))));
      } else {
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

  try {
    boot();
    return { current, apply, close: board.close };
  } catch (error) {
    board.close();
    throw error;
  }
}
