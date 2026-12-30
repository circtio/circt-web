import assert from 'node:assert/strict';
import test from 'node:test';
import { trianglePixels } from '../../../app/components/sparc64/display';
import { decodeSparcScreen } from '../../../app/components/sparc64/screen';
import { PACKET_SIZE, FRAME } from '../../../app/components/sparc64/board';
import { guest } from '../../../app/components/sparc64/model';

test('only committed rows appear, with bit 7 on the left and a distinct color for each core', () => {
  assert.equal(guest.name, 'dual_core_triangle');
  assert.equal(decodeSparcScreen(new Uint8Array(PACKET_SIZE - 1)), null);
  const packet = new Uint8Array(PACKET_SIZE);
  const view = new DataView(packet.buffer);
  view.setBigUint64(0x48, 1n);
  view.setBigUint64(0x68, 1n);
  view.setUint16(guest.mailboxSize, 0x2200, true);
  const screen = decodeSparcScreen(packet)!;
  packet[FRAME] = 0x80;
  packet[FRAME + 63] = 1;
  packet[FRAME + 64] = 0xff;
  const result = trianglePixels(screen);
  assert.equal(result.pixels.length, 256 * 128 * 4);
  assert.equal(result.lit, 2);
  const color = (index: number) => result.pixels.slice(index * 4, index * 4 + 4);
  assert.notDeepEqual(color(0), color(511));
  assert.equal(color(0)[3], 255);
  assert.equal(color(511)[3], 255);
  assert.equal(color(1)[3], 0);
  assert.equal(color(512)[3], 0);
});
