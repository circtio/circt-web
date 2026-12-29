import type { RunnerPresetModel } from '../../../types/models';
import { apple2TextLineAddress } from '../../sim/services/machine_io';
import { demos, linkedDemo } from './catalog';

declare const __CIRCT_MEDIA_FALLBACKS__: readonly string[];
const missingMedia = typeof __CIRCT_MEDIA_FALLBACKS__ === 'undefined' ? [] : __CIRCT_MEDIA_FALLBACKS__;

// Keep stock programs in complete distributions. In a build without optional
// media, boot a small standalone program on the same simulated board.
export function demoPreset(preset: RunnerPresetModel, search: string, missing = missingMedia): RunnerPresetModel {
  const demo = linkedDemo(search, preset.id) ??
    (missing.includes(preset.id) && demos.find(d => d.runner === preset.id));
  if (!demo) return preset;
  const text = demo.id === 'keyboard' || demo.id === 'cycles';
  // This existing CPU8 image starts with a jump to its entry point at $0400.
  const fractal = { path: './assets/fixtures/cpu/software/mandelbrot_80x24.bin', space: 'main', offset: 0, startPc: 0 };
  return {
    ...preset, demo: demo.id,
    ...(demo.id === 'mandelbrot' ? { defaultBin: fractal } : {}),
    // The demo program supplies its own reset vector and never calls monitor ROM.
    ...(preset.id === 'apple2' ? { romPath: undefined } : {}),
    defaults: text ? { ...preset.defaults, displayHires: false, displayColor: false } : preset.defaults
  };
}

function textImage(keyboard: boolean) {
  const bytes = new Uint8Array(0x800);
  const line = (row: number, text: string) => {
    const offset = apple2TextLineAddress(row);
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i) | 128;
  };
  line(1, keyboard ? '  APPLE II   /   KEYBOARD ECHO' : '  MOS 6502   /   ASCII COUNTER');
  line(2, '  ------------------------------------');
  line(3, keyboard ? '  Keyboard buffer at $0600' : '  Screen row at $0600');
  line(7, keyboard ? '  Focus this screen and type.' : '  The CPU writes one letter at a time.');
  line(11, '  ------------------------------------');
  line(13, keyboard ? '  $C000   Read the keyboard latch' : '  INX    Advance the column');
  line(14, keyboard ? '  $C010   Clear the key strobe' : '  INY    Advance the character');
  // Apple II text rows are interleaved. $0600 is row 4, $0628 is row 12.
  const row = apple2TextLineAddress(4);
  const code = keyboard ? [
    0x2c, 0x51, 0xc0,                // BIT $C051 selects text mode
    0xa2, 0,                         // LDX #0
    0xad, 0, 0xc0, 0x10, 0xfb,       // LDA $C000 / BPL wait
    0x9d, row & 255, row >> 8,       // STA row,X
    0x2c, 0x10, 0xc0,                // BIT $C010
    0xe8, 0xe0, 40, 0xd0, 0xf0,      // INX / CPX #40 / BNE wait
    0x4c, 0, 2
  ] : [
    0xa2, 0, 0xa0, 0x41,             // LDX #0 / LDY #'A'
    0x98, 0x9d, row & 255, row >> 8, // TYA / STA row,X
    0xc8, 0xc0, 0x5b, 0xd0, 2, 0xa0, 0x41, // wrap after Z
    0xe8, 0xe0, 40, 0xd0, 2, 0xa2, 0,     // wrap after column 39
    // Give each new character time on screen. Count down in zero page
    // with X as an outer counter, then restore the current column.
    0x86, 0, 0xa2, 8, 0xc6, 1, 0xd0, 0xfc, 0xca, 0xd0, 0xf9, 0xa6, 0,
    0x4c, 4, 2
  ];
  bytes.set(code, 0x200);
  return { bytes, startPc: 0x200 };
}

// A page-one Apple II high-resolution program. The lower half is animated
// entirely by 6502 stores. Pausing the board also freezes the scene in RAM.
function rasterImage() {
  const startPc = 0x4000;
  const bytes = new Uint8Array(0x8000);
  const row = (y: number) => 0x2000 + (y & 7) * 1024 + ((y >> 3) & 7) * 128 + Math.floor(y / 64) * 40;
  const pixel = (x: number, y: number, palette = 1) => {
    if (x < 0 || x >= 280 || y < 0 || y >= 192) return;
    bytes[row(y) + Math.floor(x / 7)] |= (palette << 7) | (1 << (x % 7));
  };
  for (let i = 0; i < 92; i++) {
    const x = (59 * i + i * i * 7) % 280, y = (i * 29 + 13) % 84;
    if ((x - 140) ** 2 + (y - 74) ** 2 < 54 ** 2) continue;
    pixel(x, y);
    if (i % 8 === 0) {
      pixel(x - 1, y); pixel(x + 1, y);
      pixel(x, y - 1); pixel(x, y + 1);
    }
  }
  const peaks = [72, 88, 65, 86, 93, 82, 101, 108, 94, 84, 92, 74, 60, 82, 71];
  for (let x = 0; x < 280; x++) {
    const i = Math.floor(x / 20), f = x % 20;
    const ridge = Math.floor(peaks[i] + (peaks[i + 1] - peaks[i]) * f / 20);
    for (let y = 22; y < ridge; y++) {
      if ((x - 140) ** 2 + (y - 74) ** 2 > 52 ** 2) continue;
      if (y > 54 && (y % 9) < 1 + Math.floor((y - 54) / 12)) continue;
      if ((x & 1) === Number(y >= 58)) pixel(x, y, Number(y < 58));
    }
    pixel(x, ridge);
    if (peaks[i] > peaks[i + 1] && x % 2 === 1) {
      for (let y = ridge + 1; y < 116; y++) {
        if ((x + y) % 7 < 2 && y < ridge + f * 1.5) pixel(x, y);
      }
    }
    if (x % 2) pixel(x, 116, 0);
    for (let y = 119; y < 192; y++) {
      const pitch = (y - 106) * 0.72;
      if (Math.abs(x - 140 - Math.round((x - 140) / pitch) * pitch) < 0.54) pixel(x, y);
    }
  }

  // Keep an unlit copy of the grid at $6000. Each frame restores the old
  // horizontal lines, then lights a set of rows farther down the screen.
  // The board's soft switches select graphics, full screen, page one and
  // high resolution. The actual video address generator now scans this page.
  const program = [0x50, 0x52, 0x54, 0x57].flatMap(low => [0x2c, low, 0xc0]);
  program.push(0xa9, 0xff, 0x85, 0xfd); // LDA #$FF / STA $FD (line palette)
  const loop = program.length;
  const lines = (frame: number) => Array.from({ length: 6 }, (_, i) =>
    119 + Math.floor((i + frame / 8) ** 2 * 2));
  for (let frame = 0; frame < 8; frame++) {
    program.push(
      0xad, 0, 0xc0, 0x10, 9,          // LDA $C000 / BPL draw
      0xa5, 0xfd, 0x49, 0x80, 0x85, 0xfd, // toggle the high bit in the line palette
      0x2c, 0x10, 0xc0,                // acknowledge the keyboard strobe
      0xa2, 39                         // LDX #39
    );
    const column = program.length;
    for (const y of lines((frame + 7) % 8)) {
      const a = row(y);
      program.push(0xbd, a & 255, (a >> 8) + 0x40, 0x9d, a & 255, a >> 8); // LDA copy,X / STA row,X
    }
    program.push(0xa5, 0xfd); // LDA $FD
    for (const y of lines(frame)) {
      const a = row(y);
      program.push(0x9d, a & 255, a >> 8);
    }
    program.push(0xca, 0x10, (column - program.length - 3) & 255); // DEX / BPL column
    program.push(0xa2, 5, 0xa0, 0, 0x88, 0xd0, 0xfd, 0xca, 0xd0, 0xf8); // delay
  }
  program.push(0x4c, loop, startPc >> 8);
  bytes.set(program, startPc);
  bytes.copyWithin(0x6000, 0x2000, 0x4000);
  return { bytes, startPc };
}

export function demoImage(id?: string) {
  if (id === 'cycles' || id === 'keyboard') return textImage(id === 'keyboard');
  if (id === 'video') return rasterImage();
  return null;
}
