import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { ao486Preset } from '../../../app/components/ao486/preset';
import { SystemActivitySampler, systemComponents, eventTotal } from '../../../app/components/ao486/system_activity';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { createMachine } from '../../../app/components/sim/workers/machine';
import { webRoot } from '../../../tools/paths';

const load = (name: string) => readFileSync(join(webRoot, name), 'utf8');

test('a single device event has a singular accessible label and totals stay readable', () => {
  assert.equal(eventTotal(1, 'accesses'), '1 access');
  assert.equal(eventTotal(1, 'writebacks'), '1 writeback');
  assert.equal(eventTotal(0, 'events'), '0 events');
  assert.equal(eventTotal(18432, 'requests'), '18,432 requests');
});

test('every system.v instance has one activity meter and only external DDR targets the board', () => {
  const { instances } = JSON.parse(load(ao486Preset.explorerIrPath));
  const paths = instances.map((item: { name: string }) => item.name);
  assert.deepEqual(systemComponents.map(c => c.path).sort(), [...paths, 'top'].sort());
  const { ports } = JSON.parse(load(ao486Preset.simIrPath));
  const counters = new Set(ports.filter((p: { width: number }) => p.width === 32).map((p: { name: string }) => p.name));
  for (const c of systemComponents) {
    assert.equal(c.path, c.id === 'ddr' ? 'top' : c.id);
    for (const name of c.counters) assert.ok(counters.has(name), name);
  }
});

function fixture(values: Record<string, number>) {
  const pins = { generation: 0, has_signal: (name: string) => Object.hasOwn(values, name), peek: (name: string) => values[name] };
  const sampler = new SystemActivitySampler(pins);
  return { values, pins, sampler };
}

test('short interrupt pulses survive a batch, fade in running time and are never replayed while paused', () => {
  const { values, sampler } = fixture({ pit_io: 25, pit_irq_edges: 4, pit__irq: 0, uart1_io: 0 });
  assert.deepEqual(sampler.sample(800, 0).pit, { value: 29, delta: 0, level: 0 });
  values.pit_irq_edges++;
  const view = sampler.sample(9000, 50);
  assert.deepEqual(view.pit, { value: 30, delta: 1, level: 1 });
  assert.deepEqual(view.uart1, { value: 0, delta: 0, level: 0 });
  assert.deepEqual(sampler.sample(9000, 50).pit, { value: 30, delta: 0, level: 1 });
  values.pit__irq = 1;
  assert.equal(sampler.sample(10000, 450).pit.level, 0.5);
  assert.equal(sampler.sample(13000, 850).pit.level, 0);
});

test('isolated device events light only their own meter, even when no port transfer is visible', () => {
  const { values, sampler } = fixture(Object.fromEntries(
    systemComponents.flatMap(c => c.counters.map(name => [name, 0]))
  ));
  const events = {
    dma_bytes: 'dma', irq_count: 'pic', pit_irq_edges: 'pit', rtc_irq_edges: 'rtc',
    vga_reads: 'vga', vga_writes: 'vga', frames: 'vga', floppy_sectors_read: 'floppy',
    irq1_count: 'ps2', ide1_io: 'ide1', uart2_io: 'uart2', mpu_io: 'mpu'
  };
  sampler.sample(0, 0);
  let cycle = 0;
  for (const [pin, target] of Object.entries(events)) {
    values[pin] += 3;
    cycle += 1000;
    const view = sampler.sample(cycle, cycle);
    for (const { id } of systemComponents) {
      assert.equal(view[id].delta, id === target ? 3 : 0, pin + ' → ' + id);
      assert.equal(view[id].level, id === target ? 1 : 0, pin + ' → ' + id);
    }
  }
});

test('independent wraps contribute once and a worker reset or cycle rewind clears the baseline', () => {
  const { values, sampler, pins } = fixture({ ddram_reads: 0xffffffff, ddram_writes: 0xfffffffe });
  sampler.sample(0x200000000, 0);
  values.ddram_reads = 0;
  values.ddram_writes = 2;
  const ddr = sampler.sample(0x200000010, 10).ddr;
  assert.deepEqual(ddr, { value: 0x200000002, delta: 5, level: 1 });
  pins.generation++;
  values.ddram_writes = 0;
  assert.deepEqual(sampler.sample(0x200000010, 20).ddr, { value: 0, delta: 0, level: 0 });
  values.ddram_reads = 10;
  assert.equal(sampler.sample(0x200000020, 30).ddr.delta, 10);
  values.ddram_reads = 1;
  assert.deepEqual(sampler.sample(1, 0).ddr, { value: 1, delta: 0, level: 0 });
  sampler.reset();
  values.ddram_reads = 0;
  assert.deepEqual(sampler.sample(2, 10).ddr, { value: 0, delta: 0, level: 0 });
});

test('missing counters and gaps in sampling cannot invent partial activity or a large wrap', () => {
  const { values, sampler } = fixture({ dma_bytes: 1024, ps2_io: 1, irq1_count: 0, keyboard_count: 0 });
  const missing = { value: null, delta: 0, level: 0 };
  assert.deepEqual(sampler.sample(0, 0).dma, missing);
  values.keyboard_count++;
  assert.deepEqual(sampler.sample(1, 1).ps2, { value: 1, delta: 0, level: 0 });
  values.ps2_io = 2;
  values.irq1_count = NaN;
  assert.deepEqual(sampler.sample(2, 2).ps2, missing);
  values.irq1_count = 7;
  assert.deepEqual(sampler.sample(30, 3).ps2, { value: 9, delta: 0, level: 0 });
  values.irq1_count++;
  assert.equal(sampler.sample(31, 4).ps2.delta, 1);
});

test('real worker snapshots capture one-shot port accesses to all 14 HDL peripherals between samples', async t => {
  const { simIrPath, simulators: { verilator } } = ao486Preset;
  const module = new WebAssembly.Module(readFileSync(join(webRoot, verilator.path)));
  const sim = new WasmIrSimulator(new WebAssembly.Instance(module, createWasmImportObject()), load(simIrPath), 'verilator');
  t.after(() => sim.destroy());
  const pcMedia = { boot0: new Uint8Array(65536), boot1: new Uint8Array(32768), disk: new Uint8Array(1474560) };
  const ports = {
    dma: 0x81, floppy: 0x3f4, ide0: 0x1f7, ide1: 0x177, joystick: 0x201, pit: 0x40, ps2: 0x64,
    rtc: 0x71, sound: 0x388, uart1: 0x3fd, uart2: 0x2fd, mpu: 0x331, vga: 0x3da, pic: 0x21
  };
  // Far jump to F000:0000, then MOV DX,port / IN AL,DX for each device.
  // Port 61h selects both PIT and PS/2. Port 7Fh is unmapped, and the
  // completion marker on port 80h also selects the DMA page registers.
  pcMedia.boot0.set([0xea, 0, 0, 0, 0xf0], 0xfff0);
  const reads = [...Object.values(ports), 0x61, 0x7f].flatMap(port => [0xba, port & 255, port >> 8, 0xec]);
  // Enable VGA RAM at 3C2h, then read four bytes in one dword from A000:0000.
  // The cache holds VGA_RD high for two clocks per byte.
  const video = [0xba, 0xc2, 0x03, 0xb0, 0x02, 0xee, 0xb8, 0x00, 0xa0, 0x8e, 0xd8, 0x66, 0xa1, 0, 0];
  pcMedia.boot0.set([...reads, ...video, 0xb0, 0x5a, 0xe6, 0x80, 0xf4]); // MOV AL,5Ah / OUT 80h,AL / HLT
  const execute = createMachine(sim, { preset: ao486Preset, pcMedia, names: [], clocks: ['clk_sys'], baseURL: '' });
  const { metadata, snapshot } = await execute({ type: 'boot' });
  const slot = (name: string) => metadata!.names.indexOf(name);
  let signals = snapshot!.signals;
  const sampler = new SystemActivitySampler({
    has_signal: name => slot(name) >= 0, get_signal_idx: slot,
    peek_by_idx: index => signals[index], peek: () => assert.fail('expected a cached snapshot index')
  });
  sampler.sample(0, 0);
  const advance = await execute({ type: 'advance', count: 8000, clock: 'clk_sys' });
  signals = advance.snapshot!.signals;
  assert.equal(signals[slot('bios_post_code')], 0x5a, 'reset-vector program finished');
  const view = sampler.sample(8000, 100);
  assert.equal(view.iobus.delta, 18);
  assert.equal(signals[slot('vga_reads')], 4, 'one event per byte accepted by VGA');
  for (const id of Object.keys(ports)) {
    assert.equal(signals[slot(id + '_io')], ['pit', 'ps2', 'dma', 'vga'].includes(id) ? 2 : 1, id);
  }
  for (const { id } of systemComponents) assert.ok(view[id].delta > 0, id);
  signals = (await execute({ type: 'reset' })).snapshot!.signals;
  const reset = sampler.sample(0, 0);
  for (const { id } of systemComponents) assert.deepEqual(reset[id], { value: 0, delta: 0, level: 0 }, id);
});
