import { bookFor, checkpointFor } from './books/catalog';
import { replay } from './books/replay';
import { operations } from './components';
import { createMachine, type Machine, type ReadAsset } from './machine';
import { isPreset, type Demo, type Sample } from './protocol';

export interface CheckResult {
  label: string;
  signal: string;
  ticks: number;
  expected: number;
  actual: number;
}

function bench(machine: Machine, results: CheckResult[]) {
  return {
    current: () => machine.current(),
    step: () => machine.apply({ type: 'step' }),
    reset: (lhs?: number, rhs?: number) => machine.apply({ type: 'reset', lhs, rhs }),
    control: (name: string, value: number) => machine.apply({ type: 'control', name, value }),
    inputs: (a: number, b: number, cin = 0) => machine.apply({ type: 'inputs', a, b, cin }),
    // Preserve mismatches so the reader can compare all failing rows. Missing
    // measurements indicate an incompatible model, not a numeric test result.
    check(label: string, sample: Sample, expected: Record<string, number>, ticks = sample.ticks) {
      for (const [signal, value] of Object.entries(expected)) {
        const actual = sample.pins[signal];
        if (!Number.isSafeInteger(actual)) throw new Error(`Missing measurement for ${signal} at ${ticks}`);
        results.push({ label, signal, ticks, expected: value, actual });
      }
    }
  };
}

type Suite = (test: ReturnType<typeof bench>, preset: string) => void;

const suites: Record<Demo, Suite> = {
  // Stateless machines have no clock. Number vectors as in the trace viewer.
  gates({ inputs, check }) {
    for (let row = 0; row < 4; row++) {
      const a = row >> 1, b = row & 1;
      check(`a=${a} b=${b}`, inputs(a, b), {
        and_out: a & b, or_out: a | b, xor_out: a ^ b,
        not_out: 1 - a, nand_out: 1 - (a & b), nor_out: 1 - (a | b)
      }, row);
    }
  },
  adder({ inputs, check }) {
    for (let row = 0; row < 8; row++) {
      const a = row >> 2, b = (row >> 1) & 1, cin = row & 1;
      const total = a + b + cin;
      check(`a=${a} b=${b} cin=${cin}`, inputs(a, b, cin), { sum: total % 2, cout: total >> 1 }, row);
    }
  },
  counter({ current, step, reset, check }) {
    check('Power-on reset', current(), { count: 0 });
    for (let i = 1; i <= 17; i++) check(i === 16 ? 'Wrap to zero' : 'Increment', step(), { count: i % 16 });
    check('Reset after wrap', reset(), { count: 0 });
  },
  register({ control, step, check }) {
    check('Before rising edge', control('d', 42), { q: 0 });
    check('Enabled load', step(), { q: 42 });
    control('en', 0);
    control('d', 99);
    check('Disabled hold', step(), { q: 42 });
    control('rst', 1);
    check('Reset while disabled', step(), { q: 0 });
    control('rst', 0);
    control('en', 1);
    check('Reload after reset', step(), { q: 99 });
  },
  ram({ control, step, reset, check }) {
    check('Before write', control('din', 65), { dout: 0 });
    check('Write address 16', step(), { dout: 65 });
    check('Read address 17', control('addr', 17), { dout: 0 });
    control('din', 66);
    check('Write address 17', step(), { dout: 66 });
    control('we', 0);
    check('Read address 16', control('addr', 16), { dout: 65 });
    check('Write disabled', step(), { dout: 65 });
    check('Clear memory', reset(), { dout: 0 });
  },
  alu({ current, control, check }) {
    check('127 + 1', current(), { result: 128, cout: 0, overflow: 1, negative: 1 });
    check('255 + 1', control('a', 255), { result: 0, cout: 1, overflow: 0, zero: 1 });
    // $81 is 129 unsigned or -127 signed. A shift by three distinguishes
    // logical shift, sign extension and rotations in both directions.
    const a = 0x81, b = 3;
    control('a', a);
    control('b', b);
    const expected: Record<string, number> = {
      ADD: a + b, SUB: a - b, AND: a & b, OR: a | b, XOR: a ^ b, NOT: ~a & 255,
      SHL: 0x08, SHR: 0x10, SAR: 0xf0, ROL: 0x0c, ROR: 0x30,
      MUL: (a * b) & 255, DIV: Math.floor(a / b), MOD: a % b, INC: a + 1, DEC: a - 1
    };
    for (const [op, name] of operations.entries()) {
      check(`${name} (${a}, ${b})`, control('op', op), { result: expected[name] });
    }
    control('b', 0);
    check('Divide by zero', control('op', 12), { result: 0, cout: 1 });
  },
  pipeline({ control, check }) {
    check('EX/MEM priority', control('example', 0), { forward_a: 1, stall: 0 });
    check('MEM/WB match', control('example', 1), { forward_a: 2 });
    check('Load-use hazard', control('example', 2), { stall: 1, flush_id_ex: 1, flush_if_id: 0 });
    check('Redirect priority', control('example', 3), { stall: 0, flush_id_ex: 1, flush_if_id: 1 });
    check('Ignore x0', control('example', 4), { forward_a: 0, stall: 0 });
  },
  cpu({ reset, control, check }, preset) {
    if (preset) {
      const address = preset === 'x' ? 0x0b2a : 0x0800;
      const glyph = preset === 'x' ? 0x58 : 0x23;
      check('Indirect store', control('seek', 25), {
        mem_write_en: 1, mem_addr: address, mem_data_out: glyph, display: 0
      });
      check('Display write', control('seek', 26), { display: glyph });
      check('Halt', control('seek', 28), { halted: 1 });
    } else {
      // A zero store leaves RAM unchanged. Check the bus strobe as well as the byte.
      for (const lhs of [5, 253]) {
        reset(lhs, 3);
        const label = `${lhs} + 3`, sum = (lhs + 3) % 256;
        check(`${label} ALU`, control('seek', 15), { alu__result: sum, acc_out: 3 });
        check(`${label} capture`, control('seek', 16), { acc_out: sum, zero: Number(sum === 0) });
        check(`${label} STA $0F`, control('seek', 18), { mem_write_en: 1, mem_addr: 15, mem_data_out: sum, result: 0 });
        check(`${label} commit`, control('seek', 19), { result: sum });
        check(`${label} halt`, control('seek', 21), { halted: 1 });
      }
    }
  },
  mos6502({ control, check }, preset) {
    if (preset === 'absolute') {
      check('JMP $12FF', control('seek', 5), { opcode: 0x4c, pc: 0x12ff });
      check('Ignore pointer data', control('m12ff', 0), { pc: 0x12ff });
    } else {
      check('Read target low byte', control('seek', 5), { addr: 0x12ff, data: 0x56 });
      check('Wrap high-byte read', control('seek', 6), { addr: 0x1200, data: 0x78 });
      check('JMP ($12FF)', control('seek', 7), { pc: 0x7856 });
      check('JMP ($12FE)', control('example', 0xfe), { pc: 0x5634 });
    }
  },
  apple2({ current, control, step, check }, preset) {
    if (preset === 'keyboard') {
      for (const [key, ascii] of [[0x1c, 0x41], [0x32, 0x42], [0x1e, 0x32]]) {
        const name = String.fromCharCode(ascii);
        check(`${name} with strobe`, control('key', key), { addr: 0x400, byte: ascii | 0x80 });
        check(`${name} after $C010`, step(), { addr: 0x401, byte: ascii });
      }
    } else {
      check('Line 1, column 40', current(), { addr: 0x427, we: 1, ram: 0xaa });
      check('Line 9, column 1', step(), { addr: 0x428, line: 9, column: 1 });
      check('Hidden text byte', control('address', 0x478), { ram: 0xaa, line: 0 });
    }
  },
  riscv({ current, control, step, check }, preset) {
    if (preset === 'registers') {
      check('ADDI x10, x0, -1', current(), { rd_data: 0xffffffff, reg_write_final: 1, debug_x10: 0 });
      check('Write x10', step(), { debug_x10: 0xffffffff });
      check('Write x11', step(), { debug_x11: 1 });
      check('Branch skips writeback', step(), { reg_write_final: 0, branch_taken: 1 });
    } else if (preset === 'store') {
      check('Bare UART store', current(), { data_addr: 0x10000000, data_we: 1, data_wdata: 89 });
      check('Sv32 writable page', control('mapping', 1), { data_vaddr: 0x1000, data_addr: 0x10000000, data_we: 1 });
      check('Sv32 read-only page', control('mapping', 2), { data_we: 0, data_page_fault: 1, trap_cause: 15 });
    } else {
      check('BLT -1, 1', current(), { branch_taken: 1, pc_next: 0x80000014 });
      check('UART write Y', control('seek', 5), { data_we: 1, data_wdata: 89 });
      check('UART output Y', step(), { uartByte: 89 });
      control('bit13', 1);
      check('BLTU $FFFFFFFF, 1', control('seek', 3), { branch_taken: 0, pc_next: 0x80000010 });
      check('UART write N', control('seek', 6), { data_we: 1, data_wdata: 78 });
      check('UART output N', step(), { uartByte: 78 });
    }
  },
  gameboy({ current, control, step, check }, preset) {
    if (preset === 'fetch') {
      check('Boot ROM opcode', control('seek', 0), { boot_rom_do: 0x21 });
      check('Latch LD HL', control('seek', 2), { debug_ir: 0x21 });
      check('Load HL = $8000', control('seek', 11), { debug_h: 0x80, debug_l: 0 });
      check('Cartridge handoff', control('seek', 569), { cart_rd: 1, ext_bus_addr: 0x100, cart_do: 0x18 });
    } else if (preset === 'stop') {
      check('STOP', current(), { debug_ir: 0x10, debug_clken: 0, debug_pc: 8 });
      check('Wait 128 dots', control('dots', 128), { debug_pc: 8, debug_clken: 0 });
      check('Active-low input', control('switches', 1), { joystick: 0xfe });
      check('Wake and load A', step(), { debug_clken: 1, debug_acc: 0x5a });
    } else if (preset === 'stripes') {
      check('First frame', current(), { frame: 1 });
      check('Palette index 0', control('seek', 538), { lcd_clkena: 1, lcd_data_gb: 2 });
      check('Palette index 3', control('dots', 1), { lcd_clkena: 1, lcd_data_gb: 3 });
      check('Next scanline', control('dots', 456), { ly: 1 });
    } else {
      check('Level checkpoint', current(), { frame: 801, changed: 0 });
      check('One idle frame', control('trial', 0), { frame: 802, changed: 88 });
      check('One frame with Right', control('trial', 1), { frame: 802, changed: 426 });
    }
  }
};

/** Run a bounded, independent regression with the same compiled assets and
 * program selection as the embed. Never rewind or reconfigure the live board. */
export async function runChecks(demo: Demo, preset: string, read: ReadAsset, checkpoint?: string): Promise<CheckResult[]> {
  if (!isPreset(demo, preset)) throw new Error('Unknown preset for ' + demo);
  const machine = await createMachine(demo, read, true, preset);
  try {
    const results: CheckResult[] = [];
    const book = bookFor(demo, preset);
    if (book) {
      const point = checkpointFor(book, checkpoint);
      if (!point) throw new Error('Unknown checkpoint');
      const { check } = bench(machine, results);
      for (const spec of [{ ...point, name: point.label }, ...book.tests]) {
        const sample = replay(machine, book, spec.tick, spec.inputs);
        if (sample.ticks !== spec.tick) throw new Error(spec.name + ' stopped at ' + sample.ticks);
        check(spec.name, sample, spec.expect);
      }
      return results;
    }
    if (preset && (demo === 'cpu' || demo === 'mos6502' || demo === 'apple2')) {
      machine.apply({ type: 'control', name: 'program', value: preset === 'x' ? 2 : 1 });
    }
    suites[demo](bench(machine, results), preset);
    return results;
  } finally {
    machine.close();
  }
}
