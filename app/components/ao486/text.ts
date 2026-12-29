// The AO486 runner packs eight 80×25 pages back to back. Each cell is a
// character byte followed by its color attribute. Cursor pairs live in the BDA.
const WIDTH = 80, HEIGHT = 25;
const STRIDE = WIDTH * 2;
const PAGE = HEIGHT * STRIDE;
const ACTIVE = 0x462;

function pageBase(page: number) {
  return 0xb8000 + (page & 7) * PAGE;
}

function clear(ram: Uint8Array, base: number, length: number) {
  for (let i = base; i < base + length; i += 2) {
    ram[i] = 32;
    ram[i + 1] = 7;
  }
}

function clearPage(ram: Uint8Array, page: number) {
  clear(ram, pageBase(page), PAGE);
  ram[0x450 + 2 * page] = ram[0x451 + 2 * page] = 0;
}

export function videoBios(ram: Uint8Array, ax: number, bx: number, cx: number, dx: number, bp: number, es: number) {
  const fn = ax >> 8, al = ax & 255;
  const page = (bx >> 8) & 7;
  const base = pageBase(page), cursor = 0x450 + 2 * page;
  let col = ram[cursor], row = ram[cursor + 1];
  const setCursor = () => {
    ram[cursor] = Math.min(col, WIDTH - 1);
    ram[cursor + 1] = Math.min(row, HEIGHT - 1);
  };
  const advance = () => {
    if (col >= WIDTH) { col = 0; row++; }
    if (row >= HEIGHT) {
      ram.copyWithin(base, base + STRIDE, base + PAGE);
      clear(ram, base + PAGE - STRIDE, STRIDE);
      row = HEIGHT - 1;
    }
  };
  const put = (ch: number, attr: number) => {
    if (row < HEIGHT && col < WIDTH) {
      const pos = base + STRIDE * row + 2 * col;
      ram[pos] = ch;
      ram[pos + 1] = attr;
    }
    col++;
    advance();
  };
  switch (fn) {
    case 0:
      ram.set([al, WIDTH, 0], 0x449);
      ram[ACTIVE] = 0;
      for (let i = 0; i < 8; i++) clearPage(ram, i);
      break;
    case 2:
      row = dx >> 8;
      col = dx & 255;
      setCursor();
      break;
    case 3:
      cx = 0x0607;
      dx = (row << 8) | col;
      break;
    case 5: ram[ACTIVE] = al & 7; break;
    case 6:
    case 7:
      if (!al) clearPage(ram, ram[ACTIVE] & 7);
      break;
    case 8:
    case 9:
    case 10: {
      const pos = base + row * STRIDE + col * 2;
      const valid = row < HEIGHT && col < WIDTH;
      const ch = valid ? ram[pos] : 32;
      const attr = valid ? ram[pos + 1] : 7;
      if (fn === 8) ax = (attr << 8) | ch;
      else for (let i = 0; i < cx; i++) put(al || ch, fn === 9 ? bx & 255 : attr);
      break;
    }
    case 0x0e:
      if (al === 13) col = 0;
      else if (al === 10) { row++; advance(); }
      else if (al === 8) col = Math.max(0, col - 1);
      else put(al, 7);
      setCursor();
      break;
    case 0x0f:
      ax = (WIDTH << 8) | 3;
      bx = ((ram[ACTIVE] & 7) << 8) | (bx & 255);
      break;
    case 0x13: {
      row = Math.min(dx >> 8, HEIGHT - 1);
      col = Math.min(dx & 255, WIDTH - 1);
      let src = (es << 4) + bp;
      for (let i = 0; i < cx; i++) {
        const ch = ram[src++] ?? 32;
        const attr = al & 2 ? ram[src++] : undefined;
        put(ch, attr ?? (bx & 255));
      }
      if (al & 1) setCursor();
      break;
    }
  }
  return { ax, bx, cx, dx };
}
