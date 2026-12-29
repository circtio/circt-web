import type { Book } from '../types';
import image from './image.json';

const config: Book = {
  id: 'foundations', demo: 'cpu', preset: 'wrap', title: 'CPU8 program counter', unit: 'clock',
  limit: 28, limits: [{ when: { program: 0 }, max: 10 }],
  inputs: [
    { name: 'program', label: 'Program', value: 0, choices: [[0, 'PC wrap'], [1, 'Display']] },
    { name: 'immediate', label: 'Immediate', value: image.bytes[1], min: 0, max: 255, hex: 2, visibleWhen: { program: 0 } },
    { name: 'entry', label: 'Entry', value: image.entry, choices: [[0xfffe, '$FFFE'], [0xfffd, '$FFFD']], visibleWhen: { program: 0 } },
    { name: 'destination', label: 'Destination', value: image.bytes[2] & 0xf, choices: [[14, '$0E'], [13, '$0D']], visibleWhen: { program: 0 } },
    { name: 'column', label: 'Column', value: image.display[4], min: 0, max: 79, visibleWhen: { program: 1 } },
    { name: 'glyph', label: 'Character', value: image.display[7], choices: [[35, '#'], [88, 'X']], visibleWhen: { program: 1 } }
  ],
  readings: [
    { pin: 'pc_out', label: 'PC', hex: 4 },
    { pin: 'acc_out', label: 'A', hex: 2 },
    { pin: 'mem_addr', label: 'Address', hex: 4 },
    { pin: 'mem_write_en', label: 'Write' },
    { pin: 'ram13', label: 'RAM[$0D]', hex: 2, visibleWhen: { program: 0 } },
    { pin: 'ram14', label: 'RAM[$0E]', hex: 2, visibleWhen: { program: 0 } },
    { pin: 'ram15', label: 'RAM[$0F]', hex: 2, visibleWhen: { program: 1 } },
    { pin: 'display', label: 'Cell byte', hex: 2, visibleWhen: { program: 1 } }
  ],
  checkpoints: [
    { id: 'entry', label: 'Entry address', tick: 0,
      probes: ['pc_out', 'state_out', 'mem_addr', 'mem_read_en', 'mem_write_en'],
      expect: { pc_out: 0xfffe, mem_addr: 0xfffe, mem_read_en: 0, mem_write_en: 0, state_out: 0 } },
    { id: 'fetch', label: 'Opcode read', tick: 1,
      probes: ['ctrl_instr_latch_en', 'mem_addr', 'mem_read_en', 'mem_data_in', 'decoder__instruction', 'operand_lo'],
      expect: { mem_addr: 0xfffe, mem_read_en: 1, mem_data_in: 0xa0, ctrl_instr_latch_en: 1, decoder__instruction: 0 } },
    { id: 'decode', label: 'Increment logic', tick: 2,
      probes: ['ctrl_pc_inc_en', 'decoder__instruction', 'dec_instr_length', 'state_out', 'ctrl_pc_load_en', 'pc_update_en'],
      expect: { decoder__instruction: 0xa0, dec_instr_length: 2, state_out: 2, ctrl_pc_inc_en: 0, pc_update_en: 0 } },
    { id: 'sum', label: 'Address sum', tick: 3,
      probes: ['pc_next', 'pc_out', 'dec_instr_length', 'mem_addr', 'ctrl_pc_inc_en', 'pc_update_en'],
      expect: { pc_next: 0, pc_out: 0xfffe, dec_instr_length: 2, mem_addr: 0xffff, pc_update_en: 1 } },
    { id: 'load', label: 'PC update', tick: 4,
      probes: ['pc_out', 'pc_next', 'pc_update_en', 'operand_lo', 'acc__en', 'acc_out'],
      expect: { pc_out: 0, pc_update_en: 0, operand_lo: 42, acc__en: 1, acc_out: 0 } },
    { id: 'write', label: 'Store request', tick: 7,
      probes: ['mem_write_en', 'mem_addr', 'mem_data_out', 'decoder__instruction', 'operand_lo', 'acc_out'],
      expect: { mem_write_en: 1, mem_addr: 14, mem_data_out: 42, pc_out: 1, ram14: 0 } },
    { id: 'halt', label: 'Final memory', tick: 10, inputs: { program: 0 },
      probes: ['halted', 'state_out', 'decoder__instruction', 'mem_addr', 'mem_write_en', 'mem_data_out'],
      expect: { halted: 1, state_out: 255, decoder__instruction: 0xf0, pc_out: 1, ram14: 42, ram13: 0 } }
  ],
  tests: [
    { name: 'Address wraps before PC loads', tick: 3, expect: { pc_out: 0xfffe, pc_next: 0, mem_addr: 0xffff } },
    { name: 'Earlier entry moves wrap to STA', tick: 6, inputs: { entry: 0xfffd },
      expect: { pc_out: 0xffff, pc_next: 0, dec_instr_length: 1 } },
    { name: 'Zero byte still drives a write', tick: 7, inputs: { immediate: 0 },
      expect: { zero: 1, mem_data_out: 0, mem_addr: 14, mem_write_en: 1 } },
    { name: 'RAM changes after the request', tick: 8, inputs: { immediate: 255 },
      expect: { mem_write_en: 0, ram14: 255, ram13: 0 } },
    { name: 'Short store selects the other byte', tick: 8, inputs: { destination: 13 },
      expect: { ram13: 42, ram14: 0 } },
    { name: 'Indirect store at column 79', tick: 25, inputs: { program: 1, column: 79, glyph: 88 },
      expect: { mem_write_en: 1, mem_addr: 0x084f, mem_data_out: 88, display: 0 } }
  ]
};

export default config;
