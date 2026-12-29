export interface SparcCore {
  strand: number | null;
  inputs: readonly (bigint | null)[];
  readMask: number;
  count: number;
  /** Sum of squares derived from acknowledged reads, not a register sample. */
  sum: bigint | null;
  partial: bigint | null;
  reduction: bigint | null;
}

export interface SparcProgress {
  cores: readonly [SparcCore, SparcCore];
  result: bigint | null;
  status: 'pending' | 'passed' | 'failed' | 'timeout';
}

function word(view: DataView, slot: number) {
  const offset = slot * 8;
  return offset + 8 <= view.byteLength ? view.getBigUint64(offset, false) : null;
}

// The W1 guest stores big-endian 64-bit words. Each mask bit records an
// acknowledged Wishbone transfer since boot, including stores of zero.
export function readSparcProgress(
  control: Uint8Array, inputs: Uint8Array, inputReads: number, faults: number,
  cycles: number, mailboxWrites: number, maxCycles?: number
): SparcProgress {
  const mailbox = new DataView(control.buffer, control.byteOffset, control.byteLength);
  const table = new DataView(inputs.buffer, inputs.byteOffset, inputs.byteLength);
  const published = (slot: number) => mailboxWrites & (1 << slot) ? word(mailbox, slot) : null;

  function core(index: number): SparcCore {
    // ASR26, partial and reduction occupy the first three words of each
    // 32-byte publication slot at 0x1040 and 0x1060, relative to 0x1000.
    const slot = 8 + index * 4;
    const asr = published(slot);
    const strand = asr !== null && (asr & 1n) ? Number((asr >> 8n) & 0x3fn) : null;
    const readMask = (inputReads >> (index * 4)) & 15;
    const values = [];
    let count = 0;
    let sum: bigint | null = 0n;
    for (let i = 0; i < 4; i++) {
      const value = word(table, index * 4 + i);
      values.push(value);
      if (!(readMask & (1 << i))) continue;
      count++;
      sum = value === null || sum === null ? null : BigInt.asUintN(64, sum + value * value);
    }
    return {
      strand, inputs: values, readMask, count, sum: count ? sum : null,
      partial: published(slot + 1), reduction: published(slot + 2)
    };
  }

  // Core zero publishes the result before the guest checks both reductions.
  // Only its status store can signal success, even at the cycle limit.
  const code = published(0);
  let status: SparcProgress['status'] = 'pending';
  if (faults || (code && code !== 1n)) status = 'failed';
  else if (code === 1n) status = 'passed';
  else if (maxCycles !== undefined && cycles >= maxCycles) status = 'timeout';
  return { cores: [core(0), core(1)], result: published(1), status };
}
