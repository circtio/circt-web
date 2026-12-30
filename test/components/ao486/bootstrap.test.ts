import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { board, word } from './cpu_fixture';
import { prepareBoot } from '../../../app/components/ao486/bootstrap';

function media() {
  const boot0 = new Uint8Array(65536).fill(0xa5);
  const boot1 = new Uint8Array(32768).fill(0x5a);
  const disk = new Uint8Array(1440 * 1024);
  for (let i = 0; i < 512; i++) disk[i] = i;
  const bpb = new DataView(disk.buffer);
  bpb.setUint16(11, 512, true);
  bpb.setUint16(19, 2880, true);
  bpb.setUint16(24, 18, true);
  bpb.setUint16(26, 2, true);
  bpb.setUint16(510, 0xaa55, true);
  return { boot0, boot1, disk };
}

test('AO486 boot matches the Ruby runner across the entire first MiB without changing media', () => {
  const memory = new Uint8Array(0x100020);
  const ram = memory.subarray(16);
  const { boot0, boot1, disk } = media();
  prepareBoot(ram, boot0, boot1, disk);
  assert.deepEqual({ boot0, boot1, disk }, media());
  assert.equal(ram[0xffff0], 0xa5);
  assert.equal(ram[0xc0000], 0x5a);
  assert.deepEqual(ram.subarray(0xfe0c9, 0xfe0cc), Uint8Array.of(0xe9, 0xb4, 0x2f));
  for (const start of [0x7c00, 0x27a00]) {
    assert.deepEqual(ram.subarray(start, start + 512), disk.subarray(0, 512));
  }
  const view = new DataView(ram.buffer, ram.byteOffset);
  assert.equal(view.getUint32(0x12 * 4, true), 0xf000f841);
  assert.equal(view.getUint32(0x19 * 4, true), 0x0500);
  assert.equal(view.getUint16(0x413, true), 639);
  // IrRunner#read_bytes(0, 1 << 20) for the synthetic inputs above.
  assert.equal(createHash('sha256').update(ram.subarray(0, 0x100000)).digest('hex'),
    '587ca684af090d4cd2554844d686d31d27a3534d6a3f2e08b560fdb380658954');
});

test('invalid AO486 memory or media is rejected before writing to the guest', () => {
  const ram = new Uint8Array(0x100000).fill(0xee);
  const { boot0, boot1, disk } = media();
  assert.throws(() => prepareBoot(ram.subarray(1), boot0, boot1, disk), /RAM/);
  assert.throws(() => prepareBoot(ram, boot0.subarray(1), boot1, disk), /boot0/);
  assert.throws(() => prepareBoot(ram, boot0, boot1.subarray(1), disk), /boot1/);
  assert.throws(() => prepareBoot(ram, boot0, boot1, disk.subarray(1)), /floppy/);
  assert.ok(ram.every(byte => byte === 0xee));
});

for (const [start, end] of [[0x8bf3, 0x8c03], [0xe0cc, 0xe0d4], [0x1080, 0x10ee]]) {
  test('AO486 POST restores vectors only in the helper range starting at ' + start.toString(16), t => {
    for (const address of [start - 1, start, end, end + 1]) {
      const { pc, sim, load } = board(t);
      const saved = pc.ram[0];
      assert.notEqual(saved, 0);
      // Clear one IVT byte and jump to the candidate EIP. Sample the first
      // arrival before the next decoded instruction can enter a nearby range.
      load([0xc6, 6, 0, 0, 0, 0xea, ...word(address), 0, 0]);
      for (let i = 0; i < 512 && sim.peek('trace_wr_eip') !== address; i++) pc.run(1);
      const handoff = address === start || address === end;
      assert.equal(pc.ram[0], handoff ? saved : 0, address.toString(16));
      assert.equal(sim.peek('trace_wr_eip'), address);
    }
  });
}

test('POST starts the timer once and asserts IRQ0 after exactly 65536 clocks', { timeout: 20_000 }, t => {
  const { pc, sim, load } = board(t);
  // Jump to a loop inside the helper range. Repeated visits must not reload the PIT.
  pc.write(0x8bf3, Uint8Array.of(0xeb, 0xfe));
  load([0xea, ...word(0x8bf3), 0, 0]);
  for (let i = 0; i < 512 && sim.peek('trace_wr_eip') !== 0x8bf3; i++) pc.run(1);
  assert.equal(sim.peek('trace_wr_eip'), 0x8bf3);
  pc.run(65535);
  assert.equal(sim.peek('interrupt_do'), 0);
  pc.run(1);
  assert.equal(sim.peek('interrupt_do'), 1);
  assert.equal(sim.peek('interrupt_vector'), 8);
});

test('INT 12h repairs a saved self-reference without replacing valid guest hooks', t => {
  const vector = 0x12340140;
  const target = 0x12340 + 0x140;
  for (const [saved, offset, expected] of [
    [0x123456, 0x13c, 0x123456],
    [vector, 0x13d, vector],
    [vector, 0x13c, 0xf000f841]
  ]) {
    const { pc, run } = board(t);
    const data = new DataView(pc.ram.buffer, pc.ram.byteOffset, pc.ram.byteLength);
    data.setUint32(target - 4, saved, true);
    pc.ram.set([0x2e, 0xff, 0x2e, ...word(offset)], target);
    // Install the interrupt handler with a guest DWORD store.
    run([0x66, 0xc7, 6, 0x48, 0, ...word(vector), ...word(vector >>> 16)]);
    assert.equal(data.getUint32(target - 4, true), expected);
    assert.equal(data.getUint32(0x48, true), vector);
  }
});
