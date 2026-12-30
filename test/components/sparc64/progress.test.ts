import assert from 'node:assert/strict';
import test from 'node:test';
import { readSparcProgress } from '../../../app/components/sparc64/progress';
import { guest } from '../../../app/components/sparc64/model';

test('the guest publishes counts in big-endian order, after the final word of each row', () => {
  const bytes = new Uint8Array(guest.mailboxSize + 8);
  const mailbox = bytes.subarray(4, 4 + guest.mailboxSize);
  const view = new DataView(mailbox.buffer, mailbox.byteOffset);
  const read = (mask: number, cycles = 0, faults = 0) => readSparcProgress(mailbox, mask, cycles, faults);
  view.setBigUint64(0x40, 0x110080000001n);
  view.setBigUint64(0x60, 0x110080000401n);
  view.setBigUint64(0x48, 63n);
  view.setBigUint64(0x68, 64n);
  // The same RAM values do not count until the bus has acknowledged them.
  assert.deepEqual(read(0).cores.map(c => [c.strand, c.rows]), [[null, 0], [null, 0]]);
  const drawing = read(0x3300);
  assert.deepEqual(drawing.cores.map(c => [c.strand, c.rows]), [[0, 63], [4, 64]]);
  assert.equal(drawing.status, 'pending');
  view.setBigUint64(0x48, 64n);
  view.setBigUint64(0x58, 64n);
  view.setBigUint64(0x78, 64n);
  view.setBigUint64(8, 128n);
  assert.equal(read(0xff02).status, 'pending');
  assert.equal(read(0xff02, guest.maxCycles).status, 'timeout');
  view.setBigUint64(0, 1n);
  assert.equal(read(0xff03, guest.maxCycles).status, 'passed');
  assert.equal(read(0xff03, 1, 1).status, 'failed');
  assert.equal(read(0xff01).status, 'failed');
  view.setBigUint64(0, 0xffffffffffffffffn);
  assert.equal(read(0xff03).status, 'failed');
  view.setBigUint64(0x48, 65n);
  assert.equal(read(0xff00).status, 'failed');
});
