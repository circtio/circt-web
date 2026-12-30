import assert from 'node:assert/strict';
import test from 'node:test';
import { PcPeripherals } from '../../../app/components/ao486/peripherals';

function board() {
  const ram = new Uint8Array(0x100010).subarray(16);
  return new PcPeripherals(ram, new Uint8Array(1440 * 1024));
}

function int13(pc: PcPeripherals, ax: number, cx = 1, dx = 0) {
  pc.write(0xed0, 4, (0x0100 << 16) | ax);
  pc.write(0xed4, 4, (dx << 16) | cx);
  pc.write(0xed8, 2, 0x0080); // ES:BX = 0080:0100
  pc.write(0xeda, 1, 0);
  return [pc.read(0xedc, 2), pc.read(0xf10, 2), pc.read(0xf12, 2), pc.read(0xf14, 2), pc.read(0xf16, 1)];
}

function int16(pc: PcPeripherals, fn: number) {
  pc.write(0xef9, 1, fn);
  pc.write(0xefa, 1, 0);
  return [pc.read(0xefc, 2), pc.read(0xefe, 1)];
}

test('INT 13h reports a single floppy and copies a cross-cylinder read to ES:BX', () => {
  const pc = board();
  assert.deepEqual(int13(pc, 0x0800), [0, 0x0400, 0x4f12, 0x0101, 0]);
  assert.equal(pc.lastSector, -1);
  pc.disk.fill(0xab, 35 * 512, 36 * 512);
  pc.disk.fill(0xcd, 36 * 512, 37 * 512);
  assert.deepEqual(int13(pc, 0x0202, 18, 0x180), [2, 0x100, 0x0101, 0x80, 0]);
  assert.deepEqual(pc.ram.slice(0x900, 0xd00), pc.disk.slice(35 * 512, 37 * 512));
  assert.deepEqual([...pc.ram.slice(0x441, 0x449)], [0, 0x20, 0, 0, 1, 0, 1, 2]);
  assert.equal(pc.ram[0x494], 1);
  assert.equal(pc.lastSector, 36);
  assert.equal(pc.readCount, 2);
});

test('floppy errors set carry, preserve the image, and clear on INT 13h reset', () => {
  const pc = board();
  pc.ram[0x900] = 0x41;
  for (const [ax, cx, dx] of [[0x0200, 1, 0], [0x0201, 0, 0], [0x0201, 19, 0], [0x0201, 1, 0x200]]) {
    assert.equal(int13(pc, ax, cx, dx)[4], 1);
    assert.equal(pc.ram[0x441], 1);
  }
  assert.equal(int13(pc, 0x0301)[0], 0x0300);
  assert.equal(int13(pc, 0x0100)[0], 0x0300);
  assert.equal(pc.disk[0], 0);
  assert.equal(pc.writeCount + pc.readCount, 0);
  assert.equal(int13(pc, 0x1600)[0], 0x0600);
  assert.equal(int13(pc, 0)[4], 0);
  assert.equal(int13(pc, 0x0100)[0], 0);
});

test('INT 13h cannot overwrite either mapped ROM when a transfer straddles its boundary', () => {
  const pc = board();
  pc.disk.fill(0x72, 0, 512);
  for (const base of [0xc0000, 0xf0000]) {
    pc.ram[base] = 0xcd;
    pc.write(0xed0, 4, 0x0201);
    pc.write(0xed4, 4, 1);
    pc.write(0xed8, 2, (base - 256) >> 4);
    pc.write(0xeda, 1, 0);
    assert.equal(pc.ram[base - 1], 0x72);
    assert.equal(pc.ram[base], 0xcd);
  }
});

test('FDC DMA respects the mask, page and count and raises IRQ6 on completion', () => {
  const pc = board();
  pc.seedPostInit();
  pc.disk.fill(0x56, 512, 1536);
  function readData() {
    for (const byte of [0xe6, 0, 0, 0, 2, 2, 3, 0x1b, 0xff]) pc.write(0x3f5, 1, byte);
  }
  pc.write(0x3f2, 1, 0x1c);
  assert.equal(pc.irqVector(), 14);
  pc.acknowledge();
  assert.equal(pc.read(0x3f7, 1), 0x80);
  pc.write(0x0c, 1, 0);
  pc.write(0x04, 1, 0x34);
  pc.write(0x04, 1, 0x12);
  pc.write(0x05, 1, 0xff);
  pc.write(0x05, 1, 1);
  pc.write(0x81, 1, 2);
  readData();
  assert.equal(pc.readCount, 0);
  assert.equal(pc.irqVector(), -1, 'earlier IRQ6 remains in service');
  pc.write(0x20, 1, 0x20);
  assert.equal(pc.irqVector(), 14);
  pc.write(0x0a, 1, 2);
  readData();
  assert.equal(pc.ram[0x21234], 0x56);
  assert.equal(pc.ram[0x21434], 0);
  assert.equal(pc.readCount, 1);
  assert.equal(pc.lastSector, 1);
  assert.equal(pc.read(0x3f4, 1), 0xd0);
  assert.deepEqual(Array.from({ length: 7 }, () => pc.read(0x3f5, 1)), [0x20, 0, 0, 0, 0, 3, 2]);
  assert.equal(pc.read(0x3f4, 1), 0x80);
});

test('PIT starts with restored vectors, prioritizes IRQ0, and leaves BDA ticks to the ISR', () => {
  const pc = board();
  assert.equal(pc.read(0x21, 1), 0xff);
  pc.seedPostInit();
  for (let i = 0; i < 65535; i++) pc.tick();
  assert.equal(pc.irqVector(), -1);
  pc.write(0x3f2, 1, 4);
  pc.tick();
  assert.equal(pc.irqVector(), 8);
  assert.equal(pc.ram[0x46c], 0);
  pc.acknowledge();
  assert.equal(pc.irqVector(), 14);
  pc.write(0x43, 1, 0x36);
  pc.write(0x40, 1, 2);
  pc.write(0x40, 1, 0);
  pc.tick();
  pc.tick();
  assert.equal(pc.read(0x20, 1), 0x41);
  assert.equal(pc.irqVector(), 14);
  pc.write(0x20, 1, 0x20);
  assert.equal(pc.irqVector(), 8);
});

test('INT 16h and the keyboard controller share a single queue without double delivery', () => {
  const pc = board();
  const key = (fn: number) => int16(pc, fn);
  for (const byte of [0xff, 65, 97, 33, 10]) pc.enqueue(byte);
  assert.equal(pc.read(0x64, 1), 0x19);
  assert.deepEqual(key(1), [0x1e41, 1]);
  assert.equal(pc.read(0x60, 1), 0x1e);
  assert.deepEqual(key(0x10), [0x1e61, 1]);
  assert.deepEqual(key(0x11), [0x0221, 1]);
  assert.deepEqual(key(0), [0x0221, 1]);
  assert.deepEqual(key(0), [0x1c0d, 1]);
  assert.deepEqual(key(0), [0, 0]);
  assert.equal(pc.enqueue(0x08), true);
  assert.equal(pc.enqueue(0x1b), true);
  assert.deepEqual(key(0), [0x0e08, 1]);
  assert.deepEqual(key(0), [0x011b, 1]);
  assert.equal(pc.read(0x64, 1), 0x18);
  assert.equal(pc.read(0x20, 1), 0);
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

test('the CPU board sends one Backspace at the first keyboard poll after reading CONFIG.SYS', () => {
  const pc = new PcPeripherals(new Uint8Array(0x100000), startupDisk());
  assert.deepEqual(int16(pc, 1), [0, 0]);
  int13(pc, 0x0201, 16, 0x100);
  assert.equal(pc.bootFile, 3);
  assert.deepEqual(int16(pc, 2), [0, 1]); // Modifier query, no key.
  assert.equal(pc.keyCount, 0);
  assert.equal(pc.startupKeySent, false);
  assert.deepEqual(int16(pc, 1), [0x0e08, 1]);
  assert.equal(pc.startupKeySent, true);
  assert.deepEqual(int16(pc, 0x11), [0x0e08, 1]);
  assert.deepEqual(int16(pc, 0), [0x0e08, 1]);
  assert.deepEqual(int16(pc, 1), [0, 0]);
  assert.equal(pc.keyCount, 1);
  for (const byte of [86, 69, 82, 13]) pc.enqueue(byte);
  assert.deepEqual(Array.from({ length: 4 }, () => int16(pc, 0)[0] & 255), [86, 69, 82, 13]);
});

test('the CPU startup key respects manual input, explicit opt-out and the start of COMMAND.COM', () => {
  for (const mode of ['typed', 'off', 'shell']) {
    const pc = new PcPeripherals(new Uint8Array(0x100000), startupDisk(), mode !== 'off');
    if (mode === 'typed') pc.enqueue(65);
    int13(pc, 0x0201, 16, 0x100);
    if (mode === 'typed') {
      assert.deepEqual(int16(pc, 1), [0x1e41, 1]);
      assert.deepEqual(int16(pc, 0), [0x1e41, 1]);
    }
    if (mode === 'shell') int13(pc, 0x0201, 17, 0x100);
    assert.deepEqual(int16(pc, 0x11), [0, 0]);
    assert.equal(pc.keyCount, mode === 'typed' ? 1 : 0);
    assert.equal(pc.startupKeySent, false);
  }
});

test('a full keyboard queue rejects overflow and reuses consumed slots in order', () => {
  const pc = board();
  assert.equal(pc.enqueue(0xff), false);
  for (let i = 0; i < 1024; i++) assert.equal(pc.enqueue(65), true);
  assert.equal(pc.enqueue(66), false);
  assert.equal(pc.read(0x60, 1), 0x1e);
  assert.equal(pc.enqueue(66), true);
  for (let i = 0; i < 1023; i++) assert.equal(pc.read(0x60, 1), 0x1e);
  assert.equal(pc.read(0x60, 1), 0x30);
  assert.equal(pc.read(0x64, 1), 0x18);
});

test('INT 1Ah preserves unsigned tick values, clears midnight and exposes BCD time through CMOS', () => {
  const pc = board();
  const call = (fn: number) => { pc.write(0xf01, 1, fn); pc.write(0xf06, 1, 0); };
  pc.write(0xf02, 4, 0x3210fedc);
  call(1);
  assert.deepEqual([...pc.ram.slice(0x46c, 0x470)], [0x10, 0x32, 0xdc, 0xfe]);
  pc.ram[0x470] = 1;
  call(0);
  assert.equal(pc.read(0xf08, 4), 0xfedc0001);
  assert.equal(pc.ram[0x470], 0);
  pc.write(0x70, 2, 0x2384);
  pc.write(0x70, 2, 0x5902);
  call(2);
  assert.equal(pc.read(0xf0a, 2), 0x2359);
  assert.equal(pc.read(0x70, 2), 0x5902);
  assert.equal(pc.read(0x500, 4), 0xffffffff);
});

test('INT 10h handles teletype scrolling, multiple pages, and interleaved text attributes', () => {
  const pc = board();
  const video = (ax: number, bx = 0, cx = 0, dx = 0) => {
    pc.write(0xee0, 4, (bx << 16) | ax);
    pc.write(0xee4, 4, (dx << 16) | cx);
    pc.write(0xee8, 1, 0);
  };
  video(3);
  video(0x0501);
  video(0x0200, 0x100, 0, 0x184f);
  video(0x0e41, 0x100);
  assert.equal(pc.ram[0x462], 1);
  assert.equal(pc.ram[0xb8000 + 4000 + 24 * 160 - 2], 65);
  video(0x0300, 0x100);
  assert.equal(pc.read(0xef0, 2), 0x1800);
  pc.ram.set([66, 0x0e, 67, 0x0f], 0x901);
  pc.write(0xef2, 4, 0x00900001);
  video(0x1303, 0, 2);
  assert.deepEqual([...pc.ram.slice(0xb8000, 0xb8004)], [66, 0x0e, 67, 0x0f]);
  assert.equal(pc.ram[0x450], 2);
  video(0x0944, 0x1b, 2);
  video(0x0800);
  assert.equal(pc.read(0xeea, 2), 0x1b44);
  assert.equal(pc.ram[0x450], 2);
});
