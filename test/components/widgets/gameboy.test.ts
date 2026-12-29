import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createWasmImportObject } from '../../../app/components/sim/controllers/runtime_controller';
import { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { createGameBoy } from '../../../widgets/gameboy/machine';

const load = (path: string) => readFileSync(new URL('../../../' + path, import.meta.url));

async function open(preset: string, inspect = true) {
  const json = load('widgets/models/gameboy.json').toString();
  const module = await WebAssembly.compile(load('assets/pkg/gameboy_verilator.wasm'));
  const sim = new WasmIrSimulator(new WebAssembly.Instance(module, createWasmImportObject()),
    json, 'verilator', 14, load('widgets/models/gameboy.rhdp'));
  try {
    const game = await createGameBoy(sim, json, async path => {
      if (!preset) return load(path);
      throw new Error('Synthetic workloads must work without media: ' + path);
    }, inspect, preset);
    return {
      ...game, close: () => sim.destroy(),
      control: (name: string, value: number) => game.apply({ type: 'control', name, value })
    };
  } catch (e) { sim.destroy(); throw e; }
}

test('SM83 boot fetches show the current M and T phases and the cartridge handoff', async () => {
  const cpu = await open('fetch');
  try {
    const boot = cpu.current();
    assert.equal(boot.ticks, 12);
    assert.deepEqual(boot.trace?.map(s => s.pins.debug_t_state), [1,2,3,4,1,2,3,4,1,2,3,4,1]);
    assert.deepEqual(boot.trace?.map(s => s.pins.debug_m_cycle), [1,1,1,1,2,2,2,2,3,3,3,3,1]);
    const at = (dot: number) => cpu.control('seek', dot).pins;
    assert.equal(at(0).boot_rom_do, 0x21);
    assert.equal(at(1).debug_ir, 0);
    assert.equal(at(2).debug_ir, 0x21);
    assert.equal(at(2).pc, 0);
    assert.equal(at(3).debug_pc, 1);
    assert.equal(at(10).debug_h, 0);
    assert.equal(at(11).debug_h, 0x80);
    const cartridge = at(569);
    assert.equal(cartridge.cart_rd, 1);
    assert.equal(cartridge.ext_bus_addr, 0x100);
    assert.equal(cartridge.ext_bus_a15, 0);
    assert.equal(cartridge.cart_do, 0x18);
    const next = cpu.control('dots', 4);
    assert.equal(next.pins.ext_bus_addr, 0x101);
    assert.equal(next.pins.cart_do, 0xfe);
    assert.deepEqual(cpu.apply({ type: 'reset' }), boot);
  } finally { cpu.close(); }
});

const hasMedia = ['dmg_boot.bin', 'pop.gb', 'pop.verilator.checkpoints'].every(file =>
  existsSync(new URL('../../../assets/fixtures/gameboy/roms/' + file, import.meta.url)));

test('a one-frame trial counts pixel changes relative to the selected checkpoint', { skip: !hasMedia }, async () => {
  const game = await open('');
  try {
    const initial = game.current();
    assert.equal(initial.pins.frame, 801);
    assert.equal(initial.pins.ly, 148);
    const idle = game.control('trial', 0);
    const right = game.control('trial', 1);
    for (const trial of [idle, right]) {
      assert.equal(trial.pins.frame, 802);
      assert.equal(trial.ticks - initial.ticks, 68387);
      assert.equal(trial.pins.buttons, 0);
      assert.equal(trial.pins.changed, trial.pixels!.filter((value, i) => value !== initial.pixels![i]).length);
    }
    assert.equal(idle.pins.changed, 88);
    assert.equal(right.pins.changed, 426);
    assert.equal(right.pixels!.filter((value, i) => value !== idle.pixels![i]).length, 338);
    assert.equal(game.control('trial', 256).pins.frame, 802);
    assert.equal(game.apply({ type: 'step' }).pins.frame, 803);
    assert.equal(game.control('trial', 1).pins.changed, 426);
    assert.equal(game.apply({ type: 'reset', scene: 'title' }).pins.frame, 439);
    assert.equal(game.control('trial', 0).pins.frame, 440);
  } finally { game.close(); }
});

test('the compact Game Boy keeps its original pins, tap extension and frame stepping', { skip: !hasMedia }, async () => {
  const game = await open('', false);
  try {
    const checkpoint = game.current();
    assert.deepEqual(checkpoint.pins, { pc: 0x108a, frame: 801, buttons: 0 });
    assert.equal(checkpoint.trace, undefined);
    game.apply({ type: 'key', source: 'tap', bit: 1, down: true });
    game.apply({ type: 'key', source: 'tap', bit: 1, down: false });
    assert.equal(game.apply({ type: 'step' }).pins.buttons, 1);
    assert.equal(game.apply({ type: 'step' }).pins.buttons, 1);
    assert.equal(game.apply({ type: 'step' }).pins.buttons, 0);
    assert.deepEqual(game.apply({ type: 'reset' }), checkpoint);
  } finally { game.close(); }
});

test('STOP waits without a frame clock, then the active-low switch resumes execution', async () => {
  const game = await open('stop');
  try {
    const start = game.current();
    assert.equal(start.ticks, 40);
    assert.equal(start.pins.debug_clken, 0);
    assert.equal(start.pins.debug_halt_n, 1);
    assert.equal(start.pins.debug_ir, 0x10);
    assert.equal(start.pins.pc, 8);
    assert.equal(start.pins.joystick, 0xff);
    const wait = game.control('dots', 128);
    assert.equal(wait.ticks, 168);
    assert.equal(wait.pins.pc, 8);
    assert.equal(wait.pins.debug_clken, 0);
    assert.equal(wait.pins.lcd_ce, 1);
    assert.equal(wait.pins.debug_acc, 0xff);
    const hold = game.control('switches', 1);
    assert.equal(hold.pins.joystick, 0xfe);
    assert.equal(hold.pins.buttons, 1);
    // A pause releases physical keys, never the lab's explicit switches.
    game.apply({ type: 'release' });
    const awake = game.apply({ type: 'step' });
    assert.equal(awake.ticks, 176);
    assert.equal(awake.pins.debug_clken, 1);
    assert.equal(awake.pins.debug_acc, 0x5a);
    assert.equal(awake.pins.pc, 10);
    assert.equal(game.control('switches', 0).pins.joystick, 0xff);
    assert.equal(game.control('wake', 0).pins.pc, 8);
    assert.equal(game.control('wake', 1).pins.pc, 10);
    assert.equal(game.apply({ type: 'step' }).pins.debug_halt_n, 0);
    assert.deepEqual(game.apply({ type: 'reset' }), start);
  } finally { game.close(); }
});

test('LCD fixture samples gated shades and renders all 23,040 pixels in consecutive frames', async () => {
  const lcd = await open('stripes');
  try {
    const first = lcd.current();
    assert.equal(first.ticks, 70224);
    assert.equal(first.pins.frame, 1);
    const second = lcd.control('dots', 70224);
    assert.equal(second.pins.frame, 2);
    assert.deepEqual(first.pixels, Uint8Array.from({ length: 160 * 144 }, (_, i) => 2 + (i % 2)));
    assert.deepEqual(second.pixels, first.pixels);
    assert.equal(lcd.control('seek', 537).pins.lcd_clkena, 0);
    const read = lcd.control('dots', 4);
    assert.equal(read.pins.ly, 0);
    assert.equal(read.pins.lcd_mode, 3);
    const pixels = read.trace?.filter(({ pins }) => pins.lcd_ce && pins.lcd_clkena);
    assert.deepEqual(pixels?.map(s => [s.ticks, s.pins.lcd_data_gb]), [[538, 2], [539, 3], [540, 2], [541, 3]]);
    const next = lcd.control('dots', 456);
    assert.equal(next.pins.ly, 1);
    assert.equal(next.ticks, 997);
    assert.ok(next.trace?.length && next.trace.length <= 64);
    for (const row of next.trace) {
      assert.equal(row.trace, undefined);
      assert.equal(row.pixels, undefined);
    }
    const frame = lcd.apply({ type: 'step' });
    assert.equal(frame.pins.frame, 1);
    assert.deepEqual(frame.pixels, first.pixels);
    assert.equal(lcd.control('seek', 0).pins.frame, 0);
    assert.equal(lcd.apply({ type: 'step' }).pins.frame, 1);
  } finally { lcd.close(); }
});

test('ignore out-of-range or irrelevant Game Boy commands without advancing the board', async () => {
  const lcd = await open('stripes');
  try {
    const original = lcd.current();
    for (const name of ['dots', 'seek']) {
      for (const value of [-1, 0.1, NaN, Infinity, 140449, 1e12]) {
        assert.deepEqual(lcd.control(name, value), original);
      }
    }
    assert.deepEqual(lcd.control('dots', 70225), original);
    assert.deepEqual(lcd.control('wake', 1), original);
    assert.deepEqual(lcd.control('switches', 1), original);
    assert.deepEqual(lcd.control('unknown', 1), original);
  } finally { lcd.close(); }
});

test('tile and palette edits reprogram the stripe firmware and rescan the display', async () => {
  const lcd = await open('stripes');
  try {
    const initial = lcd.current();
    assert.equal(initial.pins.tileByte, 0x55);
    assert.equal(initial.pins.bgpByte, 0xe6);
    const reverse = lcd.control('tile', 0xaa);
    assert.deepEqual(reverse.pixels?.slice(0, 8), Uint8Array.of(3, 2, 3, 2, 3, 2, 3, 2));
    const identity = lcd.control('palette', 0xe4);
    assert.deepEqual(identity.pixels?.slice(0, 8), Uint8Array.of(3, 0, 3, 0, 3, 0, 3, 0));
    assert.equal(lcd.control('seek', 538).pins.lcd_data_gb, 3);
    assert.equal(lcd.control('dots', 1).pins.lcd_data_gb, 0);
    const blank = lcd.control('tile', 0);
    assert.deepEqual(blank.pixels, new Uint8Array(160 * 144));
    assert.deepEqual(lcd.control('palette', 256), blank);
    assert.deepEqual(lcd.control('tile', -1), blank);
    assert.deepEqual(lcd.apply({ type: 'reset' }), initial);
  } finally { lcd.close(); }
});
