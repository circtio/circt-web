export const base = 0x0800, rows = 24, columns = 80;
export const displays = [
  { row: 0, column: 0, glyph: '#' },
  { row: 10, column: 10, glyph: 'X' }
];

export function cell(row: number, column: number) {
  return row * columns + column;
}

// The two handwritten CPU8 display examples share this instruction stream.
// Moving the glyph only changes the two LDI immediates for the pointer.
export function displayProgram(address: number, glyph: string) {
  return Uint8Array.of(
    0xa0, address >> 8, 0x2e,       // Save pointer high at $0E
    0xa0, address & 0xff, 0x2f,      // Save pointer low at $0F
    0xa0, glyph.charCodeAt(0),       // Load ACC
    0x20, 0x0e, 0x0f, 0xf0          // Store through the pointer and halt
  );
}
