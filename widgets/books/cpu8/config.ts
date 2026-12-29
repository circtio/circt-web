import type { Book } from '../types';

const config: Book = {
  id: 'cpu8', demo: 'cpu', preset: 'checksum', title: 'CPU8 checksum and text output', unit: 'clock',
  limit: 1054, limits: [{ when: { program: 0 }, max: 56 }],
  inputs: [
    { name: 'program', label: 'Program', value: 0, choices: [[0, 'Checksum'], [1, 'Mandelbrot']] },
    { name: 'data', label: 'Data byte', value: 253, min: 0, max: 255, hex: 2, visibleWhen: { program: 0 } },
    { name: 'check_byte', label: 'Check byte', value: 3, min: 0, max: 255, hex: 2, visibleWhen: { program: 0 } },
    { name: 'cell', label: 'Cell offset', value: 810, min: 0, max: 1919, visibleWhen: { program: 0 } }
  ],
  readings: [
    { pin: 'pc_out', label: 'PC', hex: 4 },
    { pin: 'acc_out', label: 'ACC', hex: 2 },
    { pin: 'zero', label: 'Z' },
    { pin: 'sum', label: 'RAM $0D', hex: 2, visibleWhen: { program: 0 } },
    { pin: 'target', label: 'Cell address', hex: 4 },
    { pin: 'display', label: 'Cell byte', hex: 2 }
  ],
  checkpoints: [
    { id: 'bus', label: 'First memory request', tick: 1,
      probes: ['mem_addr', 'mem_read_en', 'mem_write_en', 'pc_out', 'state_out'],
      expect: { state_out: 1, mem_addr: 0x20, mem_read_en: 1, mem_write_en: 0 } },
    { id: 'opcode', label: 'Decode LDI', tick: 2,
      probes: ['decoder__instruction', 'dec_instr_length', 'pc_out', 'mem_read_en', 'operand_lo'],
      expect: { pc_out: 0x20, decoder__instruction: 0xa0, dec_instr_length: 2, mem_read_en: 0 } },
    { id: 'pointer', label: 'Store the high byte', tick: 7,
      probes: ['state_out', 'pc_out', 'mem_addr', 'mem_write_en', 'mem_data_out', 'acc_out'],
      expect: { state_out: 7, pc_out: 0x23, mem_addr: 0x0e, mem_write_en: 1, mem_data_out: 0x0b } },
    { id: 'add', label: 'Execute ADD', tick: 29,
      probes: ['alu__result', 'alu__a', 'alu__b', 'alu__cout', 'alu__overflow', 'acc__en'],
      expect: { alu__a: 3, alu__b: 253, alu__result: 0, alu__cout: 1, alu__overflow: 0, acc__en: 1 } },
    { id: 'store', label: 'Write the checksum', tick: 32,
      probes: ['mem_write_en', 'mem_addr', 'mem_data_out', 'acc_out', 'zero', 'mem_read_en'],
      expect: { mem_write_en: 1, mem_addr: 13, mem_data_out: 0, zero: 1 } },
    { id: 'branch', label: 'Select the branch target', tick: 37,
      probes: ['pc_next', 'pc_out', 'decoder__pc_src', 'zero', 'pc_update_en', 'decoder__instruction'],
      expect: { pc_out: 0x2d, pc_next: 0x35, decoder__pc_src: 2, pc_update_en: 1 } },
    { id: 'display', label: 'Write the verdict', tick: 48,
      probes: ['indirect_addr', 'mem_addr', 'mem_read_en', 'mem_write_en', 'mem_data_out', 'state_out'],
      expect: { state_out: 12, indirect_addr: 0xb2a, mem_write_en: 1, mem_data_out: 89, display: 0 } },
    { id: 'pixel', label: 'Write the first pixel', tick: 1053, inputs: { program: 1 },
      probes: ['mem_data_out', 'mem_write_en', 'mem_addr', 'indirect_addr', 'pc_out', 'decoder__sta_indirect'],
      expect: { pc_out: 0x56b, mem_addr: 0x800, mem_data_out: 35, mem_write_en: 1, display: 0 } }
  ],
  tests: [
    { name: 'Signed overflow at $7F + $01', inputs: { data: 127, check_byte: 1 }, tick: 29,
      expect: { alu__result: 128, alu__cout: 0, alu__overflow: 1 } },
    { name: 'Zero without carry', inputs: { data: 0, check_byte: 0 }, tick: 29,
      expect: { alu__result: 0, alu__cout: 0, alu__overflow: 0 } },
    { name: 'Write zero to $0D', tick: 32, expect: { mem_write_en: 1, mem_addr: 13, mem_data_out: 0 } },
    { name: 'Reject $05 + $03', inputs: { data: 5 }, tick: 56,
      expect: { sum: 8, display: 78, pc_out: 0x3a, halted: 1 } },
    { name: 'Accept at the last cell', inputs: { cell: 1919 }, tick: 51,
      expect: { sum: 0, target: 0xf7f, display: 89, halted: 1 } },
    { name: 'Mandelbrot writes # at $0800', inputs: { program: 1 }, tick: 1054,
      expect: { display: 35, target: 0x800, mem_write_en: 0 } }
  ]
};

export default config;
