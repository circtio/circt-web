import { createBoard } from './board';
import type { Machine, ReadAsset } from '../machine';
import type { Command, Sample } from '../protocol';

const start = 0x8000;
const defaults = { program: 0, pointer: 0xff, m1200: 0x78, m12fe: 0x34, m12ff: 0x56, m1300: 0x9a };
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, Math.trunc(value)));

/** One absolute or indirect jump on the standalone handwritten core.
 * The board supplies RAM. All bus addresses come from the CPU itself. */
export async function createMos6502(read: ReadAsset, inspect = false): Promise<Machine> {
  const board = await createBoard(read);
  let settings = { ...defaults };
  let bus: Sample['pins'] = {};
  let trace: Sample[] = [];
  let ticks = 0;
  const lastRead = () => settings.program ? 5 : 7;

  // SYNC marks the next opcode fetch. Stop the experiment before that fetch
  // so an arbitrary user-selected destination is never executed.
  function finished() {
    return ticks > 0 && bus.nextSync === 1;
  }

  function sample(): Sample {
    return { ticks, pins: { ...settings, ...bus, halted: Number(finished()) } };
  }

  function current(): Sample {
    return inspect ? { ...sample(), trace: trace.slice() } : sample();
  }

  function step() {
    if (finished()) return;
    const row = board.step();
    if (row.rw !== 1) throw new Error('Unexpected write during MOS 6502 JMP');
    ticks++;
    Object.assign(bus, row, { ['addr' + ticks]: row.addr, ['data' + ticks]: row.data });
    if (finished() !== (ticks === lastRead())) throw new Error('Unexpected MOS 6502 JMP instruction length');
    if (inspect) trace.push(sample());
  }

  function replay(reads: number) {
    const { pointer, m1200, m12fe, m12ff, m1300 } = settings;
    board.load(start, [settings.program ? 0x4c : 0x6c, pointer, 0x12, 0x00]);
    board.load(0x1200, [m1200]);
    board.load(0x12fe, [m12fe, m12ff, m1300]);
    board.reset(start);
    bus = board.initial();
    trace = [];
    ticks = 0;
    while (ticks < Math.min(reads, lastRead())) step();
  }

  function apply(command: Command): Sample {
    if (command.type === 'step') step();
    if (command.type === 'reset') replay(0);
    if (command.type === 'control' && Number.isFinite(command.value)) {
      const { name, value } = command;
      let reads = ticks;
      switch (name) {
        case 'program':
          if (value !== 0 && value !== 1) return current();
          settings.program = value;
          break;
        case 'pointer': settings.pointer = clamp(value, 0xfe, 0xff); break;
        case 'm1200': case 'm12fe': case 'm12ff': case 'm1300':
          settings[name] = clamp(value, 0, 0xff);
          break;
        case 'seek': reads = clamp(value, 0, lastRead()); break;
        case 'example':
          settings = { ...defaults, pointer: clamp(value, 0xfe, 0xff) };
          reads = lastRead();
          break;
        default: return current();
      }
      replay(reads);
    }
    return current();
  }

  try {
    replay(4); // Both operands have arrived. The next step reads the pointer.
    return { current, apply, close: board.close };
  } catch (error) {
    board.close();
    throw error;
  }
}
