import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ActivitySampler } from '../../../../app/components/overview/lib/activity';
import { createWasmImportObject } from '../../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../../app/components/sim/runtime/wasm_ir_simulator';
import { parseIrMeta } from '../../../../app/core/lib/ir_meta_utils';
import { counterIr } from '../../../fixtures/counter_ir';

function pins(signals: Record<string, number>) {
  return {
    has_signal: (name: string) => Object.hasOwn(signals, name),
    peek(name: string) {
      assert.ok(Object.hasOwn(signals, name), 'tried to sample missing pin ' + name);
      return signals[name];
    }
  };
}

test('Apple II levels follow changes, not signal levels or repeated UI refreshes', () => {
  const signals = { pc_debug: 0xffff, ram_addr: 0x400, ram_we: 0, d: 0x42, ram_do: 0x99, speaker: 1 };
  const sampler = new ActivitySampler('apple2', pins(signals));
  const first = sampler.sample(0, null, 0);
  assert.equal(first.address, 0x400);
  assert.equal(first.data, 0x99);
  assert.equal(first.operation, null, 'no read strobe');
  assert.equal(first.cpu.level, 0);
  assert.equal(first.sound.value, 1);
  assert.equal(first.display.value, null, 'no video pin on this backend');
  assert.equal(sampler.sample(1, null, 16).sound.level, 0);

  const event = { speaker_toggles: 2, key_cleared: true, text_dirty: true };
  signals.ram_we = 1;
  signals.pc_debug = 0;
  const next = sampler.sample(2, event, 32);
  assert.equal(next, first, 'samples reuse one view');
  assert.equal(next.operation, 'write');
  assert.equal(next.data, 0x42);
  assert.equal(next.memory.level, 0, 'address held');
  assert.equal(next.input.label, 'Consumed');
  for (const reading of [next.cpu, next.bus, next.input, next.sound, next.display]) assert.ok(reading.level > 0);
  const level = next.sound.level;
  assert.ok(sampler.sample(2, event, 80).sound.level < level);
  assert.equal(sampler.sample(2, event, 1000).sound.level, 0);
  assert.equal(next.sound.value, 1);
  assert.notEqual(next.input.label, 'Consumed');
});

test('CPU8 samples enabled data only and resets on cycle rollback or replacement', () => {
  const signals = { pc_out: 15, mem_addr: 1, mem_read_en: 1, mem_write_en: 0, mem_data_in: 2, mem_data_out: 3 };
  const sampler = new ActivitySampler('cpu', pins(signals));
  const view = sampler.sample(10);
  assert.equal(view.cpu.value, 15);
  assert.equal(view.operation, 'read');
  assert.equal(view.data, 2);
  signals.mem_read_en = 0;
  signals.mem_addr++;
  sampler.sample(11);
  assert.equal(view.operation, null);
  assert.equal(view.data, null);
  assert.ok(view.memory.level > 0);
  signals.mem_write_en = 1;
  sampler.sample(12);
  assert.equal(view.operation, 'write');
  assert.equal(view.data, 3);
  signals.mem_read_en = 1;
  sampler.sample(13);
  assert.equal(view.operation, null, 'ambiguous strobes');
  signals.pc_out = 0;
  sampler.sample(0, { key_cleared: true });
  assert.equal(view.cpu.level, 0);
  assert.equal(view.input.level, 0);
  assert.equal(view.bus.level, 0);
  sampler.reset();
  signals.mem_addr++;
  assert.equal(sampler.sample(100).memory.level, 0);
});

test('MOS 6502 uses its native PC and active-low write pin', () => {
  const signals = { reg_pc: 0x8020, addr: 0x1fe, rw: 1, data_in: 0, data_out: 0xff };
  const sampler = new ActivitySampler('mos6502', pins(signals));
  const view = sampler.sample(0);
  assert.equal(view.cpu.value, signals.reg_pc);
  assert.equal(view.data, 0);
  assert.equal(view.operation, 'read');
  signals.rw = 0;
  sampler.sample(1);
  assert.equal(view.operation, 'write');
  assert.equal(view.data, 255);
  assert.equal(view.addressBits, 16);
  assert.equal(view.dataBits, 8);
});

test('AO486 converts Avalon addresses to bytes and waits for valid read responses', () => {
  const signals = {
    trace_wr_eip: 0xfffffff0, avm_address: 0x3fffffff, avm_byteenable: 15,
    avm_read: 1, avm_write: 0, avm_waitrequest: 1, avm_readdatavalid: 0, avm_readdata: 0x12345678
  };
  const sampler = new ActivitySampler('ao486', pins(signals));
  const view = sampler.sample(0, null, 0);
  assert.equal(view.cpu.label, 'EIP');
  assert.equal(view.cpu.value, 0xfffffff0);
  assert.equal(view.cpu.level, 0);
  assert.equal(view.address, 0xfffffffc);
  assert.equal(view.addressBits, 32);
  assert.equal(view.operation, null, 'stalled');
  assert.equal(view.data, null);
  signals.avm_waitrequest = 0;
  signals.trace_wr_eip = 0x7c00;
  sampler.sample(1, null, 10);
  assert.ok(view.cpu.level);
  assert.equal(view.operation, 'read');
  assert.equal(view.data, null, 'request issued before data returned');
  signals.avm_read = 0;
  signals.avm_readdatavalid = 1;
  sampler.sample(2, null, 20);
  assert.equal(view.operation, null);
  assert.equal(view.data, 0x12345678);
  assert.equal(view.bus.label, 'Read data');
  signals.avm_readdatavalid = 0;
  sampler.sample(3, null, 30);
  assert.equal(view.data, null);
  assert.equal(view.input.value, null, 'missing host counters are unavailable');
  assert.equal(view.floppy.value, null);
});

test('AO486 catches completed VGA writes between CPU bus samples on system.v', () => {
  const signals = { vga_writes: 0 };
  const sampler = new ActivitySampler('ao486', pins(signals));
  assert.equal(sampler.sample(0).display.level, 0);
  signals.vga_writes = 8192;
  const { display } = sampler.sample(10000);
  assert.ok(display.level > 0);
  assert.equal(display.value, 8192);
});

test('AO486 pulses on accepted writes to an enabled byte in the VGA text page', () => {
  const signals = {
    avm_address: 0xb8000 / 4, avm_read: 0, avm_write: 1, avm_byteenable: 0, avm_waitrequest: 0, avm_writedata: 0x0741
  };
  const sampler = new ActivitySampler('ao486', pins(signals));
  const view = sampler.sample(0, null, 0);
  signals.avm_writedata++;
  assert.equal(sampler.sample(1, null, 10).display.level, 0, 'no enabled byte lanes');
  signals.avm_byteenable = 3;
  signals.avm_waitrequest = 1;
  assert.equal(sampler.sample(2, null, 20).display.level, 0, 'not accepted');
  signals.avm_waitrequest = 0;
  assert.ok(sampler.sample(3, null, 30).display.level);
  assert.equal(view.operation, 'write');
  assert.equal(view.data, 0x0742);
  assert.equal(view.dataBits, 32);
  assert.equal(sampler.sample(4, null, 1030).display.level, 0, 'held pins');
  signals.avm_address = 0xb8f9c / 4;
  assert.ok(sampler.sample(5, null, 1040).display.level, 'last word');
  signals.avm_address++;
  assert.equal(sampler.sample(6, null, 2050).display.level, 0, 'next VGA page');
});

test('AO486 keyboard and floppy activity follows accepted host counters across polling gaps', () => {
  const signals = { keyboard_count: 0, floppy_last_lba: -1, floppy_sectors_read: 0, floppy_sectors_written: 0 };
  const sampler = new ActivitySampler('ao486', pins(signals));
  const view = sampler.sample(0, null, 0);
  assert.equal(view.floppy.lastLba, null);
  assert.equal(view.floppy.value, 0);
  assert.equal(view.floppy.level, 0);
  assert.equal(sampler.sample(1, { inputSent: true }, 20).input.level, 0);
  signals.keyboard_count = 1;
  signals.floppy_last_lba = 0;
  signals.floppy_sectors_read = 1;
  sampler.sample(100, null, 100);
  assert.equal(view.input.value, 1);
  assert.ok(view.input.level);
  assert.equal(view.floppy.lastLba, 0);
  assert.equal(view.floppy.value, 1);
  assert.ok(view.floppy.level);
  assert.equal(sampler.sample(101, null, 1100).floppy.level, 0);
  signals.floppy_sectors_read++;
  signals.floppy_sectors_written++;
  sampler.sample(200, null, 1200);
  assert.equal(view.floppy.lastLba, 0, 'the same sector can transfer repeatedly');
  assert.equal(view.floppy.value, 3);
  assert.equal(view.floppy.sectorsRead, 2);
  assert.equal(view.floppy.sectorsWritten, 1);
  assert.ok(view.floppy.level);
  signals.floppy_sectors_written = signals.keyboard_count = 0xffffffff;
  sampler.sample(0, null, 1300);
  assert.equal(view.floppy.level, 0);
  assert.equal(view.floppy.value, null);
  assert.equal(view.input.value, null);
  signals.floppy_sectors_written = signals.keyboard_count = 0;
  sampler.sample(1, null, 1400);
  assert.equal(view.floppy.level, 0, 'first valid sample after an unavailable counter');
  assert.equal(view.input.level, 0);
});

test('display activity requires a changed write sample to a visible byte or a dirty event', () => {
  const mos = { addr: 0x400, rw: 1 };
  const sampler = new ActivitySampler('mos6502', pins(mos));
  sampler.sample(0, null, 0);
  mos.addr = 0x401;
  assert.equal(sampler.sample(1, null, 1).display.level, 0, 'read');
  mos.rw = 0;
  mos.addr = 0x478;
  assert.equal(sampler.sample(2, null, 2).display.level, 0, 'row gap');
  mos.addr = 0x2000;
  assert.ok(sampler.sample(3, null, 3).display.level > 0);
  assert.equal(sampler.sample(4, null, 1000).display.level, 0, 'unchanged write enable');

  const cpu = { mem_addr: 0xf80, mem_write_en: 1 };
  const text = new ActivitySampler('cpu', pins(cpu));
  assert.equal(text.sample(0).display.level, 0);
  cpu.mem_addr--;
  assert.ok(text.sample(1).display.level > 0, 'last CPU8 cell');
});

test('Game Boy uses the sampled active-low input and both halves of the cartridge address', () => {
  const signals = {
    debug_pc: 0x100, ext_bus_a15: 1, ext_bus_addr: 0x2010, cart_rd: 1, cart_wr: 0,
    cart_do: 0x44, cart_di: 0xff, joystick: 0xff, audio_l: 0x1234
  };
  let frame = 47;
  const sampler = new ActivitySampler('gameboy', { ...pins(signals), runner_frame_count: () => frame });
  const view = sampler.sample(0);
  assert.equal(view.address, 0xa010);
  assert.equal(view.data, 0x44);
  assert.equal(view.sound.value, signals.audio_l);
  frame++;
  signals.cart_rd = 0;
  signals.cart_wr = 1;
  sampler.sample(70000, { joystick: 0xfe });
  assert.equal(view.input.value, 0xfe);
  assert.equal(view.display.value, 48);
  assert.ok(view.display.level > 0);
  assert.equal(view.operation, 'write');
  assert.equal(view.data, 255);
});

for (const board of ['riscv', 'riscv_linux']) {
  test(board + ' preserves unsigned bus data, UART output and independent host input', () => {
    const signals = { debug_pc: 0x80000000, data_addr: -1, data_re: 1, data_we: 0, data_rdata: -2, irq_external: 0 };
    let bytes = 0;
    const sampler = new ActivitySampler(board, { ...pins(signals), runner_riscv_uart_tx_len: () => bytes });
    const view = sampler.sample(0, null, 0);
    assert.equal(view.cpu.value, 0x80000000);
    assert.equal(view.address, 0xffffffff);
    assert.equal(view.data, 0xfffffffe);
    assert.equal(view.dataBits, 32);
    bytes = 42;
    signals.irq_external = 1;
    sampler.sample(1, null, 16);
    assert.equal(view.display.value, 42);
    assert.ok(view.display.level > 0);
    assert.equal(view.input.level, 0, 'IRQ is not proof of UART RX');
    sampler.sample(1, { inputSent: true }, 20);
    assert.ok(view.input.level > 0);
    assert.equal(view.input.label, 'Sent');
    assert.equal(view.input.value, null);
  });
}

test('generic IR samples a bounded set of indexed non-clock pins', () => {
  const names = ['osc', 'clk_sys', 'input', 'wide', 'sum', 'x', 'y', 'z'];
  const values = [1, 1, 2, 999, 3, 4, 5, 6];
  let reads = 0;
  const sampler = new ActivitySampler('generic', {
    input_names: () => names.slice(0, 3), output_names: () => names.slice(3, 5),
    has_signal: name => names.includes(name), get_signal_idx: name => names.indexOf(name),
    peek_by_idx(index) { reads++; return values[index]; },
    peek() { throw new Error('indexed reads expected'); }
  }, { names, clockCandidates: ['osc'], widths: new Map([['wide', 64], ['sum', 8]]) });
  const view = sampler.sample(0, null, 0);
  assert.equal(view.input.label, 'input');
  assert.equal(view.display.label, 'sum');
  assert.equal(view.display.bits, 8);
  assert.equal(view.cpu.label, 'x');
  assert.equal(view.address, null);
  assert.equal(view.operation, null);
  for (let i = 1; i <= 10000; i++) {
    values[4]++;
    assert.equal(view, sampler.sample(i, null, i));
  }
  assert.equal(reads, 30003);
  assert.equal(view.display.level, 1);
  assert.equal(view.input.level, 0);
});

test('generic maps prefer a visible register and data ports over static control signals', () => {
  const names = ['clk', 'reset', 'data', 'flag', 'addr', 'mux', 'missing', 'ctrl__state', 'next'];
  const values: Record<string, number> = { addr: 1, ctrl__state: 2 };
  const sampler = new ActivitySampler('generic', {
    input_names: () => names.slice(0, 3), output_names: () => names.slice(3, 5),
    has_signal: name => name !== 'missing', peek: name => values[name] ?? 0
  }, {
    names, widths: new Map([['data', 8], ['addr', 16], ['mux', 32], ['ctrl__state', 8], ['next', 64]]),
    signalInfo: new Map([['missing', { kind: 'regs' }], ['ctrl__state', { kind: 'regs' }]])
  });
  const first = sampler.sample(0);
  assert.deepEqual([first.input.label, first.cpu.label, first.display.label], ['data', 'ctrl__state', 'addr']);
  values.addr++;
  values.ctrl__state++;
  const view = sampler.sample(1);
  assert.ok(view.cpu.level && view.display.level);
  assert.equal(view.input.level, 0);
});

test('a live interpreter counter exposes internal and output changes with tracing disabled', () => {
  const bytes = readFileSync(new URL('../../../../assets/pkg/ir_interpreter.wasm', import.meta.url));
  const module = new WebAssembly.Module(bytes);
  const sim = new WasmIrSimulator(new WebAssembly.Instance(module, createWasmImportObject()), counterIr);
  try {
    const sampler = new ActivitySampler('generic', sim, parseIrMeta(counterIr));
    const view = sampler.sample(0);
    assert.equal(view.input.value, null, 'the only input is a clock');
    sim.run_clock_ticks('clk', 23);
    sampler.sample(23);
    assert.equal(view.cpu.value, 23);
    assert.equal(view.display.value, 23);
    assert.ok(view.cpu.level > 0);
    assert.equal(sim.trace_enabled(), false);
    assert.equal(sim.trace_change_count(), 0);
  } finally {
    sim.destroy();
  }
});
