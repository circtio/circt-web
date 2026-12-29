import type { Book } from '../types';

const echo = { program: 0 };
const diagnostic = { program: 1 };
const terminal = { program: 2 };

const config: Book = {
  id: 'apple-ii', demo: 'apple2', preset: 'echo', title: 'Apple II keyboard and text RAM', unit: 'tick',
  limit: 2809, limits: [{ when: echo, max: 1924 }, { when: diagnostic, max: 2200 }],
  inputs: [
    { name: 'program', label: 'Program', value: 0, choices: [[0, 'Echo'], [1, 'I/O diagnostic'], [2, 'Two-line terminal']] },
    { name: 'first', label: 'First key', value: 0x1c, choices: [[0x1c, 'A'], [0x32, 'B'], [0x1e, '2']] },
    { name: 'ack', label: 'Acknowledge', value: 0x10, choices: [[0x10, 'Read $C010'], [0, 'Read $C000']], visibleWhen: echo },
    { name: 'columns', label: 'Wrap at', value: 40, choices: [[40, '40 columns'], [41, '41 columns']], visibleWhen: echo },
    { name: 'port', label: 'Game input 0', value: 1, choices: [[1, 'High'], [0, 'Low']], visibleWhen: diagnostic },
    { name: 'stride', label: 'Row mask', value: 128, choices: [[128, '$80'], [40, '$28']], visibleWhen: terminal }
  ],
  readings: [
    { pin: 'pc', label: 'PC', hex: 4 }, { pin: 'a', label: 'A', hex: 2 },
    { pin: 'x', label: 'X', hex: 2, visibleWhen: echo },
    { pin: 'left', label: '$0400', hex: 2, visibleWhen: echo },
    { pin: 'last', label: '$0427', hex: 2, visibleWhen: echo },
    { pin: 'ninth', label: '$0428', hex: 2, visibleWhen: echo },
    { pin: 'speaker', label: 'Speaker', visibleWhen: diagnostic },
    { pin: 'game', label: '$0300', hex: 2, visibleWhen: diagnostic },
    { pin: 'slot', label: '$0301', hex: 2, visibleWhen: diagnostic },
    { pin: 'disk', label: '$0302', hex: 2, visibleWhen: diagnostic },
    { pin: 'y', label: 'Y', hex: 2, visibleWhen: terminal },
    { pin: 'base', label: '$01:$00', hex: 4, visibleWhen: terminal },
    { pin: 'second', label: '$0480', hex: 2, visibleWhen: terminal },
    { pin: 'ninth', label: '$0428', hex: 2, visibleWhen: terminal }
  ],
  checkpoints: [
    { id: 'reset', label: 'Last reset tick', tick: 14,
      probes: ['reset', 'addr', 'pc', 'we'], expect: { reset: 1, pc: 0, we: 0 } },
    { id: 'vector', label: 'First program byte', tick: 46,
      probes: ['addr', 'ram_do', 'pc', 'reset'], expect: { addr: 0x0200, ram_do: 0x2c, reset: 0 } },
    { id: 'switch', label: 'Text mode access', tick: 87,
      probes: ['addr', 'pc', 'opcode', 'we'], expect: { addr: 0xc051, pc: 0x0203, opcode: 0x2c, we: 0 } },
    { id: 'scan', label: 'PS/2 stop bit', tick: 370,
      probes: ['ps2_clk', 'ps2_data', 'addr', 'a'], expect: { ps2_clk: 0, ps2_data: 1, addr: 0xc000, a: 0 } },
    { id: 'key', label: 'Keyboard load', tick: 479,
      probes: ['a', 'p', 'addr', 'opcode', 'pc'], expect: { a: 0xc1, p: 0xa4, pc: 0x0208 } },
    { id: 'write', label: 'Indexed store', tick: 564,
      probes: ['we', 'addr', 'byte', 'x', 'a', 'opcode'], expect: { we: 1, addr: 0x0427, byte: 0xc1, x: 39 } },
    { id: 'screen', label: 'Text RAM readback', tick: 569,
      probes: ['ram_do', 'addr', 'we', 'byte'], expect: { we: 0, ram_do: 0xc1, last: 0xc1 } },
    { id: 'wrap', label: 'Wrapped store', tick: 1419,
      probes: ['x', 'addr', 'byte', 'we', 'a'], expect: { x: 0, addr: 0x0400, byte: 0xc2, we: 1 } },
    { id: 'slot', label: 'Disk II data access', tick: 1966, inputs: diagnostic,
      probes: ['addr', 'opcode', 'a', 'speaker', 'we'], expect: { addr: 0xc0ec, game: 0x80, speaker: 1 } },
    { id: 'terminal', label: 'First cell of row two', tick: 2275, inputs: terminal,
      probes: ['addr', 'we', 'byte', 'y', 'opcode', 'speaker'],
      expect: { addr: 0x0480, we: 1, byte: 0xb2, y: 0, base: 0x0480, speaker: 1 } }
  ],
  tests: [
    { name: 'Echo A and wrap B', tick: 1424, expect: { last: 0xc1, left: 0xc2, ninth: 0 } },
    { name: 'Encode the digit 2', tick: 569, inputs: { first: 0x1e }, expect: { a: 0xb2, last: 0xb2 } },
    { name: 'Repeat an unacknowledged key', tick: 934, inputs: { ack: 0 }, expect: { left: 0xc1, last: 0xc1 } },
    { name: 'Reach row nine at column 40', tick: 1424, inputs: { columns: 41 }, expect: { left: 0, ninth: 0xc2 } },
    { name: 'Read a low game input', tick: 2141, inputs: { ...diagnostic, port: 0 }, expect: { game: 0, speaker: 0 } },
    { name: 'Store the third key on row two', tick: 2280, inputs: terminal, expect: { last: 0xc2, second: 0xb2, ninth: 0 } }
  ]
};

export default config;
