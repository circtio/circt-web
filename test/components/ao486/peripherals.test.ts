import assert from 'node:assert/strict';
import test from 'node:test';
import { board, input, out, word } from './cpu_fixture';

// Drive the CPU-only BIOS ports with guest OUT instructions and read the
// results back with IN. Each result block starts at a separate RAM address.
function int13(ax: number, cx = 1, dx = 0, dest = 0x900) {
  return [
    ...out(0xed0, ax, 2), ...out(0xed2, 0x100, 2), ...out(0xed4, cx, 2),
    ...out(0xed6, dx, 2), ...out(0xed8, (dest - 0x100) >> 4, 2), ...out(0xeda, 0)
  ];
}

function diskResult(dest: number) {
  return [0xedc, 0xf10, 0xf12, 0xf14, 0xf16].flatMap((port, i) => input(port, dest + i * 2, i === 4 ? 1 : 2));
}

function key(fn: number, dest: number) {
  return [...out(0xef9, fn), ...out(0xefa, 0), ...input(0xefc, dest, 2), ...input(0xefe, dest + 2)];
}

test('INT 13h reports one floppy and copies a cross-cylinder read to ES:BX', t => {
  const disk = new Uint8Array(1474560);
  disk.fill(0xab, 35 * 512, 36 * 512);
  disk.fill(0xcd, 36 * 512, 37 * 512);
  const { run, pc, counter } = board(t, disk);
  assert.equal(counter('floppy_last_lba'), 0xffffffff);
  run([...int13(0x0800), ...diskResult(0x600), ...int13(0x0202, 18, 0x180), ...diskResult(0x610)]);
  assert.deepEqual([...pc.read(0x600, 9)], [0, 0, ...word(0x400), ...word(0x4f12), ...word(0x101), 0]);
  assert.deepEqual([...pc.read(0x610, 9)], [2, 0, ...word(0x100), ...word(0x101), ...word(0x80), 0]);
  assert.deepEqual(pc.read(0x900, 1024), disk.slice(35 * 512, 37 * 512));
  assert.deepEqual([...pc.read(0x441, 8)], [0, 0x20, 0, 0, 1, 0, 1, 2]);
  assert.equal(pc.ram[0x494], 1);
  assert.equal(counter('floppy_last_lba'), 36);
  assert.equal(counter('floppy_sectors_read'), 2);
});

test('floppy errors set carry, preserve the image, and clear on INT 13h reset', t => {
  const { pc, run, counter } = board(t);
  pc.ram[0x900] = 0x41;
  const errors = [[0x0200, 1, 0], [0x0201, 0, 0], [0x0201, 19, 0], [0x0201, 1, 0x200]];
  const functions = [0x0301, 0x0100, 0x1600, 0, 0x0100];
  run([
    ...errors.flatMap(([ax, cx, dx], i) => [
      ...int13(ax, cx, dx), ...input(0xf16, 0x600 + i),
      0xa0, ...word(0x441), 0xa2, ...word(0x604 + i)
    ]),
    ...functions.flatMap((ax, i) => [...int13(ax), ...input(0xedc, 0x610 + i * 2, 2), ...input(0xf16, 0x620 + i)])
  ], 12_000);
  assert.deepEqual([...pc.read(0x600, 8)], Array(8).fill(1));
  assert.deepEqual([...pc.read(0x610, 10)], [0, 3, 0, 3, 0, 6, 0, 0, 0, 0]);
  assert.deepEqual([...pc.read(0x620, 5)], [1, 1, 1, 0, 0]);
  assert.equal(pc.media.disk[0], 0);
  assert.equal(counter('floppy_sectors_written') + counter('floppy_sectors_read'), 0);
});

test('INT 13h cannot overwrite either mapped ROM when a transfer straddles its boundary', t => {
  const disk = new Uint8Array(1474560).fill(0x72, 0, 512);
  const { pc, run } = board(t, disk);
  const bases = [0xc0000, 0xf0000];
  const rom = bases.map(base => pc.read(base, 256));
  run(bases.flatMap(base => int13(0x0201, 1, 0, base - 256)));
  bases.forEach((base, i) => {
    assert.equal(pc.ram[base - 1], 0x72);
    assert.deepEqual(pc.read(base, 256), rom[i]);
  });
});

test('FDC DMA respects mask, page, count and IRQ6 in-service state', t => {
  const disk = new Uint8Array(1474560).fill(0x56, 512, 1536);
  const { pc, run, counter } = board(t, disk);
  // IRQ6 counts interrupts but defers EOI to the main program.
  pc.write(14 * 4, Uint8Array.of(...word(0x1800), 0, 0));
  pc.write(0x1800, Uint8Array.of(0xfe, 6, ...word(0x600), 0xcf));
  const read = [0xe6, 0, 0, 0, 2, 2, 3, 0x1b, 0xff].flatMap(byte => out(0x3f5, byte));
  run([
    0xbc, ...word(0x7c00), ...out(0x21, 0xb8), 0xfb, ...out(0x3f2, 0x1c), ...input(0x3f7, 0x601),
    ...out(0x0c, 0), ...out(4, 0x34), ...out(4, 0x12), ...out(5, 0xff), ...out(5, 1), ...out(0x81, 2),
    ...read, ...input(0x20, 0x602), 0xa0, ...word(0x600), 0xa2, ...word(0x603),
    ...out(0x20, 0x20), ...out(0x0a, 2), ...read, ...input(0x3f4, 0x604),
    ...Array.from({ length: 7 }, (_, i) => input(0x3f5, 0x605 + i)).flat(), ...input(0x3f4, 0x60c)
  ], 8192);
  assert.deepEqual([...pc.read(0x600, 5)], [2, 0x80, 0x40, 1, 0xd0]);
  assert.deepEqual([...pc.read(0x605, 8)], [0x20, 0, 0, 0, 0, 3, 2, 0x80]);
  assert.equal(pc.ram[0x21234], 0x56);
  assert.equal(pc.ram[0x21434], 0);
  assert.equal(counter('floppy_sectors_read'), 1);
  assert.equal(counter('floppy_last_lba'), 1);
});

test('PIT reloads low/high bytes, prioritizes IRQ0, and leaves BIOS ticks to the ISR', t => {
  const { pc, sim, run } = board(t);
  // Hold interrupts disabled so the pending FDC and PIT requests remain visible.
  run([
    ...input(0x21, 0x600), ...out(0x21, 0xb8), ...out(0x3f2, 4), ...input(0x20, 0x601),
    ...out(0x43, 0x36), ...out(0x40, 2), ...out(0x40, 0), ...input(0x20, 0x602)
  ]);
  assert.deepEqual([...pc.read(0x600, 3)], [0xff, 0x40, 0x41]);
  assert.equal(sim.peek('interrupt_do'), 1);
  assert.equal(sim.peek('interrupt_vector'), 8);
  assert.deepEqual([...pc.read(0x46c, 4)], [0, 0, 0, 0]);
});

test('INT 16h and the keyboard controller share one queue without double delivery', t => {
  const { pc, run, counter } = board(t);
  for (const byte of [0xff, 65, 97, 33, 10, 8, 27]) pc.enqueue(byte);
  run([
    ...input(0x64, 0x600), ...key(1, 0x601), ...input(0x60, 0x604),
    ...[0x10, 0x11, 0, 0, 0, 0, 0].flatMap((fn, i) => key(fn, 0x605 + i * 3)),
    ...input(0x64, 0x61a), ...input(0x20, 0x61b)
  ], 8192);
  assert.equal(counter('keyboard_count'), 6);
  assert.deepEqual([...pc.read(0x600, 5)], [0x19, 65, 0x1e, 1, 0x1e]);
  assert.deepEqual([...pc.read(0x605, 21)], [
    97, 0x1e, 1, 33, 2, 1, 33, 2, 1, 13, 0x1c, 1, 8, 0x0e, 1, 27, 1, 1, 0, 0, 0
  ]);
  assert.deepEqual([...pc.read(0x61a, 2)], [0x18, 0]);
});

function startupDisk() {
  const disk = new Uint8Array(1440 * 1024);
  disk.set([0, 2, 1, 1, 0, 2, 224, 0, 64, 11, 240, 9, 0], 11);
  for (const [i, name] of ['CONFIG  SYS', 'COMMAND COM'].entries()) {
    const root = 19 * 512 + 32 * i;
    disk.set(new TextEncoder().encode(name), root);
    disk[root + 26] = i + 2; // First data sectors, LBA 33 and 34.
    disk[root + 29] = 2; // One sector.
  }
  return disk;
}

// Spin on a byte of guest RAM until input has been enqueued between batches.
const waitForInput = [0x80, 0x3e, ...word(0x780), 1, 0x75, 0xf9];

test('the CPU board supplies exactly one Backspace on the first keyboard poll after CONFIG.SYS', t => {
  const { pc, load, counter } = board(t, startupDisk());
  load([
    ...key(1, 0x600), ...int13(0x0201, 16, 0x100), ...key(2, 0x603),
    ...[1, 0x11, 0, 1].flatMap((fn, i) => key(fn, 0x606 + i * 3)), ...waitForInput,
    ...[0, 1, 2, 3].flatMap(i => key(0, 0x620 + i * 3))
  ]);
  pc.run(4096);
  assert.deepEqual([...pc.read(0x600, 6)], [0, 0, 0, 0, 0, 1]);
  assert.deepEqual([...pc.read(0x606, 12)], [8, 14, 1, 8, 14, 1, 8, 14, 1, 0, 0, 0]);
  assert.equal(counter('floppy_boot_file'), 3);
  assert.equal(counter('startup_key_sent'), 1);
  assert.equal(counter('keyboard_count'), 1);
  const keys = [86, 69, 82, 13];
  for (const byte of keys) pc.enqueue(byte);
  pc.ram[0x780] = 1;
  pc.run(4096);
  assert.equal(pc.ram[0x7000], 0x5a);
  assert.deepEqual(keys.map((_, i) => pc.ram[0x620 + i * 3]), keys);
});

test('the CPU startup key respects manual input, explicit opt-out and the start of COMMAND.COM', t => {
  for (const mode of ['typed', 'off', 'shell']) {
    const { pc, run, counter } = board(t, startupDisk(), mode !== 'off');
    if (mode === 'typed') pc.enqueue(65);
    run([
      ...int13(0x0201, 16, 0x100),
      ...(mode === 'typed' ? [...key(1, 0x600), ...key(0, 0x603)] : []),
      ...(mode === 'shell' ? int13(0x0201, 17, 0x100) : []),
      ...key(0x11, 0x606)
    ]);
    if (mode === 'typed') assert.deepEqual([...pc.read(0x600, 6)], [65, 0x1e, 1, 65, 0x1e, 1]);
    assert.deepEqual([...pc.read(0x606, 3)], [0, 0, 0]);
    assert.equal(counter('keyboard_count'), Number(mode === 'typed'));
    assert.equal(counter('startup_key_sent'), 0);
  }
});

test('a full keyboard queue rejects overflow and reuses consumed slots in order', { timeout: 20_000 }, t => {
  const { pc, load, counter } = board(t);
  pc.enqueue(0xff);
  for (let i = 0; i < 1024; i++) pc.enqueue(65);
  pc.enqueue(66);
  assert.equal(counter('keyboard_count'), 1024);
  load([
    ...input(0x60, 0x600), ...waitForInput,
    0xbf, ...word(0x8000), 0xb9, ...word(1024), 0xba, ...word(0x60),
    0xec, 0xaa, 0xe2, 0xfc, // IN AL,DX / STOSB / LOOP
    ...input(0x64, 0x601)
  ]);
  pc.run(512);
  assert.equal(pc.ram[0x600], 0x1e);
  pc.enqueue(66);
  assert.equal(counter('keyboard_count'), 1025);
  pc.ram[0x780] = 1;
  for (let i = 0; i < 20 && !pc.ram[0x7000]; i++) pc.run(8192);
  assert.equal(pc.ram[0x7000], 0x5a);
  assert.ok(pc.read(0x8000, 1023).every(scan => scan === 0x1e));
  assert.equal(pc.ram[0x83ff], 0x30);
  assert.equal(pc.ram[0x601], 0x18);
});

test('INT 1Ah preserves unsigned ticks, clears midnight and exposes BCD time through CMOS', t => {
  const { pc, run } = board(t);
  const clock = (fn: number) => [...out(0xf01, fn), ...out(0xf06, 0)];
  run([
    ...out(0xf02, 0xfedc, 2), ...out(0xf04, 0x3210, 2), ...clock(1),
    0xc6, 6, ...word(0x470), 1, ...clock(0),
    ...input(0xf08, 0x600, 2), ...input(0xf0a, 0x602, 2), ...input(0xf0c, 0x604, 2),
    ...out(0x70, 0x2384, 2), ...out(0x70, 0x5902, 2), ...clock(2),
    ...input(0xf0a, 0x606, 2), ...input(0x70, 0x608, 2),
    0xba, ...word(0x500), 0x66, 0xed, 0x66, 0xa3, ...word(0x60a) // IN EAX,DX / store DWORD
  ]);
  assert.deepEqual([...pc.read(0x46c, 5)], [0x10, 0x32, 0xdc, 0xfe, 0]);
  assert.deepEqual([...pc.read(0x600, 6)], [1, 0, 0xdc, 0xfe, 0x10, 0x32]);
  assert.deepEqual([...pc.read(0x606, 4)], [0x59, 0x23, 2, 0x59]);
  assert.deepEqual([...pc.read(0x60a, 4)], [255, 255, 255, 255]);
});

test('INT 10h handles teletype scrolling, multiple pages and interleaved attributes', t => {
  const { pc, run } = board(t);
  const video = (ax: number, bx = 0, cx = 0, dx = 0) => [
    ...out(0xee0, ax, 2), ...out(0xee2, bx, 2), ...out(0xee4, cx, 2), ...out(0xee6, dx, 2), ...out(0xee8, 0)
  ];
  pc.ram.set([66, 0x0e, 67, 0x0f], 0x901);
  run([
    ...video(3), ...video(0x0501), ...video(0x0200, 0x100, 0, 0x184f), ...video(0x0e41, 0x100),
    ...video(0x0300, 0x100), ...input(0xef0, 0x600, 2),
    ...out(0xef2, 1, 2), ...out(0xef4, 0x90, 2), ...video(0x1303, 0, 2),
    ...video(0x0944, 0x1b, 2), ...video(0x0800), ...input(0xeea, 0x602, 2)
  ], 8192);
  assert.equal(pc.ram[0x462], 1);
  assert.equal(pc.screen()[24 * 160 - 2], 65);
  assert.deepEqual([...pc.read(0x600, 4)], [0, 0x18, 0x44, 0x1b]);
  assert.deepEqual([...pc.read(0xb8000, 8)], [66, 0x0e, 67, 0x0f, 0x44, 0x1b, 0x44, 0x1b]);
  assert.equal(pc.ram[0x450], 2);
});
