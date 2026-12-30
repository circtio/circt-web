import { FLAGS, FRAME, PACKET_SIZE } from './board';
import { readSparcProgress } from './progress';

export function decodeSparcScreen(packet: Uint8Array) {
  if (packet.length !== PACKET_SIZE) return null;
  const flags = new DataView(packet.buffer, packet.byteOffset + FLAGS, FRAME - FLAGS);
  const progress = readSparcProgress(packet.subarray(0, FLAGS), flags.getUint16(0, true),
    flags.getUint32(8, true), flags.getUint32(4, true));
  return { ...progress, frame: packet.subarray(FRAME) };
}

export type SparcScreen = NonNullable<ReturnType<typeof decodeSparcScreen>>;
