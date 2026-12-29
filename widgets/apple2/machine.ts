import { createWasmImportObject } from '../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';
import { apple2TextLineAddress } from '../../app/components/sim/services/machine_io';
import type { Machine, ReadAsset } from '../machine';
import type { Sample } from '../protocol';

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

export async function createApple2(read: ReadAsset): Promise<Machine> {
  // This Wasm binary contains the Verilated Apple2 design. No external
  // execution plan, firmware or game image is needed to run our program.
  const wasm = await read('assets/pkg/apple2_verilator.wasm');
  const module = await WebAssembly.compile(wasm as Uint8Array<ArrayBuffer>);
  const sim = new WasmIrSimulator(new WebAssembly.Instance(module, createWasmImportObject()), '{}', 'verilator');
  const writeEnable = sim.get_signal_idx('ram_we');
  let ticks = 0;

  function store() {
    // One write remains asserted across several 14 MHz ticks. Wait for
    // a new assertion and skip the program's own writes to $0209.
    let writing = sim.peek_by_idx(writeEnable);
    for (let i = 0; i < 1024; i++) {
      sim.tick();
      ticks++;
      const wasWriting = writing;
      writing = sim.peek_by_idx(writeEnable);
      if (writing && !wasWriting) {
        const address = sim.peek('ram_addr');
        if (address >= 0x400 && address < 0x800) return;
      }
    }
    throw new Error('The 6502 did not write to the text page');
  }

  function start(address: number, byte: number) {
    if (!sim.runner_load_memory(program(address, byte), 0x200) || !sim.runner_set_reset_vector(0x200)) {
      throw new Error('Unable to load the Apple II program');
    }
    sim.reset();
    store();
  }

  function reset() {
    if (!sim.runner_load_memory(initialPage(), 0x400)) throw new Error('Unable to load the Apple II screen');
    ticks = 0;
    start(0x427, 0xAA);
  }

  function current(): Sample {
    const addr = sim.peek('ram_addr');
    const page = sim.runner_read_memory(0x400, 1024);
    const [storeOpcode, baseLow, baseHigh] = sim.runner_read_memory(0x207, 3);
    const within = addr & 127;
    const visible = within < 120;
    return {
      ticks, text: readText(page),
      pins: {
        storeOpcode, baseLow, baseHigh,
        addr, we: sim.peek('ram_we'), byte: sim.peek('d'), ram: page[addr - 0x400],
        pc: sim.peek('pc_debug'), opcode: sim.peek('opcode_debug'),
        a: sim.peek('a_debug'), x: sim.peek('x_debug'),
        line: visible ? 1 + ((addr >> 7) & 7) + 8 * Math.floor(within / 40) : 0,
        column: visible ? 1 + (within % 40) : 0
      }
    };
  }

  try { reset(); } catch (error) { sim.destroy(); throw error; }
  return {
    current,
    apply(command) {
      if (command.type === 'step') store();
      if (command.type === 'reset') reset();
      if (command.type === 'control' && Number.isInteger(command.value)) {
        const { name, value } = command;
        if (name === 'address' && value >= 0x400 && value < 0x800) start(value, sim.peek('d'));
        if (name === 'byte' && value >= 0xA0 && value <= 0xDF) start(sim.peek('ram_addr'), value);
      }
      return current();
    },
    close() { sim.destroy(); }
  };
}
