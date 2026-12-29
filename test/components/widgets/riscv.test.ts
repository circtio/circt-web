import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRiscv } from '../../../widgets/riscv/machine';

const open = () => createRiscv(async path => readFileSync(new URL('../../../' + path, import.meta.url)));
const pc = 0x80000000;

test('a one-bit branch edit changes the sampled PC path and the UART store', async () => {
  const cpu = await open();
  try {
    const step = () => cpu.apply({ type: 'step' });
    const control = (name: string, value: number) => cpu.apply({ type: 'control', name, value });
    const signed = cpu.current();
    assert.equal(signed.ticks, 3);
    assert.equal(signed.pins.debug_pc, pc + 12);
    assert.equal(signed.pins.debug_inst, 0x00b54463);
    assert.equal(signed.pins.debug_x10, 0xffffffff);
    assert.equal(signed.pins.debug_x11, 1);
    assert.equal(signed.pins.funct3, 4);
    assert.equal(signed.pins.taken, 1);
    assert.equal(signed.pins.pc_next, pc + 20);
    assert.equal(step().pins.debug_pc, pc + 20);
    const bus = step();
    assert.equal(bus.pins.data_we, 1);
    assert.equal(bus.pins.data_addr, 0x10000000);
    assert.equal(bus.pins.data_wdata, 89);
    assert.equal(bus.text, '');
    const sent = step();
    assert.equal(sent.text, 'Y');
    assert.equal(sent.ticks, 6);
    assert.equal(sent.pins.halted, 1);
    assert.deepEqual(step(), sent);
    assert.equal(control('bit13', 1).text, 'N');

    const unsigned = control('seek', 3);
    assert.equal(unsigned.pins.debug_inst ^ signed.pins.debug_inst, 1 << 13);
    assert.equal(unsigned.pins.funct3, 6);
    assert.equal(unsigned.pins.signedLt, 1);
    assert.equal(unsigned.pins.taken, 0);
    assert.equal(unsigned.pins.pc_next, pc + 16);
    assert.equal(step().pins.debug_pc, pc + 16);
    assert.equal(step().pins.debug_x1, 78);
    assert.equal(step().pins.data_wdata, 78);
    const fallthrough = step();
    assert.equal(fallthrough.ticks, 7);
    assert.equal(fallthrough.pins.debug_pc, pc + 28);
    assert.equal(fallthrough.text, 'N');
    assert.equal(fallthrough.pins.uartByte, 78);

    const reset = cpu.apply({ type: 'reset' });
    assert.equal(reset.ticks, 0);
    assert.equal(reset.pins.debug_pc, pc);
    assert.equal(reset.pins.debug_x10, 0);
    assert.equal(reset.pins.debug_x1, 0);
    assert.equal(reset.pins.branchSeen, 0);
    assert.equal(reset.pins.bit13, 1);
    assert.equal(reset.text, '');
  } finally { cpu.close(); }
});

test('editing immediates replays the hardware at the branch and through the serial write', async () => {
  const cpu = await open();
  try {
    const control = (name: string, value: number) => cpu.apply({ type: 'control', name, value });
    for (const [lhs, rhs] of [[-2048, 2047], [-2, -1], [0, 0], [1, -1], [0, 1], [2047, -2048]]) {
      control('lhs', lhs);
      control('rhs', rhs);
      for (const bit of [0, 1]) {
        control('bit13', bit);
        const { pins } = control('seek', 3);
        assert.equal(pins.debug_x10, lhs >>> 0);
        assert.equal(pins.debug_x11, rhs >>> 0);
        const less = bit ? (lhs >>> 0) < (rhs >>> 0) : lhs < rhs;
        assert.equal(pins.taken, Number(less));
        const end = control('seek', 7);
        assert.equal(end.text, less ? 'Y' : 'N');
        assert.equal(end.ticks, less ? 6 : 7);
      }
    }
    assert.equal(control('lhs', -3000).pins.lhs, -2048);
    assert.equal(control('rhs', 3000).pins.rhs, 2047);
    assert.equal(control('example', 0).text, 'Y');
    assert.equal(control('example', 1).text, 'N');
    for (const [bit, edge, char] of [[0, 5, 'Y'], [1, 6, 'N']] as const) {
      const before = control('store', bit);
      assert.equal(before.ticks, edge);
      assert.equal(before.pins.data_we, 1);
      assert.equal(before.pins.data_wdata, char.charCodeAt(0));
      assert.equal(before.text, '');
      assert.equal(cpu.apply({ type: 'step' }).text, char);
    }
    assert.equal(control('seek', -1).ticks, 0);
    assert.equal(control('seek', 1e12).ticks, 7);
  } finally { cpu.close(); }
});

test('inspect each write from ADDI to UART, replacing the trace on replay', async () => {
  const cpu = await createRiscv(async path => readFileSync(new URL('../../../' + path, import.meta.url)), true, 'registers');
  try {
    const initial = cpu.current();
    assert.equal(initial.ticks, 0);
    const { imm, rs1, rs1_data, rd, reg_write_final, alu_a, alu_b, alu_result, rd_data } = initial.pins;
    assert.deepEqual([imm, rs1, rs1_data, rd, reg_write_final], [0xffffffff, 0, 0, 10, 1]);
    assert.deepEqual([alu_a, alu_b, alu_result, rd_data], [0, 0xffffffff, 0xffffffff, 0xffffffff]);
    assert.equal(initial.pins.debug_x10, 0);
    assert.equal(cpu.apply({ type: 'step' }).pins.debug_x10, 0xffffffff);
    const branch = cpu.apply({ type: 'control', name: 'seek', value: 3 });
    assert.equal(branch.pins.branch, 1);
    assert.equal(branch.pins.branch_taken, 1);
    assert.equal(branch.pins.reg_write_final, 0);
    assert.equal(branch.pins.rs2_data, 1);
    assert.equal(branch.pins.branch_target, pc + 20);
    const signed = cpu.apply({ type: 'control', name: 'example', value: 0 });
    assert.deepEqual(signed.trace?.map(s => s.pins.debug_pc - pc), [0, 4, 8, 12, 20, 24, 28]);
    assert.equal(signed.trace?.[5].pins.data_we, 1);
    assert.equal(signed.trace?.[6].pins.uartByte, 89);
    const unsigned = cpu.apply({ type: 'control', name: 'bit13', value: 1 });
    assert.deepEqual(unsigned.trace?.map(s => s.pins.debug_pc - pc), [0, 4, 8, 12, 16, 20, 24, 28]);
    assert.equal(unsigned.trace?.[6].pins.data_we, 1);
    assert.equal(unsigned.trace?.[7].pins.uartByte, 78);
    for (const row of unsigned.trace!) {
      assert.equal(row.trace, undefined);
      assert.equal(row.pixels, undefined);
    }
    const reset = cpu.apply({ type: 'reset' });
    assert.equal(reset.trace?.length, 1);
    assert.equal(reset.trace?.[0].pins.uartByte, 0);
    assert.equal(signed.trace?.length, 7);
    assert.equal(branch.trace?.length, 4);
    const changed = cpu.apply({ type: 'control', name: 'lhs', value: -2048 });
    assert.equal(changed.ticks, 0);
    assert.equal(changed.pins.imm, 0xfffff800);
    assert.equal(changed.pins.debug_x10, 0);
  } finally { cpu.close(); }
});

test('the store breakpoint is in bare machine mode and has no pending page fault', async () => {
  const core = await createRiscv(async path => readFileSync(new URL('../../../' + path, import.meta.url)), true, 'store');
  try {
    const { pins, ticks } = core.current();
    assert.equal(ticks, 5);
    assert.equal(pins.data_we, 1);
    assert.equal(pins.priv_mode, 3);
    assert.equal(pins.satp_translate, 0);
    assert.equal(pins.data_page_fault, 0);
    assert.equal(pins.data_vaddr, 0x10000000);
    assert.equal(pins.data_addr, pins.data_vaddr);
    assert.equal(pins.data_funct3, 0);
    assert.equal(core.apply({ type: 'step' }).text, 'Y');
  } finally { core.close(); }
});

test('Sv32 machine setup, supervisor store, permission fault and reset use live core pins', async () => {
  const core = await createRiscv(async path => readFileSync(new URL('../../../' + path, import.meta.url)), true, 'store');
  try {
    const control = (name: string, value: number) => core.apply({ type: 'control', name, value });
    const bare = core.current();
    assert.equal(bare.pins.mapping, 0);
    const mapped = control('mapping', 1);
    assert.equal(mapped.ticks, 12);
    assert.equal(mapped.trace?.[6].pins.priv_mode, 3);
    assert.equal(mapped.trace?.[7].pins.priv_mode, 1);
    assert.equal(mapped.trace?.[9].pins.satp_translate, 0);
    assert.equal(mapped.trace?.[10].pins.satp_translate, 1);
    assert.equal(mapped.pins.data_vaddr, 0x1000);
    assert.equal(mapped.pins.data_ptw_addr1, 0x1000);
    assert.equal(mapped.pins.data_ptw_addr0, 0x2004);
    assert.equal(mapped.pins.data_ptw_pte1, 0x801);
    assert.equal(mapped.pins.data_ptw_pte0, 0x04000007);
    assert.equal(mapped.pins.data_addr, 0x10000000);
    assert.equal(mapped.pins.data_eff_perm_w, 1);
    assert.equal(mapped.pins.data_we, 1);
    assert.equal(mapped.pins.trap_taken, 0);
    assert.equal(core.apply({ type: 'step' }).text, 'Y');

    const deny = control('mapping', 2);
    assert.equal(deny.ticks, 12);
    assert.equal(deny.pins.data_ptw_pte0, 0x04000003);
    assert.equal(deny.pins.data_eff_perm_w, 0);
    assert.equal(deny.pins.data_we, 0);
    assert.equal(deny.pins.data_page_fault, 1);
    assert.equal(deny.pins.trap_taken, 1);
    assert.equal(deny.pins.trap_cause, 15);
    assert.equal(deny.pins.trap_tval, 0x1000);
    const trap = core.apply({ type: 'step' });
    assert.equal(trap.ticks, 13);
    assert.equal(trap.pins.priv_mode, 3);
    assert.equal(trap.pins.debug_pc, 0);
    assert.equal(trap.pins.halted, 1);
    assert.equal(trap.text, '');
    assert.deepEqual(core.apply({ type: 'step' }), trap);
    assert.deepEqual(control('seek', 12), deny);
    assert.deepEqual(control('mapping', 3), deny);
    assert.deepEqual(control('mapping', 1.5), deny);
    assert.deepEqual(control('mapping', 1), mapped);
    assert.deepEqual(control('mapping', 0), bare);
  } finally { core.close(); }
});
