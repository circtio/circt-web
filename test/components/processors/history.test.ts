import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { blocksFor, knownRunner, linkedDemo } from '../../../app/components/overview/lib/catalog';
import { PanelClock } from '../../../app/components/processors/historical_timing';
import { validateMedia } from '../../../app/components/processors/history';
import { RUNNER_PRESETS, startupRunnerId } from '../../../app/components/runner/config/presets';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { createMachine } from '../../../app/components/sim/workers/machine';
import { parseIrMeta } from '../../../app/core/lib/ir_meta_utils';

const load = (path: string) => readFileSync(new URL('../../../' + path, import.meta.url));
const systems = ['atari2600', 'apollo', 'cray1', 'pdp1', 'amiga', 'i4004', 'ym2151', 'pdp11',
  'psx', 'hp35', 'altair8800', 'snes'];

function setup(id: string) {
  const preset = RUNNER_PRESETS[id];
  assert.ok(preset, 'Missing runner ' + id);
  const ir = load(preset.simIrPath).toString();
  const pins = parseIrMeta(ir);
  const instance = new WebAssembly.Instance(new WebAssembly.Module(load(preset.simulators.verilator.path)),
    createWasmImportObject());
  const sim = new WasmIrSimulator(instance, ir, 'verilator');
  const execute = createMachine(sim, { preset, names: pins.names, clocks: [], baseURL: '' });
  const advance = (count: number) => execute({ type: 'advance', count, clock: null });
  const input = (word: number) => execute({ type: 'panelInput', word });
  return { execute, sim, advance, input, pins };
}

function fnv(bytes: Uint8Array) {
  let hash = 2166136261;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
  return hash >>> 0;
}

for (const id of systems) {
  test(id + ' boots, runs and resets the packaged Verilator model', { timeout: 120000 }, async t => {
    const runner = knownRunner(id);
    assert.equal(runner, id);
    const info = JSON.parse(load('assets/processors/' + id + '/provenance.json').toString());
    assert.equal(startupRunnerId('?runner=' + id, 'apple2'), id);
    assert.equal(linkedDemo('?demo=' + info.demo, runner)?.runner, id);
    assert.ok(blocksFor(runner).memory);
    const { sim, execute, advance, pins } = setup(id);
    t.after(() => sim.destroy());
    const { metadata, snapshot } = await execute({ type: 'boot' });
    assert.equal(metadata?.runner, 'processor');
    assert.ok(metadata?.watches.every(name => pins.names.includes(name)));
    assert.equal(snapshot?.retroPanel?.length, info.panel);
    const result = await advance(info.run);
    const frame = result.snapshot!;
    assert.ok(frame.retroPanel);
    for (const [name, expected] of Object.entries(info.checks)) {
      const actual: number = name === 'panel_fnv' ? fnv(frame.retroPanel) : frame.signals[pins.names.indexOf(name)];
      assert.equal(actual, expected, id + ' ' + name);
    }
    const reset = await execute({ type: 'reset' });
    assert.deepEqual(reset.snapshot?.signals, snapshot?.signals);
    assert.deepEqual(reset.snapshot?.retroPanel, snapshot?.retroPanel);
    assert.equal(fnv(frame.retroPanel), info.checks.panel_fnv, 'worker must copy panel bytes');
  });
}

test('the HP-35 accepts a new key sequence in place of the scripted calculation', async t => {
  const { sim, execute, advance, input } = setup('hp35');
  t.after(() => sim.destroy());
  await execute({ type: 'boot' });
  for (const code of [0o64, 0o76, 0o33, 0o26]) await input(code + 1); // 7 ENTER 2 +
  await advance(100000);
  assert.equal(sim.peek('manual'), 1);
  assert.equal(sim.peek('keys'), 4);
  assert.equal(sim.peek('mantissa'), 0x90000);
});

test('ROM validation matches the supported cartridge and boot formats', () => {
  const flat = (id: string, size: number) => validateMedia(id, new Uint8Array(size));
  for (const [id, sizes] of Object.entries({
    atari2600: [2048, 4096, 8192, 16384, 32768], amiga: [262144, 524288], psx: [524288]
  })) {
    for (const n of sizes) {
      flat(id, n);
      for (const invalid of [0, n - 1, n + 1]) assert.throws(() => flat(id, invalid), /Expected/);
    }
  }
  assert.throws(() => flat('psx', 262144), /512 KiB/);
  for (const id of ['i4004', 'unknown', 'altair8800', 'nvdla']) {
    assert.throws(() => flat(id, 4096), /does not accept/);
  }
  function loRom(size: number, mode = 0x20, hardware = 0) {
    const bytes = new Uint8Array(size);
    bytes[0x7fd5] = mode;
    bytes[0x7fd6] = hardware;
    validateMedia('snes', bytes);
  }
  loRom(32768);
  loRom(4194304, 0x30);
  for (const size of [0, 32767, 32768 + 512, 4194304 + 32768]) assert.throws(() => loRom(size), /LoROM/);
  assert.throws(() => loRom(65536, 0x21), /LoROM/);
  assert.throws(() => loRom(65536, 0x20, 2), /save RAM/);
});

test('Atari maps a new 4 KiB bank on F8, F6 or F4 bus accesses', async t => {
  const { sim, execute, advance } = setup('atari2600');
  t.after(() => sim.destroy());
  await execute({ type: 'boot' });
  for (const [banks, hotspot] of [[2, 0xf8], [4, 0xf6], [8, 0xf4]]) {
    const cart = new Uint8Array(4096 * banks).fill(0xea);
    const last = cart.length - 4096;
    cart.set([0, 0xf0], last + 4092); // Reset in the last bank at $F000
    cart.set([0x2c, hotspot, 0xff], last); // BIT $FFFx selects bank zero
    cart.set([0xa9, 0x42, 0x85, 0x80, 0x2c, hotspot + banks - 1, 0xff], 3); // write $80 and switch back
    cart.set([0xa9, 0x24, 0x85, 0x81, 0x4c, 0x0e, 0xf0], last + 10); // write $81, loop
    await execute({ type: 'reset', media: cart });
    assert.equal(sim.peek('bank'), banks - 1);
    await advance(1000);
    assert.equal(sim.peek('score'), 0x42, 'first bank');
    assert.equal(sim.peek('skimmer'), 0x24, 'last bank');
    assert.equal(sim.peek('bank'), banks - 1);
  }
});

test('Amiga can poll JOY1DAT before starting the Copper', { timeout: 60000 }, async t => {
  const { sim, execute, advance, input } = setup('amiga');
  t.after(() => sim.destroy());
  await execute({ type: 'boot' });
  // A boot ROM that turns off overlay and copies JOY1DAT to $6000 in a loop.
  // The sprite position tap exposes the low byte of that word shifted left.
  const rom = new Uint8Array(524288);
  rom.set(Buffer.from('0007fffc00f8000846fc270013fc000200bfe001303900dff00c31c0600060f4', 'hex'));
  await execute({ type: 'reset', media: rom });
  await input(2);
  await advance(650000);
  assert.equal(sim.peek('copper'), 0);
  assert.equal(sim.peek('sprite_x'), 6);
});

test('cartridges stay local to a worker, survive reset and validate before state is discarded', async t => {
  const { sim, execute, advance, input } = setup('atari2600');
  t.after(() => sim.destroy());
  await execute({ type: 'boot' });
  await input(2);
  await advance(240000);
  const moved = sim.peek('skimmer');
  await assert.rejects(execute({ type: 'reset', media: new Uint8Array(4095) }), /cartridge/);
  assert.equal(sim.peek('cycles'), 240000);
  const own = new Uint8Array(4096).fill(0xea);
  own.set([0x4c, 0x00, 0xf0]);
  own.set([0, 0xf0], 4092);
  await execute({ type: 'reset', media: own });
  own.fill(0);
  await advance(240000);
  assert.equal(sim.peek('frames'), 0);
  await execute({ type: 'reset' });
  await advance(240000);
  assert.equal(sim.peek('frames'), 0);
  await execute({ type: 'reset', media: null });
  await advance(240000);
  assert.ok(sim.peek('frames') > 0);
  assert.notEqual(sim.peek('skimmer'), moved);
});

test('PSX reads Cross through SIO and holds the same view for one frame', { timeout: 120000 }, async t => {
  const { sim, execute, advance, input } = setup('psx');
  t.after(() => sim.destroy());
  await execute({ type: 'boot' });
  await input(16);
  await input(0);
  const first = await advance(50000);
  assert.equal(sim.peek('frames'), 1);
  const next = await advance(50000);
  assert.equal(sim.peek('frames'), 2);
  assert.equal(fnv(next.snapshot!.retroPanel!), fnv(first.snapshot!.retroPanel!));
});

test('Altair debounces a series of deposits and single steps through the new program', { timeout: 90000 }, async t => {
  const { sim, execute, advance, input } = setup('altair8800');
  t.after(() => sim.destroy());
  await execute({ type: 'boot' });
  await advance(100000);
  await input(1 << 16);  // STOP
  await advance(600000);
  assert.equal(sim.peek('stopped'), 1);
  await input((1 << 20) | 0x8000); // EXAMINE
  await input((1 << 22) | 0x3e);   // DEPOSIT MVI A, 0x5a
  for (const byte of [0x5a, 0xd3, 0xff]) await input((1 << 23) | byte); // DEPOSIT NEXT, OUT FF
  await input((1 << 20) | 0x8000);
  await advance(3600000);
  assert.equal(sim.peek('address'), 0x8000);
  assert.equal(sim.peek('data'), 0x3e);
  for (const pc of [0x8002, 0x8004]) {
    await input(1 << 18); // STEP
    await advance(600000);
    assert.equal(sim.peek('pc'), pc);
    assert.equal(sim.peek('stopped'), 1);
  }
  assert.equal(sim.peek('lamps'), 0x5a);
});

// Operating the website can be faster than one simulated frame. An entire
// pointer gesture between two polls must appear in exactly the next poll.
for (const [id, clocks, key, pin, value] of [
  ['atari2600', 240000, 2, 'skimmer', 80],
  ['amiga', 1730000, 1, 'sprite_x', 252],
  ['snes', 1570000, 18, 'firefly_x', 72],
] as const) {
  test(id + ' samples short button presses once', { timeout: 120000 }, async t => {
    const { sim, execute, advance, input } = setup(id);
    t.after(() => sim.destroy());
    await execute({ type: 'boot' });
    await input(key);
    await input(0);
    await advance(clocks);
    assert.equal(sim.peek(pin), value);
  });
}

test('board counter rollover keeps a live display past startup until reset', () => {
  const clock = new PanelClock();
  clock.sample(0xfffffffe, 9);
  assert.equal(clock.sample(0, 9), false);
  assert.equal(clock.cycles, 0x1_0000_0000);
  assert.equal(clock.sample(13, 9), false);
  assert.equal(clock.cycles, 0x1_0000_000d);
  assert.equal(clock.sample(14, 10), true);
  assert.equal(clock.cycles, 14);
  assert.equal(clock.sample(0, 11), true);
  assert.equal(clock.cycles, 0);
  const simple = new PanelClock();
  simple.sample(101);
  assert.equal(simple.sample(3), true);
  assert.equal(simple.cycles, 3);
});

test('Run yields each completed Atari picture and a step still advances one board clock', async t => {
  const { sim, execute, advance } = setup('atari2600');
  t.after(() => sim.destroy());
  await execute({ type: 'boot' });
  const count = RUNNER_PRESETS.atari2600.defaults.runBatch;
  assert.ok(count >= 79_546);
  const frames = [];
  for (let i = 0; i < 60 && frames.length < 5; ++i) {
    const before = sim.peek('frames');
    const result = await execute({ type: 'advance', interactive: true, count, clock: null });
    assert.ok(result.execution!.cycles_run > 0);
    if (sim.peek('frames') === before) continue;
    assert.equal(sim.peek('frames'), before + 1);
    frames.push(sim.peek('cycles'));
  }
  assert.equal(frames.length, 5);
  const [a, b, c] = frames.slice(2);
  assert.deepEqual([b - a, c - b], [79008, 79008]);
  await advance(1);
  assert.equal(sim.peek('cycles'), c + 1);

  // A probe requests one clock at a time. Even then the client must see
  // the complete picture before any part of the next one is overwritten.
  const probe = (target: bigint) => execute({ type: 'advance', interactive: true, count: 32,
    clock: null, breakpoints: [{ name: 'frames', value: target }] });
  await advance(79006);
  const next = await probe(7n);
  assert.equal(next.execution?.hit, undefined);
  assert.equal(next.execution?.cycles_run, 1);
  assert.equal(sim.peek('frames'), 6);
  await advance(79007);
  const hit = await probe(7n);
  assert.equal(hit.execution?.cycles_run, 1);
  assert.equal(hit.execution?.hit?.value, 7n);
});

test('the finite 4004 demonstration fits one Run reply and respects clock breakpoints', async t => {
  const { sim, execute } = setup('i4004');
  t.after(() => sim.destroy());
  await execute({ type: 'boot' });
  const command = { type: 'advance' as const, interactive: true, count: 12500, clock: null };
  const run = await execute(command);
  assert.equal(run.execution?.finished, 'passed');
  assert.equal(run.execution?.cycles_run, 1672);
  await execute({ type: 'reset' });
  const stop = await execute({ ...command, breakpoints: [{ name: 'cycles', value: 19n }] });
  assert.equal(stop.execution?.hit?.value, 19n);
  assert.equal(sim.peek('cycles'), 19);
  await execute({ type: 'advance', count: 1652, clock: null });
  const final = await execute({ ...command, breakpoints: [{ name: 'status', value: 1n }] });
  assert.equal(final.execution?.finished, 'passed');
  assert.equal(final.execution?.cycles_run, 1);
  assert.deepEqual(final.execution?.hit, { signal: 'status', value: 1n });
});
