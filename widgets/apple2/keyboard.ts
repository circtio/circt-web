/** Set 2 make codes. Only the serial stimulus is supplied by the widget.
 * The Apple II keyboard controller translates it to an ASCII byte. */
export const keys = [
  { label: 'A', scan: 0x1c }, { label: 'B', scan: 0x32 }, { label: '2', scan: 0x1e }
];

export function frame(scan: number) {
  const bits = Array.from({ length: 8 }, (_, i) => (scan >> i) & 1);
  return [0, ...bits, bits.reduce((parity, bit) => parity ^ bit, 1), 1];
}

// Two stores are enough to observe the strobe disappear. Poll bit 7 first
// so the code works independently of the phase of the keyboard clock.
export const keyboardProgram = Uint8Array.of(
  0xad, 0x00, 0xc0, // $0200 LDA $C000
  0x10, 0xfb,       // $0203 BPL $0200
  0x8d, 0x00, 0x04, // $0205 STA $0400
  0x2c, 0x10, 0xc0, // $0208 BIT $C010
  0xad, 0x00, 0xc0, // $020B LDA $C000
  0x8d, 0x01, 0x04, // $020E STA $0401
  0x4c, 0x11, 0x02  // $0211 JMP $0211
);
