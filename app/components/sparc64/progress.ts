import { guest } from './model';

export const rowsPerCore = guest.height / 2;

// A row is complete only after all four 64-bit stores and the store to
// the row count. Core 0 waits for both cores' checksum checks before it
// reports the total row count and writes the final status.
export function readSparcProgress(mailbox: Uint8Array, writes: number, cycles: number, faults: number) {
  const view = new DataView(mailbox.buffer, mailbox.byteOffset, mailbox.byteLength);
  const word = (slot: number) => writes & (1 << slot) ? view.getBigUint64(slot * 8) : 0n;
  const cores = [8, 12].map(slot => {
    const asr = word(slot);
    const strand = asr & 1n ? Number((asr >> 8n) & 0x3fn) : null;
    return { strand, rows: Number(word(slot + 1)), checked: word(slot + 3) === BigInt(rowsPerCore) };
  });
  const code = word(0);
  const complete = word(1) === BigInt(guest.height) && cores.every((c, index) =>
    c.strand === 4 * index && c.checked && c.rows === rowsPerCore);
  let status: 'pending' | 'passed' | 'failed' | 'timeout' = 'pending';
  if (faults || cores.some(c => c.rows > rowsPerCore)) status = 'failed';
  else if (code) status = code === 1n && complete ? 'passed' : 'failed';
  else if (cycles >= guest.maxCycles) status = 'timeout';
  return { cores, status, cycles };
}
