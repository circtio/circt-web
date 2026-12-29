import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { runChecks } from '../../../widgets/checks';
import { createMachine } from '../../../widgets/machine';
import { demos, presets, type Demo } from '../../../widgets/protocol';

const asset = (path: string) => new URL('../../../' + path, import.meta.url);
const read = async (path: string) => readFileSync(asset(path));
const hasMedia = ['dmg_boot.bin', 'pop.gb', 'pop.verilator.checkpoints'].every(file =>
  existsSync(asset('assets/fixtures/gameboy/roms/' + file)));

// A preset must exercise its own program, even when the same machine can
// load several. Pick an observation that distinguishes each program.
const observations: Record<Demo, Record<string, [string, number]>> = {
  gates: { '': ['xor_out', 1] },
  adder: { '': ['cout', 1] },
  counter: { '': ['count', 15] },
  register: { '': ['q', 42] },
  alu: { '': ['overflow', 1] },
  ram: { '': ['dout', 65] },
  pipeline: { '': ['flush_if_id', 1] },
  cpu: { '': ['result', 8], hash: ['display', 0x23], x: ['display', 0x58], wrap: ['ram14', 255], checksum: ['display', 35] },
  mos6502: { '': ['pc', 0x7856], absolute: ['pc', 0x12ff], checksum: ['result', 0x83] },
  apple2: { '': ['addr', 0x428], keyboard: ['byte', 0xc1], echo: ['left', 0xc2] },
  riscv: { '': ['data_wdata', 78], registers: ['rd_data', 0xffffffff], store: ['trap_cause', 15], echo: ['tx_count', 2] },
  gameboy: { '': ['changed', 426], fetch: ['cart_do', 0x18], stop: ['debug_acc', 0x5a], stripes: ['lcd_data_gb', 3],
    palette: ['changed', 11520] }
};

for (const demo of demos) {
  for (const preset of ['', ...Object.keys(presets[demo] ?? {})]) {
    const skip = demo === 'gameboy' && !preset && !hasMedia;
    test(`${demo} ${preset || 'default'} checks compare sampled pins with the expected program results`, { skip }, async () => {
      const checks = await runChecks(demo, preset, read);
      const [signal, expected] = observations[demo][preset];
      assert.ok(checks.some(row => row.signal === signal && row.expected === expected), signal);
      for (const row of checks) {
        assert.ok(row.label.trim() && row.signal.trim());
        assert.ok(Number.isSafeInteger(row.ticks) && row.ticks >= 0);
        assert.ok(Number.isSafeInteger(row.expected));
        assert.equal(row.actual, row.expected, `${row.label} ${row.signal} at ${row.ticks}`);
      }
      if (demo === 'gates' || demo === 'adder') {
        const size = demo === 'gates' ? 4 : 8;
        const outputs = demo === 'gates' ? ['and_out', 'or_out', 'xor_out', 'not_out', 'nand_out', 'nor_out'] : ['sum', 'cout'];
        for (const output of outputs) {
          const rows = checks.filter(row => row.signal === output);
          assert.deepEqual(rows.map(row => row.ticks), Array.from({ length: size }, (_, i) => i));
          assert.equal(new Set(rows.map(row => row.label)).size, size);
        }
      }
    });
  }
}

test('checking a second register preserves the live session, including pending inputs', async () => {
  const active = await createMachine('register', read, true);
  try {
    active.apply({ type: 'step' });
    const before = active.apply({ type: 'control', name: 'd', value: 91 });
    await runChecks('register', '', read);
    assert.deepEqual(active.current(), before);
    assert.equal(active.apply({ type: 'step' }).pins.q, 91);
  } finally { active.close(); }
});

test('missing observations and unavailable assets cannot pass a check', async () => {
  const wrongModel = (path: string) => read(path.replace('counter.rhdp', 'register.rhdp'));
  await assert.rejects(runChecks('counter', '', wrongModel), /count/);
  await assert.rejects(runChecks('adder', '', async () => { throw new Error('Unavailable asset'); }), /Unavailable asset/);
  await assert.rejects(runChecks('cpu', 'unknown', read), /preset/);
});

test('counter checks cover a complete period and an explicit reset', async () => {
  const checks = await runChecks('counter', '', read);
  assert.deepEqual(checks.map(row => row.actual), [...Array.from({ length: 18 }, (_, i) => i % 16), 0]);
});

test('CPU8 checks include a store whose value already matches RAM', async () => {
  const checks = await runChecks('cpu', '', read);
  const samples = (ticks: number, signal: string) =>
    checks.filter(row => row.ticks === ticks && row.signal === signal).map(row => row.actual);
  assert.deepEqual(samples(18, 'mem_write_en'), [1, 1]);
  assert.deepEqual(samples(18, 'mem_data_out'), [8, 0]);
  assert.deepEqual(samples(19, 'result'), [8, 0]);
});
