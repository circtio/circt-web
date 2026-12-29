import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { checkInt12Chain, isPostInitEip, prepareBoot } from '../../../app/components/ao486/bootstrap';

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

test('AO486 POST vector restore triggers only in the three helper EIP ranges', () => {
  for (const [start, end] of [[0x8bf3, 0x8c03], [0xe0cc, 0xe0d4], [0x1080, 0x10ee]]) {
    assert.equal(isPostInitEip(start - 1), false);
    assert.equal(isPostInitEip(start), true);
    assert.equal(isPostInitEip(end), true);
    assert.equal(isPostInitEip(end + 1), false);
  }
});

test('INT 12h restores a self-referencing saved vector without replacing the guest hook', () => {
  const ram = new Uint8Array(0x100010).subarray(16);
  const data = new DataView(ram.buffer, ram.byteOffset);
  const vector = 0x12340140;
  const target = 0x12340 + 0x140;
  data.setUint32(0x48, vector, true);
  data.setUint32(target - 4, 0x00123456, true);
  ram.set([0x2e, 0xff, 0x2e, 0x3c, 0x01], target);
  checkInt12Chain(ram);
  assert.equal(data.getUint32(target - 4, true), 0x00123456);
  data.setUint32(target - 4, vector, true);
  ram[target + 3]++;
  checkInt12Chain(ram);
  assert.equal(data.getUint32(target - 4, true), vector);
  ram[target + 3]--;
  checkInt12Chain(ram);
  assert.equal(data.getUint32(target - 4, true), 0xf000f841);
  assert.equal(data.getUint32(0x48, true), vector);
  data.setUint32(0x48, 0xffffffff, true);
  assert.doesNotThrow(() => checkInt12Chain(ram));
});
