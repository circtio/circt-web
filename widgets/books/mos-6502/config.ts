import type { Book } from '../types';
import image from './image.json';

const checksum = { program: 0 };
const sort = { program: 1 };
const config: Book = {
  id: 'mos-6502', demo: 'mos6502', preset: 'checksum', title: 'MOS 6502 checksum and bubble sort',
  unit: 'clock', limit: image.limit, limits: [{ when: checksum, max: image.clocks }],
  inputs: [
    { name: 'program', label: 'Program', value: 0, choices: [[0, 'Checksum'], [1, 'Bubble sort']] },
    { name: 'byte2', label: 'Byte at $0302', value: image.buffer[2], min: 0, max: 255, hex: 2, visibleWhen: checksum },
    { name: 'carry', label: 'Loop opcode', value: image.checksum[12],
      choices: [[0x18, 'CLC'], [0xea, 'NOP']], visibleWhen: checksum },
    { name: 'pointer', label: 'Jump pointer', value: image.checksum[6],
      choices: [[0xff, '$12FF'], [0xfe, '$12FE']], visibleWhen: checksum },
    { name: 'high', label: 'Byte at $1200', value: image.pointers[0x1200], min: 0, max: 255, hex: 2, visibleWhen: checksum },
    { name: 'first', label: 'First item', value: image.items[0], min: 0, max: 255, visibleWhen: sort }
  ],
  readings: [
    { pin: 'pc', label: 'PC', hex: 4, visibleWhen: checksum },
    { pin: 'reg_a', label: 'A', hex: 2, visibleWhen: checksum },
    { pin: 'reg_x', label: 'X', hex: 2, visibleWhen: checksum },
    { pin: 'reg_sp', label: 'SP', hex: 2, visibleWhen: checksum },
    { pin: 'reg_p', label: 'P', hex: 2, visibleWhen: checksum },
    { pin: 'm10', label: '$10', visibleWhen: sort },
    { pin: 'm11', label: '$11', visibleWhen: sort },
    { pin: 'm12', label: '$12', visibleWhen: sort },
    { pin: 'm13', label: '$13', visibleWhen: sort },
    { pin: 'm14', label: '$14', visibleWhen: sort },
    { pin: 'result', label: 'RAM $20', hex: 2 }
  ],
  checkpoints: [
    { id: 'entry', label: 'First opcode fetch', tick: 1,
      probes: ['addr', 'rw', 'sync', 'data', 'opcode', 'pc'],
      expect: { addr: 0x8000, rw: 1, sync: 1, data: 0x20, opcode: 0x20, pc: 0x8001 } },
    { id: 'operand', label: 'Complete the call operand', tick: 4,
      probes: ['operand', 'addr', 'data', 'loadLo', 'loadHi', 'pc'],
      expect: { operand: 0x8008, addr: 0x8002, data: 0x80, loadLo: 0, loadHi: 1, pc: 0x8003 } },
    { id: 'stack', label: 'Push the low return byte', tick: 6,
      probes: ['reg_sp', 'addr', 'data_out', 'rw', 'state', 'pc'],
      expect: { reg_sp: 0xfb, addr: 0x01fc, data_out: 2, rw: 0, state: 15, pc: 0x8003 } },
    { id: 'indexed', label: 'Read across a page boundary', tick: 23,
      probes: ['effective', 'operand', 'reg_x', 'addr', 'data', 'reg_a'],
      expect: { effective: 0x0303, operand: 0x02ff, reg_x: 4, addr: 0x0303, data: 0x81, reg_a: 0x81 } },
    { id: 'carry', label: 'Carry and signed overflow', tick: 40,
      probes: ['reg_p', 'reg_a', 'addr', 'data', 'opcode'],
      expect: { reg_p: 0x65, reg_a: 1, addr: 0x0302, data: 0x80, opcode: 0x7d } },
    { id: 'exit', label: 'Fall through to RTS', tick: 82,
      probes: ['pc', 'reg_x', 'reg_p', 'effective', 'sync', 'state'],
      expect: { pc: 0x8013, reg_x: 0, reg_p: 0x26, effective: 0x800c, sync: 0, state: 12 } },
    { id: 'dispatch', label: 'Latch the indirect target', tick: 96,
      probes: ['latch', 'ptrHi', 'addr', 'data', 'operand', 'pc'],
      expect: { latch: 0x7856, ptrHi: 0x1200, addr: 0x1200, data: 0x78, operand: 0x12ff, result: 0x82 } },
    { id: 'swap', label: 'Complete a swap in pass two', tick: 307, inputs: sort,
      probes: ['data_out', 'addr', 'rw', 'reg_a', 'reg_x', 'reg_p'],
      expect: { addr: 0x12, data_out: 5, rw: 0, reg_x: 2, m11: 1, m12: 5 } }
  ],
  tests: [
    { name: 'Set zero and carry on $81 + $7F', tick: 40, inputs: { byte2: 0x7f },
      expect: { reg_a: 0, reg_p: 0x27 } },
    { name: 'Store the low byte of the sum', tick: 90,
      expect: { rw: 0, addr: 0x20, data_out: 0x82, result: 0x82, reg_sp: 0xfd } },
    { name: 'Propagate carry with NOP', tick: 97, inputs: { carry: 0xea },
      expect: { pc: 0x7856, result: 0x83, halted: 0 } },
    { name: 'Read both bytes inside page $12', tick: 97, inputs: { pointer: 0xfe, high: 0x42 },
      expect: { pc: 0x5634, result: 0x82 } },
    { name: 'Finish four passes and halt', tick: 726, inputs: sort,
      expect: { m10: 1, m11: 2, m12: 5, m13: 8, m14: 9, result: 0, halted: 1 } },
    { name: 'Keep duplicate values', tick: 707, inputs: { program: 1, first: 2 },
      expect: { m10: 1, m11: 2, m12: 2, m13: 8, m14: 9, halted: 1 } }
  ]
};
export default config;
