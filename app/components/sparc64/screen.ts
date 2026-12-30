import { FLAGS, INPUTS, PACKET_SIZE } from './board';
import { guest } from './model';
import { readSparcProgress } from './progress';

export function decodeSparcScreen(packet: Uint8Array) {
  if (packet.length !== PACKET_SIZE) return null;
  const flags = new DataView(packet.buffer, packet.byteOffset + FLAGS, 12);
  return readSparcProgress(packet.subarray(0, INPUTS), packet.subarray(INPUTS, FLAGS),
    flags.getUint8(0), flags.getUint32(4, true), flags.getUint32(8, true),
    flags.getUint16(2, true), guest.maxCycles);
}
