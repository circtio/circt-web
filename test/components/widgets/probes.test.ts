import { bookFor } from '../../../widgets/books/catalog';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describeLocalPlan } from '../../../app/components/sim/runtime/execution_plan';
import { parseIrMeta } from '../../../app/core/lib/ir_meta_utils';
import { createMachine } from '../../../widgets/machine';
import probes from '../../../widgets/models/probes.json';
import names from '../../../widgets/models/probe_names.json';
import wiring from '../../../widgets/models/schematics.json';
import { demos, presets, type Demo } from '../../../widgets/protocol';

const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
const hasMedia = ['dmg_boot.bin', 'pop.gb', 'pop.verilator.checkpoints'].every(file =>
  existsSync(new URL('assets/fixtures/gameboy/roms/' + file, root)));
const aliases: Partial<Record<Demo, Record<string, string>>> = {
  cpu: { zero: 'zero_flag_out' },
  mos6502: {
    data: 'data_in', opcode: 'decoder__opcode', loadLo: 'ir__load_operand_lo', loadHi: 'ir__load_operand_hi',
    latch: 'alatch_addr', nextAddr: 'addr', pc: 'reg_pc', mode: 'decoder__addr_mode', baseCycles: 'decoder__cycles_base',
    operand: 'ir__operand', ptrHi: 'acalc_ptr_addr_hi', effective: 'agen_eff_addr'
  }
};

test('widget routes preserve gate operations, shared terms and child aliases', () => {
  assert.equal(wiring.gates.not_out.from.block, 'NOT');
  assert.equal(wiring.gates.nand_out.from.block, 'NAND');
  assert.equal(wiring.gates.nor_out.from.block, 'NOR');
  assert.equal(wiring.adder.propagate_bit.from.block, 'XOR');
  assert.equal(wiring.adder.propagate_bit.to.block, 'AND');
  assert.deepEqual(wiring.cpu.acc_out.from, { block: 'acc', port: 'q' });
  assert.deepEqual(wiring.cpu.acc_out.to, { block: 'alu', port: 'a' });
  assert.deepEqual(wiring.cpu.zero.to, { block: 'decoder', port: 'zero_flag' });
});

test('inspector probes match the compiled signal widths and complete Ruby source ranges', () => {
  assert.deepEqual(Object.keys(probes).sort(), [...demos].sort());
  for (const demo of demos) {
    assert.deepEqual(Object.keys(probes[demo]), names[demo]);
    assert.deepEqual(Object.keys(wiring[demo]), names[demo]);
    // Apple II embeds the Verilated circuit directly, without a separate signal directory.
    const plans = demo === 'apple2' ? [] : demo === 'pipeline' ? ['forwarding', 'hazard'] : [demo];
    const widths = new Map(plans.flatMap(name =>
      [...parseIrMeta(describeLocalPlan(read('widgets/models/' + name + '.rhdp'))).widths]));
    for (const [key, { bits, label, code, url }] of Object.entries(probes[demo])) {
      const pin = demo + '.' + key;
      const route = (wiring[demo] as Record<string, typeof wiring.cpu.mem_addr>)[key];
      assert.equal(route.bits, bits, pin);
      assert.ok(route.net && route.from.block && route.from.port && route.to.block && route.to.port, pin);
      assert.ok(label.trim() && code.trim() && Number.isInteger(bits) && bits > 0 && bits <= 32, pin);
      if (plans.length) assert.equal(widths.get(aliases[demo]?.[key] ?? key), bits, pin);
      const match = /^https:\/\/github\.com\/circtio\/(circt-web|circt-rb(?:-examples)?)\/blob\/(main|[0-9a-f]{40})\/([\w/-]+\.rb)#L([1-9]\d*)(?:-L([1-9]\d*))?$/.exec(url);
      assert.ok(match, pin);
      const [, project, ref, file, first, last = first] = match;
      assert.ok(project === 'circt-web' || ref !== 'main', pin);
      assert.equal(code.split('\n').length, +last - +first + 1, pin);
      // Standalone CI only checks out the web and visualizer repositories.
      const dir = project === 'circt-web' ? root : new URL('../' + project + '/', root);
      if (existsSync(dir)) {
        const lines = readFileSync(new URL(file, dir), 'utf8').split(/\r?\n/).slice(+first - 1, +last);
        assert.deepEqual(lines.map(line => line.trimStart()), code.split('\n').map(line => line.trimStart()), pin);
      }
    }
  }
});

for (const demo of demos) for (const preset of ['', ...Object.keys(presets[demo] ?? {})]) {
  const skip = demo === 'gameboy' && !preset && !hasMedia;
  test('live inspector probes for ' + demo + '/' + (preset || 'default'), { skip }, async () => {
    const machine = await createMachine(demo, async path => read(path), true, preset);
    try {
      if (preset && !bookFor(demo, preset) && ['cpu', 'mos6502', 'apple2'].includes(demo)) {
        machine.apply({ type: 'control', name: 'program', value: preset === 'x' ? 2 : 1 });
      }
      const initial = machine.current();
      const end = machine.apply(demo === 'cpu' || demo === 'mos6502'
        ? { type: 'control', name: 'seek', value: 64 } : { type: 'step' });
      const rows = [...(initial.trace ?? []), initial, ...(end.trace ?? []), end];
      // These runners also report host settings and summaries. Every sampled
      // hardware pin should be selectable in the inspector.
      const hostFields = {
        gameboy: ['pc','buttons','frame','ly','firstShades','tileByte','bgpByte','changed','from_first',
          'program','button','row','tile','palette','route','timer'],
        pipeline: ['example'],
        riscv: ['lhs','rhs','bit13','branchSeen','branchWord','funct3','taken','target',
          'signedLt','fallthrough','afterBranch','uartByte','halted','mapping','faulted',
          'program','arrival','count','byte','second','tx_count','tx_byte']
      };
      if (demo === 'gameboy' || demo === 'pipeline' || demo === 'riscv') {
        const missing = Object.keys(initial.pins).filter(k =>
          !hostFields[demo].includes(k) && !Object.hasOwn(probes[demo], k));
        assert.deepEqual(missing, [], demo + ' missing inspector probes');
      }
      if (preset === 'store') {
        for (const value of [1, 2]) rows.push(machine.apply({ type: 'control', name: 'mapping', value }));
      }
      for (const [pin, { bits }] of Object.entries(probes[demo])) {
        assert.ok(rows.some(row => row.pins[pin] !== undefined), 'Missing probe ' + pin);
        for (const { pins, ticks } of rows) {
          const value = pins[pin];
          if (value === undefined) continue;
          // Wasm i32 can surface the high bit as either a signed or unsigned number.
          const min = bits === 32 ? -0x80000000 : 0;
          assert.ok(Number.isInteger(value) && value >= min && value < 2 ** bits,
            pin + ' at ' + ticks + ' does not fit ' + bits + ' bits: ' + value);
        }
      }
    } finally { machine.close(); }
  });
}
