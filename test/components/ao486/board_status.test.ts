import test from 'node:test';
import assert from 'node:assert/strict';
import { boardStatus } from '../../../app/components/ao486/board_status';

test('DOS startup reports actual reset, BIOS and VGA activity before guest text, independent of host speed', () => {
  const pins = {
    clock_rate: 30000000, reset: 1, ddram_reads: 0, ddram_writes: 0,
    frames: 0, vga_writes: 0, irq_count: 0, dma_bytes: 0, floppy_sectors_read: 0
  };
  const read = (cycle: number, text = '   \n   ') => boardStatus({
    peek: name => pins[name as keyof typeof pins]
  }, cycle, text);
  assert.equal(read(0).startup, 'Board reset');
  Object.assign(pins, { reset: 0, ddram_reads: 50, ddram_writes: 4000 });
  const bios = read(300000);
  assert.equal(bios.startup, 'BIOS startup');
  assert.equal(bios.milliseconds, '10.0');
  assert.equal(bios.ddr, 4050);
  Object.assign(pins, { frames: 5, vga_writes: 400, irq_count: 1 });
  assert.equal(read(500000).startup, 'VGA initialization');
  assert.equal(read(500000, 'Bochs BIOS').startup, '');
  Object.assign(pins, { dma_bytes: 512, floppy_sectors_read: 1 });
  assert.equal(read(700000).startup, '');
  assert.equal(read(700000).dma, 512);
  pins.clock_rate = 0;
  assert.equal(read(700000).milliseconds, null);
});

test('DOS only reports its startup key wait between CONFIG.SYS and the shell, using real timer ticks', () => {
  const pins: Record<string, number> = { floppy_boot_file: 3, config_ticks: 0 };
  const read = () => boardStatus({ peek: name => pins[name] ?? 0 }, 20000000, 'Starting MS-DOS...');
  assert.equal(read().waitMilliseconds, null);
  pins.config_ticks = 1;
  assert.equal(read().waitMilliseconds, 1977);
  pins.config_ticks = 36;
  assert.equal(read().waitMilliseconds, 55);
  pins.config_ticks = 37;
  assert.equal(read().waitMilliseconds, null);
  pins.config_ticks = 3;
  for (const file of [0, 1, 2, 4, 5]) {
    pins.floppy_boot_file = file;
    assert.equal(read().waitMilliseconds, null);
  }
});

test('the status reports an automatic key separately from user input and the unassisted countdown', () => {
  const pins: Record<string, number> = { floppy_boot_file: 3, config_ticks: 1, keyboard_count: 1 };
  const read = () => boardStatus({ peek: name => pins[name] ?? 0 }, 0, '');
  assert.ok(read().checkingKeys);
  assert.equal(read().startupKey, false);
  assert.equal(read().waitMilliseconds, null);
  pins.startup_key_sent = 1;
  assert.ok(read().startupKey);
  assert.equal(read().waitMilliseconds, null);
  pins.floppy_boot_file = 4;
  assert.equal(read().checkingKeys, false);
});
