import { setReadoutText } from '../../core/lib/dom_updates';
import { boot1Address } from './boot_patches';

const COLS = 80, ROWS = 25, WIDTH = COLS * 9, HEIGHT = ROWS * 16;
export const VGA_START = 0xb8000;
export const VGA_BYTES = COLS * ROWS * 2;

// CP437 includes graphics in the control range when read from video RAM.
const glyphs = ' ☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼'
  + Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32)).join('') + '⌂'
  + 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»'
  + '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀'
  + 'αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';

const colors = [
  '#000000', '#0000aa', '#00aa00', '#00aaaa', '#aa0000', '#aa00aa', '#aa5500', '#aaaaaa',
  '#555555', '#5555ff', '#55ff55', '#55ffff', '#ff5555', '#ff55ff', '#ffff55', '#ffffff'
];
// Store an entire RGBA pixel with one assignment regardless of host byte order.
const palette = new Uint32Array(Uint8Array.from(colors.flatMap(color =>
  [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)).concat(255))).buffer);

interface VideoMemory {
  memory_read?(address: number, length: number, options: { mapped: boolean }): Uint8Array | Promise<Uint8Array>;
}

export function createVgaDisplay(sim: VideoMemory, canvas: HTMLCanvasElement | null, text: Element) {
  const width = canvas?.width, height = canvas?.height;
  if (canvas) {
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    if (text.id) canvas.setAttribute('aria-describedby', text.id);
  }
  const ctx = canvas?.getContext('2d');
  if (ctx) {
    ctx.fillStyle = colors[0];
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.font = '15px monospace';
  }
  const previous = new Uint8Array(VGA_BYTES);
  let cursor = -1;
  let font: Uint8Array | undefined;
  let image: ImageData | undefined;
  let pixels: Uint32Array;

  // Read the Tseng BIOS's CP437 8×16 character set once. An alternate
  // video BIOS may put it elsewhere, in which case use fixed Unicode cells.
  const ready = Promise.resolve(sim.memory_read?.(boot1Address + 0x4507, 4096, { mapped: true })).then(bytes => {
    if (!ctx || bytes?.length !== 4096 || !bytes.subarray(219 * 16, 220 * 16).every(row => row === 255)
      || !bytes.subarray(32 * 16, 33 * 16).every(row => row === 0)) return;
    font = bytes;
    image = ctx.createImageData(WIDTH, HEIGHT);
    pixels = new Uint32Array(image.data.buffer);
    pixels.fill(palette[0]);
  });

  function updateText() {
    let content = '';
    for (let i = 0; i < VGA_BYTES; i += 2) {
      if (i && i % (COLS * 2) === 0) content += '\n';
      content += glyphs[previous[i]];
    }
    setReadoutText(text, content);
  }
  updateText();

  function drawCell(cell: number, code: number, attr: number) {
    if (!ctx) return;
    const x = (cell % COLS) * 9, y = Math.floor(cell / COLS) * 16;
    const fg = attr & 15, bg = (attr >> 4) & 7;
    const underline = fg === bg ? 15 : fg;
    if (!font) {
      ctx.fillStyle = colors[bg];
      ctx.fillRect(x, y, 9, 16);
      ctx.fillStyle = colors[fg];
      ctx.fillText(glyphs[code], x, y + 13, 9);
      if (cell === cursor) {
        ctx.fillStyle = colors[underline];
        ctx.fillRect(x, y + 14, 9, 2);
      }
      return;
    }
    for (let row = 0; row < 16; row++) {
      const start = (y + row) * WIDTH + x;
      if (cell === cursor && row >= 14) {
        pixels.fill(palette[underline], start, start + 9);
        continue;
      }
      const bits = font[code * 16 + row];
      for (let col = 0; col < 8; col++) pixels[start + col] = palette[bits & (128 >> col) ? fg : bg];
      // VGA duplicates the last column of box drawing characters to join lines.
      pixels[start + 8] = palette[code >= 0xc0 && code <= 0xdf && (bits & 1) ? fg : bg];
    }
  }

  function draw(packet: Uint8Array) {
    if (packet.length < VGA_BYTES) return;
    const page = packet.subarray(0, VGA_BYTES);
    const x = packet[VGA_BYTES], y = packet[VGA_BYTES + 1];
    const old = cursor;
    cursor = x < COLS && y < ROWS && page.some(byte => byte !== 0) ? y * COLS + x : -1;
    let changed = false, textChanged = false;
    for (let i = 0; i < VGA_BYTES; i += 2) {
      const moved = old !== cursor && (i / 2 === old || i / 2 === cursor);
      if (!moved && previous[i] === page[i] && previous[i + 1] === page[i + 1]) continue;
      textChanged ||= previous[i] !== page[i];
      drawCell(i / 2, page[i], page[i + 1]);
      changed = true;
    }
    if (!changed) return;
    previous.set(page);
    if (textChanged) updateText();
    if (image) ctx?.putImageData(image, 0, 0);
  }

  function dispose() {
    if (canvas) {
      canvas.width = width!;
      canvas.height = height!;
      if (text.id) canvas.removeAttribute('aria-describedby');
    }
  }
  return { sim, ready, draw, dispose };
}
