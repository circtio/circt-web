import assert from 'node:assert/strict';
import test from 'node:test';
import { createApple2VisualController } from '../../../app/components/apple2/controllers/visual_controller';

function display() {
  const font = new Uint8Array(4096);
  font.fill(255, 219 * 16, 220 * 16); // solid block
  font[65 * 16] = 0x81;
  font[196 * 16 + 7] = 255;
  const frame = new Uint8Array(4002);
  const samples: [number, number][] = [];
  let reads = 0, paints = 0;
  let pixels = new Uint8ClampedArray();
  const fills: unknown[][] = [], letters: unknown[][] = [];
  const ctx = {
    fillStyle: '',
    fillRect(...args: number[]) { fills.push([this.fillStyle, ...args]); },
    fillText(...args: unknown[]) { letters.push([this.fillStyle, ...args]); },
    createImageData(w: number, h: number) { return { data: new Uint8ClampedArray(4 * w * h) }; },
    putImageData(image: { data: Uint8ClampedArray<ArrayBuffer> }) { pixels = image.data; paints++; }
  };
  const canvas = { width: 280, height: 192, getContext: () => ctx };
  const screen = { textContent: 'previous' };
  const state = { apple2: { ioConfig: { display: { mode: 'vga_text' } } } };
  const sim = {
    generation: 0,
    async memory_read(...args: unknown[]) {
      assert.deepEqual(args, [0xc4507, 4096, { mapped: true }]);
      reads++;
      return font;
    },
    async readScreen(...args: unknown[]) {
      assert.deepEqual(args, [0xb8000, 4000, true]);
      return frame;
    }
  };
  const runtime = {
    sim,
    overview: { screenBytes(address: number, page: Uint8Array) { samples.push([address, page.length]); } }
  };
  const { refreshApple2Screen: refresh } = createApple2VisualController({
    dom: { apple2TextScreen: screen, apple2HiresCanvas: canvas }, state, runtime,
    isApple2UiEnabled: () => true, updateIoToggleUi() {}, renderApple2DebugRows() {},
    apple2HiresLineAddress: () => 0
  });
  const pixel = (x: number, y: number) => {
    const start = (720 * y + x) * 4;
    return Array.from(pixels.subarray(start, start + 4));
  };
  return { refresh, canvas, screen, state, sim, frame, font, samples, fills, letters, pixel,
    get reads() { return reads; }, get paints() { return paints; } };
}

test('VGA starts black and separates the visible page from the worker cursor', async () => {
  const vga = display();
  const initial = vga.refresh();
  assert.deepEqual([vga.canvas.width, vga.canvas.height], [720, 400]);
  assert.deepEqual(vga.fills, [['#000000', 0, 0, 720, 400]]);
  assert.equal(vga.screen.textContent.trim(), '');
  await initial;
  assert.equal(vga.paints, 0);
  assert.deepEqual(vga.samples, [[0xb8000, 4000]]);
  vga.frame.set([65, 0x9e, 196, 0x07, 219, 0x0c, 1, 7, 127, 7, 130, 7, 224, 7]);
  vga.frame.set([79, 24], 4000);
  await vga.refresh();
  const rows = vga.screen.textContent.split('\n');
  assert.equal(rows.length, 25);
  assert.ok(rows.every(row => row.length === 80));
  assert.ok(rows[0].startsWith('A─█☺⌂éα'));
  assert.deepEqual(vga.pixel(0, 0), [255, 255, 85, 255]);
  assert.deepEqual(vga.pixel(7, 0), [255, 255, 85, 255]);
  assert.deepEqual(vga.pixel(8, 0), [0, 0, 170, 255]); // bit 7 is blink, not a bright background
  assert.deepEqual(vga.pixel(17, 7), [170, 170, 170, 255]); // connected line
  assert.deepEqual(vga.pixel(26, 15), [255, 85, 85, 255]);
  assert.deepEqual(vga.pixel(719, 399), [255, 255, 255, 255]);
  await vga.refresh();
  assert.equal(vga.paints, 1);
  assert.equal(vga.reads, 1);
  vga.frame.set([0, 0], 4000);
  await vga.refresh();
  assert.deepEqual(vga.pixel(719, 399), [0, 0, 0, 255]);
  assert.deepEqual(vga.pixel(0, 399), [0, 0, 0, 255]);
  assert.deepEqual(vga.pixel(0, 14), [255, 255, 85, 255]);
  vga.frame[4000] = 80;
  await vga.refresh();
  assert.deepEqual(vga.pixel(0, 14), [0, 0, 170, 255]);
});

test('VGA falls back to fixed-width CP437 cells with an unrecognized video BIOS', async () => {
  const vga = display();
  vga.font.fill(0);
  vga.frame.set([0x82, 0x3b], 2 * (80 + 2));
  await vga.refresh();
  assert.deepEqual(vga.fills.at(-1), ['#00aaaa', 18, 16, 9, 16]);
  assert.deepEqual(vga.letters.at(-1), ['#55ffff', 'é', 18, 29, 9]);
});

test('a reset drops stale VGA reads and switching runners restores the Apple II canvas', async () => {
  const vga = display();
  vga.frame.set([65, 7]);
  const loading = vga.refresh();
  vga.sim.generation++;
  await loading;
  assert.equal(vga.samples.length, 0);
  assert.equal(vga.paints, 0);
  await vga.refresh();
  assert.equal(vga.paints, 1);
  vga.state.apple2.ioConfig.display.mode = 'apple2';
  vga.sim.readScreen = async () => Uint8Array.of(0xc2);
  await vga.refresh();
  assert.deepEqual([vga.canvas.width, vga.canvas.height], [280, 192]);
  assert.equal(vga.screen.textContent[0], 'B');
});
