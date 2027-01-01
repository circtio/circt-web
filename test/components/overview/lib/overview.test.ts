import assert from 'node:assert/strict';
import test from 'node:test';
import { ActivitySampler } from '../../../../app/components/overview/lib/activity';
import { blocksFor, boards, demos, knownRunner, linkedDemo, viewLink, views } from '../../../../app/components/overview/lib/catalog';
import { ActivityTime, EventHistory, formatValue, HISTORY_SIZE, History, MemoryActivity } from '../../../../app/components/overview/lib/history';
import { demoImage, demoPreset } from '../../../../app/components/overview/lib/programs';
import { lcdProgram } from '../../../../app/components/overview/lib/lcd';
import { RUNNER_ORDER, RUNNER_PRESETS, startupRunnerId } from '../../../../app/components/runner/config/presets';

test('every bundled machine and demo has a matching Verilator build by default', () => {
  const hardware = RUNNER_ORDER.filter(id => !RUNNER_PRESETS[id].usesManualIr);
  assert.deepEqual(hardware.filter(id => !RUNNER_PRESETS[id].simulators?.verilator), [], 'missing Verilator');
  assert.deepEqual(hardware.filter(id => RUNNER_PRESETS[id].preferredBackend !== 'verilator'), [], 'incorrect default');
  for (const demo of demos) assert.ok(hardware.includes(demo.runner), demo.id);
  assert.equal(RUNNER_PRESETS.generic.preferredBackend, 'interpreter');
});

test('every bundled runner has a map and shares only safe view choices', () => {
  assert.deepEqual(Object.keys(boards).sort(), [...RUNNER_ORDER].sort());
  for (const id of RUNNER_ORDER) {
    const runner = knownRunner(id);
    for (const [view, tab] of Object.entries(views)) {
      const href = viewLink('https://circt.io/simulator/?ir=private&token=secret#trace', runner, tab, 'slow', { focus: 'cpu' });
      assert.equal(href, `https://circt.io/simulator/?runner=${id}&view=${view}&focus=cpu&speed=slow`);
      assert.equal(startupRunnerId(new URL(href).search, ''), id);
    }
  }
  assert.equal(startupRunnerId('?runner=generic&view=bogus', 'cpu'), 'cpu');
  const stripped = viewLink('https://example.org/', 'generic', 'bad', 'bad', { focus: '__proto__', demo: 'video' });
  assert.equal(stripped, 'https://example.org/?runner=generic&view=system');
  assert.equal(viewLink('https://example.org/', 'apple2', 'componentTab', 'normal', { inset: true }),
    'https://example.org/?runner=apple2&view=hierarchy&inset=1&speed=normal');
  const top = viewLink('https://example.org/', 'apple2', 'componentGraphTab', 'normal',
    { demo: 'video', focus: null, inset: false });
  assert.equal(top, 'https://example.org/?runner=apple2&view=schematic&demo=video&focus=none&inset=0&speed=normal');
  assert.equal(knownRunner('constructor'), 'generic');
  for (const d of demos) {
    assert.ok(Object.hasOwn(blocksFor(d.runner), d.block));
    assert.equal(linkedDemo(`?demo=${d.id}`, d.runner), d);
  }
  assert.equal(linkedDemo('?demo=video', 'cpu'), undefined);
  assert.equal(linkedDemo('?demo=https://example.org/rom', 'apple2'), undefined);
});

test('AO486 offers a bootable DOS link and a distinct, shareable floppy target', () => {
  const runner = knownRunner('ao486');
  const cpu = knownRunner('ao486_cpu');
  assert.deepEqual(blocksFor(cpu), {
    input: 'Keyboard', cpu: 'AO486', memory: 'RAM', display: 'VGA text', floppy: 'Floppy'
  });
  assert.equal(Object.keys(blocksFor(runner)).length, 18);
  assert.equal(linkedDemo('?demo=dos', cpu)?.runner, 'ao486_cpu');
  assert.equal(linkedDemo('?demo=dos-cpu', cpu)?.runner, 'ao486_cpu');
  assert.equal(linkedDemo('?demo=dos-cpu', runner), undefined);
  assert.equal(viewLink('https://example.org/', runner, 'componentGraphTab', 'normal', { focus: 'dma' }),
    'https://example.org/?runner=ao486&view=schematic&focus=dma&speed=normal');
  assert.equal(viewLink('https://example.org/', cpu, 'ioTab', 'normal', { focus: 'dma' }),
    'https://example.org/?runner=ao486_cpu&view=system&speed=normal');
  const demo = linkedDemo('?demo=dos', runner);
  assert.ok(demo?.id === 'dos');
  assert.equal(viewLink('https://example.org/', runner, 'ioTab', 'max', { focus: demo.block, demo: demo.id }),
    'https://example.org/?runner=ao486&view=system&demo=dos&focus=floppy&speed=max');
  assert.equal(viewLink('https://example.org/', runner, 'componentGraphTab', 'normal', { focus: 'floppy', inset: true }),
    'https://example.org/?runner=ao486&view=schematic&focus=floppy&inset=1&speed=normal');
  assert.equal(viewLink('https://example.org/', runner, 'ioTab', 'normal', { demo: demo.id }),
    'https://example.org/?runner=ao486&view=system&demo=dos&speed=normal');
  const legacy = 'https://example.org/?board=cpu&file=secret';
  assert.equal(viewLink(legacy, runner, 'ioTab', 'max'), 'https://example.org/?runner=ao486&view=system&speed=max');
  assert.ok(!viewLink(legacy, 'apple2', 'ioTab', 'max').includes('board='));
  const fullWait = legacy + '&startupKey=off';
  assert.equal(viewLink(fullWait, runner, 'ioTab', 'max'),
    'https://example.org/?runner=ao486&view=system&startupKey=off&speed=max');
  assert.equal(viewLink(fullWait, cpu, 'ioTab', 'max', { demo: 'dos-cpu' }),
    'https://example.org/?runner=ao486_cpu&view=system&startupKey=off&demo=dos-cpu&speed=max');
  assert.ok(!viewLink(fullWait, 'apple2', 'ioTab', 'max').includes('startupKey='));
  assert.ok(!viewLink('https://example.org/?board=unknown', runner, 'ioTab', 'max').includes('board='));
  assert.equal(linkedDemo('?demo=dos', 'cpu'), undefined);
});

test('complete packages keep stock media and only named demos can override them', () => {
  for (const runner of RUNNER_ORDER) {
    const preset = RUNNER_PRESETS[runner];
    assert.equal(demoPreset(preset, '', []), preset);
    assert.equal(demoPreset(preset, '?demo=no-such-program', []), preset);
  }
  const apple = RUNNER_PRESETS.apple2;
  assert.equal(demoPreset(apple, '', ['apple2']).demo, 'video');
  const keyboard = demoPreset(apple, '?demo=keyboard', ['apple2']);
  assert.equal(keyboard.demo, 'keyboard');
  assert.equal(keyboard.defaults?.displayHires, false);
  assert.equal(keyboard.romPath, undefined);
  assert.equal(apple.defaults.displayHires, true);
  assert.equal(demoPreset(RUNNER_PRESETS.mos6502, '', ['mos6502']).demo, 'cycles');
  assert.equal(demoPreset(RUNNER_PRESETS.gameboy, '', ['gameboy']).demo, 'lcd');
  const video = demoImage('video')!;
  assert.ok(video.bytes.subarray(0x2000, 0x4000).some(Boolean));
  assert.ok(video.startPc >= 0x4000);
  assert.equal(demoImage('linux'), null);
  const board = lcdProgram('ir');
  assert.equal(board.cartridge.length, 32768);
  assert.equal(board.boot.length, 256);
  assert.equal(board.checkpoints, null);
});

test('board history preserves brief transfers between UI updates and freezes when paused', () => {
  const events = new EventHistory();
  events.add(0, 0);
  assert.equal(events.path(), '');
  events.add(1, 25);
  events.add(1, 50);
  const path = events.path();
  const batched = new EventHistory();
  batched.add(2, 50);
  assert.equal(path, batched.path());
  events.add(0, 50);
  assert.equal(events.path(), path);
  events.add(16000, 200);
  assert.equal(events.path().split('M').length - 1, 2);
  events.add(0, 6000);
  assert.equal(events.path().split('M').length - 1, 1);
  events.add(0, 6125);
  assert.equal(events.path(), '');
});

test('history counts observed changes only and keeps a six-second window across long runs', () => {
  const history = new History('cpu');
  const r = { value: 1, label: 'PC', level: 0, bits: 16 };
  history.observe(r, 0);
  history.observe(r, 5);
  assert.equal(history.path(), '');
  for (let i = 1; i <= 100000; i++) {
    r.value++;
    history.observe(r, i);
  }
  assert.equal(history.path().split('M').length - 1, HISTORY_SIZE);
  history.observe(r, 106000);
  assert.equal(history.path(), '');
  assert.equal(formatValue({ ...r, value: null }), '—');
  assert.equal(formatValue({ ...r, value: 1, bits: 1 }), '1');
  assert.equal(formatValue({ ...r, value: 0x3f }), '$003F');
});

test('idle bus gaps retain the previous byte, while pauses and hidden tabs freeze activity', () => {
  const time = new ActivityTime();
  const history = new History('bus');
  const sample = (value: number | null, at: number, running = true) =>
    history.observe({ value, label: 'Data', level: 0, bits: 8 }, time.at(at, running));
  sample(0x2d, 10);
  sample(null, 135);
  sample(0, 260);
  assert.equal(history.path(), 'M190 28v-10');
  sample(null, 270, false);
  sample(0, 7300, false);
  sample(0, 20000);
  time.pause();
  sample(0, 30000);
  assert.equal(history.path(), 'M190 28v-10');
  sample(0, 36000);
  assert.equal(history.path(), '');
});

test('screen activity compares retained pixels by page without marking its initial contents', () => {
  const memory = new MemoryActivity('apple2');
  const page = new Uint8Array(8192).fill(0x55);
  memory.screenBytes(0x2000, page);
  assert.equal(memory.level.some(Boolean), false);
  page[0] = page[8191] = 0;
  memory.screenBytes(0x2000, page);
  assert.equal(memory.level.filter(Boolean).length, 2);
  assert.deepEqual(memory.range(0), [0x2000, 0x20ff]);
  assert.deepEqual(memory.range(31), [0x3f00, 0x3fff]);
  assert.equal(memory.level[31], 1);
  memory.screenBytes(0x400, page.subarray(0, 1024));
  assert.equal(memory.level.some(Boolean), false);
  memory.screenBytes(0x400, new Uint8Array(65536));
  assert.equal(memory.length, 1024);
});

test('AO486 history tracks transfers and compares both VGA characters and attributes', () => {
  const memory = new MemoryActivity('ao486');
  const page = new Uint8Array(80 * 25 * 2);
  assert.equal(memory.screenBytes(0xb8000, page), false);
  page[0] = 65;
  page[3999] = 7;
  assert.equal(memory.screenBytes(0xb8000, page), true);
  assert.equal(memory.range(0)[0], 0xb8000);
  assert.equal(memory.range(31)[1], 0xb8f9f);
  assert.equal(memory.level[0], 1);
  assert.equal(memory.level[31], 1);
  assert.equal(memory.screenBytes(0xb8000, page), false);
  const history = new History('floppy');
  const r = { value: 10, label: 'Sectors', level: 0, bits: 32 };
  assert.equal(formatValue(r), '10');
  history.observe(r, 0);
  assert.equal(history.path(), '');
  history.observe({ ...r, value: 11 }, 200);
  assert.ok(history.path());
});

test('returning to a hidden VGA page does not light up changes that were never observed', () => {
  const memory = new MemoryActivity('ao486');
  const page = new Uint8Array(4000);
  memory.screenBytes(0xb8000, page);
  page[0] = 65;
  assert.equal(memory.screenBytes(0xb8000, page), true);
  memory.forgetScreen();
  assert.ok(memory.level.every(value => !value), 'a paint before the next VGA sample must not replay old writes');
  page[20] = 66;
  assert.equal(memory.screenBytes(0xb8000, page), false);
  assert.ok(memory.level.every(value => !value));
  page[21] = 7;
  assert.equal(memory.screenBytes(0xb8000, page), true);
});

test('bus strips light only for a confirmed transfer inside the displayed region', () => {
  const memory = new MemoryActivity('riscv_linux');
  const pins: Record<string, number> = { data_addr: 0x87ffffff, data_re: 0, data_we: 0 };
  const sampler = new ActivitySampler('riscv_linux', {
    has_signal: name => name in pins, peek: name => pins[name]
  });
  memory.observe(sampler.sample(0), 0);
  assert.equal(memory.level.some(Boolean), false);
  pins.data_we = 1;
  memory.observe(sampler.sample(1), 100);
  assert.equal(memory.level[31], 1);
  assert.equal(memory.writes[31], 1);
  pins.data_addr = 0x10000000;
  memory.observe(sampler.sample(2), 1100);
  assert.equal(memory.level.some(Boolean), false);
  pins.data_addr = 0x80000000;
  pins.data_we = 0;
  pins.data_re = 1;
  memory.observe(sampler.sample(3), 1200);
  assert.equal(memory.level[0], 1);
  assert.equal(memory.writes[0], 0);
  pins.data_addr = 0xc1948aa8;
  memory.observe(sampler.sample(4), 1210);
  assert.equal(memory.start, 0xc0000000);
  assert.equal(memory.level[0], 0);
  assert.equal(memory.level[6], 1);
  pins.data_addr = 0x10000000;
  memory.observe(sampler.sample(5), 1220);
  assert.equal(memory.start, 0xc0000000);
  pins.data_addr = 0x87ffffff;
  memory.observe(sampler.sample(6), 1230);
  assert.equal(memory.start, 0x80000000);
  assert.equal(memory.level[6], 0);
  assert.equal(memory.level[31], 1);
  assert.deepEqual(new MemoryActivity('riscv').range(31), [0x801f0000, 0x801fffff]);
});
