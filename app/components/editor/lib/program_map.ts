import type { ProgramImage, ProgramRow } from '../assembler';

export const hex = (value: number, width = 2) => value.toString(16).toUpperCase().padStart(width, '0');

export function displayAddress(image: ProgramImage, value: number) {
  return hex(value, image.address > 0xfffff ? 8 : image.address > 0xffff ? 5 : 4);
}

export function exportSourceMap({ target, address, origin, entry, bytes, rows, symbols }: ProgramImage) {
  return JSON.stringify({
    version: 1, machine: target.id, architecture: target.architecture,
    source: target.fileName, origin, address, entry, length: bytes.length, symbols, rows
  }, null, 2) + '\n';
}

export class ProgramMap {
  readonly lines = new Map<number, ProgramRow>();
  readonly instructions = new Map<number, number>();

  constructor(readonly image: ProgramImage) {
    image.rows.forEach((row, index) => {
      if (row.kind !== 'instruction') return;
      // One stop per source line, even when the assembler expands a
      // pseudo-instruction. All its instructions still highlight the line.
      if (!this.lines.has(row.line)) this.lines.set(row.line, row);
      this.instructions.set(row.address, index);
    });
  }

  // One bit per byte bounds the worker’s step map at 8 KiB, even for
  // an image with 65,536 one-byte instructions.
  private bits?: Uint8Array;
  get stepTargets() {
    const start = this.image.address;
    if (!this.bits) {
      this.bits = new Uint8Array(Math.ceil(this.image.bytes.length / 8));
      for (const address of this.instructions.keys()) {
        const offset = address - start;
        this.bits[offset >>> 3] |= 1 << (offset & 7);
      }
    }
    return { start, instructionBits: this.bits, resume: true as const };
  }

  private firstRow(address: number) {
    let low = 0, high = this.image.rows.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      const row = this.image.rows[mid];
      if (address >= row.address + row.size) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  index(pc: number) {
    const exact = this.instructions.get(pc);
    if (exact != null) return exact;
    // On byte-oriented machines the visible PC can be in the middle of
    // an operand between fetches. This is a display lookup only.
    const i = this.firstRow(pc);
    const row = this.image.rows[i];
    return row?.kind === 'instruction' && row.address <= pc ? i : -1;
  }

  private sourceLines?: string[];

  // Display the bytes from Memory's existing snapshot. Never read more RAM
  // or present the assembled value as if it were the current machine value.
  memorySource(start: number, data: Uint8Array, space: number, pc: number | null) {
    const { rows, bytes } = this.image;
    const lines = this.sourceLines ??= this.image.source.split('\n');
    const current = pc == null ? -1 : this.index(pc);
    const text: string[] = [];
    const limit = 128;
    const range = (from: number, to: number, offset: number) => {
      const first = this.firstRow(from);
      if (first >= rows.length || rows[first].address >= to) return;
      // Bound the work on 64 KiB dumps, even for a page of single-byte instructions.
      const focus = pc != null && pc >= from && pc < to ? current : first;
      const begin = Math.max(first, focus - limit / 2);
      if (begin > first) text.push('…');
      for (let i = begin; i < rows.length && rows[i].address < to; i++) {
        if (i === begin + limit) { text.push('…'); break; }
        const row = rows[i];
        const addr = Math.max(from, row.address);
        const n = Math.min(to, row.address + row.size) - addr;
        const value = data.subarray(offset + addr - from, offset + addr - from + n);
        const changed = value.some((b, k) => b !== bytes[row.offset + addr - row.address + k]);
        const shown = Array.from(value.subarray(0, 8), b => hex(b)).join(' ') + (n > 8 ? '…' : '');
        const source = lines[row.line - 1].trim();
        const note = changed ? '  [changed]' : n < row.size ? '  [partial]' : '';
        text.push((current === i ? '>> ' : '   ') + displayAddress(this.image, addr) + '  ' +
          shown.padEnd(12) + ' ' + String(row.line).padStart(4) + '  ' + source + note);
      }
    };
    const end = start + data.length;
    range(start, Math.min(space, end), 0);
    if (end > space) range(0, end - space, space - start);
    return text.join('\n') || 'Program outside this window. Go to 0x' + displayAddress(this.image, this.image.address) + '.';
  }

  addresses(lines: Set<number>) {
    return [...lines].flatMap(line => {
      const row = this.lines.get(line);
      return row ? [row.address] : [];
    });
  }
}

// Keep stops attached to unchanged text before and after an edit. A
// replaced instruction cannot silently inherit a previous line's stop.
export function moveBreakpoints(before: string[], after: string[], stops: Set<number>) {
  if (!stops.size) return stops;
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  let end = before.length;
  const delta = after.length - end;
  while (end > start && end + delta > start && before[end - 1] === after[end + delta - 1]) end--;
  const retained = new Set<number>();
  for (const line of stops) {
    if (line <= start) retained.add(line);
    else if (line > end) retained.add(line + delta);
  }
  return retained;
}
