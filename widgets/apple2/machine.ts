import { createWasmImportObject } from '../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';
import { apple2TextLineAddress } from '../../app/components/sim/services/machine_io';
import type { Machine, ReadAsset } from '../machine';
import type { Sample } from '../protocol';
import { frame, keys, keyboardProgram } from './keyboard';

// An initial RAM image in the Apple II's normal (high bit set) text alphabet.
const landscape = [
  '',
  '      .                       .',
  '                 +       .-.',
  '                        ( (',
  "                         '-'       +",
  '   +                                  .',
  '                   .',
  '         .',
  '                               .',
  '    .            /\\     +         /\\',
  '                /  \\             /  \\',
  '        /\\     / /\\ \\   /\\      / /\\ \\',
  '       /  \\   /     /\\ /  \\    /      \\',
  '  /\\  / /\\ \\ /    _/  \\   /\\  /        \\',
  ' /  \\/     /\\    /     \\_/  \\/',
  '/____\\____/___\\_/_______\\____\\__________',
  '     ----        --          ----',
  '          ---       ----           ---',
  '    ---           --     ---',
  '            ---                ----',
  '        --             ---',
  '               ---                --',
  '   --                     --'
];

function initialPage() {
  const page = new Uint8Array(1024).fill(0xA0);
  landscape.forEach((line, row) => {
    const start = apple2TextLineAddress(row) - 0x400;
    for (let i = 0; i < line.length; i++) page[start + i] = line.charCodeAt(i) | 0x80;
  });
  return page;
}

function readText(page: Uint8Array) {
  return Array.from({ length: 24 }, (_, row) => {
    const start = apple2TextLineAddress(row) - 0x400;
    return String.fromCharCode(...page.subarray(start, start + 40).map(value => value & 0x7F));
  }).join('\n');
}

// On X overflow the CPU rewrites the high byte of its own STA operand.
// A whole traversal, including the 64 invisible stores, runs in hardware.
function program(address: number, byte: number) {
  return new Uint8Array([
    0x2C, 0x51, 0xC0,    // $0200  BIT $C051     select text
    0xA2, address & 255, // $0203  LDX #low      low address byte
    0xA9, byte,          // $0205  LDA #byte
    0x9D, 0, address >> 8, // $0207  STA $xx00,X
    0xE8,                // $020A  INX
    0xD0, 0xF8,          // $020B  BNE $0205
    0xEE, 0x09, 0x02,    // $020D  INC $0209
    0xAD, 0x09, 0x02,    // $0210  LDA $0209
    0x29, 0x07,          // $0213  AND #$07
    0x09, 0x04,          // $0215  ORA #$04      keep high byte in $04–$07
    0x8D, 0x09, 0x02,    // $0217  STA $0209
    0x4C, 0x05, 0x02     // $021A  JMP $0205
  ]);
}

export async function createApple2(read: ReadAsset, inspect = false): Promise<Machine> {
  // This Wasm binary contains the Verilated Apple2 design. No external
  // execution plan, firmware or game image is needed to run our program.
  const wasm = await read('assets/pkg/apple2_verilator.wasm');
  const module = await WebAssembly.compile(wasm as Uint8Array<ArrayBuffer>);
  const instantiate = () => new WasmIrSimulator(new WebAssembly.Instance(module, createWasmImportObject()), '{}', 'verilator');
  let sim = instantiate();
  let ticks = 0, event = 0, keyboard = false, key = keys[0].scan;
  let startAddress = 0x427, startByte = 0xaa, startPage = initialPage();
  let trace: Sample[] = [];

  function sendKey() {
    // Same high / low / high timing as the board's Ruby keyboard specs.
    for (const bit of frame(key)) {
      if (!sim.poke('ps2_data', bit)) throw new Error('Missing PS/2 data input');
      for (const level of [1, 0, 1]) {
        if (!sim.poke('ps2_clk', level)) throw new Error('Missing PS/2 clock input');
        for (let i = 0; i < 5; i++) {
          sim.tick();
          ticks++;
        }
      }
    }
  }

  function store() {
    if (keyboard && event === 2) return;
    // One write remains asserted across several 14 MHz ticks. Wait for
    // a new assertion and skip the program's own writes to $0209.
    const writeEnable = sim.get_signal_idx('ram_we');
    let writing = sim.peek_by_idx(writeEnable);
    for (let i = 0; i < 1024; i++) {
      sim.tick();
      ticks++;
      const wasWriting = writing;
      writing = sim.peek_by_idx(writeEnable);
      if (writing && !wasWriting) {
        const address = sim.peek('ram_addr');
        if (address >= 0x400 && address < 0x800) {
          event++;
          if (inspect) {
            trace.push({ ticks, pins: pins() });
            if (trace.length > 64) trace.shift();
          }
          return;
        }
      }
    }
    throw new Error('The 6502 did not write to the text page');
  }

  function start(keepClock = false) {
    // The reset input does not reset the phase of the master clock. A
    // fresh instance of the compiled module makes replay tick-exact.
    if (ticks && !keepClock) {
      sim.destroy();
      sim = instantiate();
      ticks = 0;
    }
    const code = keyboard ? keyboardProgram : program(startAddress, startByte);
    if (!sim.runner_load_memory(startPage, 0x400)
        || !sim.runner_load_memory(code, 0x200) || !sim.runner_set_reset_vector(0x200)) {
      throw new Error('Unable to load the Apple II program');
    }
    trace = [];
    event = 0;
    sim.reset();
    if (keyboard) sendKey();
    store();
  }

  function reset() {
    startAddress = 0x427;
    startByte = 0xaa;
    startPage = keyboard ? new Uint8Array(1024) : initialPage();
    start();
  }

  function pins(page = sim.runner_read_memory(0x400, 1024)): Sample['pins'] {
    const addr = sim.peek('ram_addr');
    const [storeOpcode, baseLow, baseHigh] = sim.runner_read_memory(keyboard ? (event === 1 ? 0x205 : 0x20e) : 0x207, 3);
    const within = addr & 127;
    const visible = within < 120;
    return {
      storeOpcode, baseLow, baseHigh, event, program: Number(keyboard),
      key, first: page[0], second: page[1], halted: Number(keyboard && event === 2),
      addr, we: sim.peek('ram_we'), byte: sim.peek('d'), ram: page[addr - 0x400],
      pc: sim.peek('pc_debug'), opcode: sim.peek('opcode_debug'),
      a: sim.peek('a_debug'), x: sim.peek('x_debug'),
      ...(inspect ? {
        p: sim.peek('p_debug'), y: sim.peek('y_debug'), reset: sim.peek('reset'),
        speaker: sim.peek('speaker'), ps2_clk: sim.peek('ps2_clk'), ps2_data: sim.peek('ps2_data'),
        ram_do: sim.peek('ram_do')
      } : {}),
      line: visible ? 1 + ((addr >> 7) & 7) + 8 * Math.floor(within / 40) : 0,
      column: visible ? 1 + (within % 40) : 0
    };
  }

  function current(): Sample {
    const page = sim.runner_read_memory(0x400, 1024);
    const state = { ticks, pins: pins(page) };
    return { ...state, ...(keyboard ? {} : { text: readText(page) }), ...(inspect ? { trace: trace.slice() } : {}) };
  }

  try { reset(); } catch (error) { sim.destroy(); throw error; }
  return {
    current,
    apply(command) {
      if (command.type === 'step') store();
      if (command.type === 'reset') reset();
      if (command.type === 'control' && Number.isInteger(command.value)) {
        const { name, value } = command;
        if (name === 'program' && (value === 0 || value === 1)) {
          keyboard = value === 1;
          reset();
        } else if (name === 'seek') {
          const limit = Math.min(keyboard ? 2 : 1024, Math.max(1, value));
          if (limit < event) start();
          while (event < limit) store();
        } else if (keyboard) {
          if (name === 'key' && keys.some(k => k.scan === value)) {
            key = value;
            reset();
          }
        } else if ((name === 'address' && value >= 0x400 && value < 0x800)
          || (name === 'byte' && value >= 0xA0 && value <= 0xDF)) {
          startPage = sim.runner_read_memory(0x400, 1024);
          startAddress = name === 'address' ? value : sim.peek('ram_addr');
          startByte = name === 'byte' ? value : sim.peek('d');
          // The compact drawing tool counts master clocks across edits.
          // In inspection mode each edit starts a replayable trace.
          start(!inspect);
        }
      }
      return current();
    },
    close() { sim.destroy(); }
  };
}
