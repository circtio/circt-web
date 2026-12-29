import assert from 'node:assert/strict';
import test from 'node:test';
import { readPipeline } from '../../../app/components/rv32_pipeline/display';

function sample(signals: Record<string, number>) {
  return readPipeline({
    has_signal: name => Object.hasOwn(signals, name),
    peek(name) {
      assert.ok(Object.hasOwn(signals, name), name);
      return signals[name];
    }
  });
}

// A snapshot of the UART guest after four clocks, just before its first jump.
const full = {
  current_pc: 0x80000010, if_inst_decoded: 0x03000313,
  id_pc: 0x8000000c, id_inst: 0x064000ef, id_opcode: 0x6f,
  ex_pc: 0x80000008, ex_inst_word: 0x08450513, ex_is_bubble: 0,
  mem_pc_plus4: 0x80000008, mem_opcode: 0x17, data_re: 0, data_we: 0,
  wb_pc_plus4: 0x80000004, wb_rd_addr: 5, wb_reg_write: 1, wb_data: 0x10000000,
  stall: 0, flush_if_id: 0, flush_id_ex: 0, forward_a: 1, forward_b: 0
};

test('pipeline uses sampled instructions, saved sequential PCs and the real writeback destination', () => {
  const { stages, status, occupied } = sample(full);
  assert.equal(occupied, 5);
  assert.deepEqual(stages.map(s => s.pc), ['80000010', '8000000C', '80000008', '80000004', '80000000']);
  assert.deepEqual(stages.map(s => s.op), ['li t1', 'jal', 'addi a0', 'Pass', '→ t0']);
  assert.match(stages[4].text, /t0 \(x5\) ← 0x10000000/);
  assert.equal(status, 'Forwarding · Memory → Execute');
  const transfer = sample({ ...full, data_we: 1, data_addr: 0x10000000, wb_rd_addr: 0 });
  assert.equal(transfer.stages[3].text, 'PC 0x80000004 · Write at 0x10000000');
  assert.equal(transfer.stages[4].op, 'Pass');
});

test('a load stall holds the first two stages until the next sample shows the execute bubble', () => {
  const held = sample({ ...full, stall: 1, flush_id_ex: 1 });
  assert.match(held.status, /Stall/);
  assert.deepEqual(held.stages.map(s => s.state), ['stall', 'stall', 'active', 'active', 'active']);
  const bubble = sample({ ...full, ex_is_bubble: 1, data_re: 1, forward_a: 0 });
  assert.equal(bubble.stages[2].state, 'empty');
  assert.equal(bubble.stages[2].pc, null);
  assert.equal(bubble.stages[3].op, 'Read');
  assert.equal(bubble.occupied, 4);
});

test('flush marks pending discards, and the reset sentinels clear the corresponding stage data', () => {
  const flushed = sample({ ...full, flush_if_id: 1, flush_id_ex: 1 });
  assert.match(flushed.status, /Flush/);
  assert.deepEqual(flushed.stages.map(s => s.state), ['flush', 'flush', 'active', 'active', 'active']);
  const reset = sample({ debug_pc: -2147483648, id_pc: 0, ex_pc: 0, mem_pc_plus4: 4, wb_pc_plus4: 4 });
  assert.equal(reset.occupied, 1);
  assert.deepEqual(reset.stages.map(s => s.pc), ['80000000', null, null, null, null]);
  assert.deepEqual(reset.stages.slice(1).map(s => s.op), ['Empty', 'Empty', 'Empty', 'Empty']);
  assert.equal(reset.status, 'Control signals unavailable');
});

test('unavailable stage signals never appear as a bubble, an instruction or a zero address', () => {
  const missing = readPipeline(null);
  assert.equal(missing.occupied, null);
  assert.ok(missing.stages.every(s => s.state === 'unavailable' && s.pc == null));
  const partial = sample({ inst_addr: 0x80000018, id_pc: NaN, wb_reg_write: 1, wb_rd_addr: 7 });
  assert.equal(partial.stages[0].pc, '80000018');
  assert.ok(partial.stages.slice(1).every(s => s.state === 'unavailable'));
  assert.ok(partial.stages.every(s => s.op === '—'));
  assert.equal(partial.status, 'Stage data unavailable');
});
