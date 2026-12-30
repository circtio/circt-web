// Build a 256×144 scrolling background in Game Boy tile format. The browser
// prepares the cartridge once. Only the guest writes VRAM and LCD registers.
function skyline() {
  const pixels = new Uint8Array(256 * 144);
  const fill = (x: number, y: number, w: number, h: number, shade: number) => {
    for (let row = y; row < y + h; row++) pixels.fill(shade, row * 256 + x, row * 256 + x + w);
  };

  fill(0, 0, 256, 40, 2);
  fill(0, 40, 256, 24, 1);
  for (let i = 0; i < 39; i++) {
    const x = 2 + i * 79 % 251, y = 5 + i * 23 % 31;
    fill(x, y, 1, 1, 0);
    if (i % 7 === 0) {
      fill(x - 1, y, 3, 1, 0);
      fill(x, y - 1, 1, 3, 0);
    }
  }
  for (let dy = -20; dy <= 20; dy++) {
    const radius = Math.round(Math.sqrt(400 - dy * dy));
    fill(104 - radius, 35 + dy, 2 * radius + 1, 1, 0);
  }
  // Distant towers, a dark waterfront and lit windows.
  for (let i = 0; i < 32; i++) {
    const y = 53 + (i * 7 + 13) % 23;
    fill(i * 8, y, 8, 96 - y, 2);
  }
  const roofs = [72, 48, 64, 80, 56, 72, 88, 80, 72, 48, 64, 88, 64, 56, 80, 88];
  roofs.forEach((y, i) => {
    const x = i * 16;
    fill(x, y, 14, 104 - y, 3);
    if (y <= 56) {
      fill(x + 3, y - 4, 8, 4, 3);
      fill(x + 6, y - 13, 1, 10, 3);
      fill(x + 6, y - 14, 1, 1, 0);
    }
    for (let row = y + 2; row < 100; row += 4) {
      for (let col = 2; col < 14; col += 4) {
        if ((row + i + col) % 3) fill(x + col, row, 2, 2, (i + (row >> 2)) & 1);
      }
    }
  });
  fill(0, 102, 256, 3, 3);
  for (let y = 105; y < 144; y++) {
    const dy = y - 105;
    const ripple = (dy * 11 % 7) - 3;
    for (let x = 0; x < 256; x++) {
      const source = pixels[(101 - dy) * 256 + ((x + ripple) & 255)];
      pixels[y * 256 + x] = dy % 3 === 0 ? 2 : source;
    }
  }

  const tiles = new Map<string, number>();
  const bytes: number[] = [], map: number[] = [];
  for (let y = 0; y < 144; y += 8) {
    for (let x = 0; x < 256; x += 8) {
      const tile = new Uint8Array(16);
      for (let j = 0; j < 8; j++) {
        for (let k = 0; k < 8; k++) {
          const shade = pixels[(y + j) * 256 + x + k];
          tile[2 * j] |= (shade & 1) << (7 - k);
          tile[2 * j + 1] |= (shade >> 1) << (7 - k);
        }
      }
      const key = tile.join(',');
      if (!tiles.has(key)) {
        tiles.set(key, tiles.size);
        bytes.push(...tile);
      }
      map.push(tiles.get(key)!);
    }
  }
  if (tiles.size > 256) throw new Error(`LCD demo uses ${tiles.size} tiles, exceeding the 256-tile bank`);
  return { bytes, map };
}

export function homebrewBoot() {
  const boot = new Uint8Array(256);
  // Minimal boot firmware for the demo and local homebrew. Set up the
  // stack and jump through the boot-disable register to cartridge $0100.
  boot.set([0x31, 0xfe, 0xff, 0x01, 0x13, 0, 0x11, 0xd8, 0, 0x21, 0x4d, 1, 0xc3, 0xfc, 0]);
  boot.set([0x3e, 1, 0xe0, 0x50], 0xfc);
  return boot;
}

export function lcdProgram(ir: string) {
  const boot = homebrewBoot(), cartridge = new Uint8Array(32768);
  cartridge.set([0xc3, 0x50, 1], 0x100);
  const { bytes, map } = skyline();
  cartridge.set(bytes, 0x200);
  cartridge.set(map, 0x1200);
  const program = [0xaf, 0xe0, 0x40]; // Turn off the LCD while loading VRAM
  const copy = (from: number, to: number, length: number) => program.push(
    0x21, from & 255, from >> 8, 0x11, to & 255, to >> 8, 0x01, length & 255, length >> 8,
    0x2a, 0x12, 0x13, 0x0b, 0x78, 0xb1, 0x20, 0xf8 // *DE++ = *HL++ until BC is zero
  );
  copy(0x200, 0x8000, bytes.length);
  copy(0x1200, 0x9800, map.length);
  program.push(0x3e, 0xe4, 0xe0, 0x47, 0x3e, 0x91, 0xe0, 0x40, 0x3e, 0x20, 0xe0, 0);
  const loop = program.length;
  program.push(
    0xf0, 0x44, 0xfe, 144, 0x38, 0xfa, // Wait for VBlank (LY >= 144)
    0xf0, 0, 0xe6, 1,                // Read Right (active low)
    0x3e, 0xe4, 0x20, 2, 0x3e, 0x1b, // Choose normal or inverted palette
    0xe0, 0x47,                       // Write BGP
    0xf0, 0x43, 0x3c, 0xe0, 0x43,    // Advance the scroll register by one pixel
    0xf0, 0x44, 0xfe, 144, 0x30, 0xfa  // Wait for the next visible frame
  );
  program.push(0x18, (loop - program.length - 2) & 255);
  cartridge.set(program, 0x150);
  return { boot, cartridge, ir, checkpoints: null, demo: true };
}
