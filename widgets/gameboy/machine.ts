import {
  initializeGameBoy, readGameBoyFrame, restoreGameBoyCheckpoint, setGameBoyButtons, type GameBoyCheckpoint
} from '../../app/components/gameboy/lib/board';
import { GameBoyPad } from '../../app/components/gameboy/lib/controls';
import type { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';
import type { Machine, ReadAsset } from '../machine';
import type { Command, Sample } from '../protocol';

const dotsPerFrame = 456 * 154;
const tileOperand = 6, paletteOperand = 12;
const media = 'assets/fixtures/gameboy/roms/';
const probes = [
  'audio_l', 'audio_r', 'debug_sp',
  'joystick', 'debug_pc', 'debug_ir', 'debug_acc', 'debug_f', 'debug_b', 'debug_h', 'debug_l',
  'debug_t_state', 'debug_m_cycle', 'debug_clken', 'debug_halt_n', 'debug_bus_a', 'debug_bus_b',
  'debug_alu_op', 'debug_alu_result', 'boot_rom_addr', 'boot_rom_do', 'ext_bus_addr', 'ext_bus_a15',
  'cart_rd', 'cart_wr', 'cart_do', 'cart_di', 'lcd_ce', 'lcd_clkena', 'lcd_data_gb', 'lcd_mode',
  'lcd_on', 'lcd_vsync'
];

export function syntheticGameBoy(preset: string): boolean {
  return preset === 'fetch' || preset === 'stripes' || preset === 'stop';
}

// These tiny fixtures exercise the same board as a checkpoint. The bytes
// are the programs in spec/examples/gameboy/hdl/{clock_enable_spec,lcd_fixture}.rb.
function firmware(stop: boolean) {
  const boot = new Uint8Array(256);
  const cartridge = new Uint8Array(32768);
  if (stop) {
    // Write and read KEY1 on DMG, STOP, then LD A,$5A and HALT.
    boot.set([0x3e, 1, 0xe0, 0x4d, 0xf0, 0x4d, 0x10, 0, 0x3e, 0x5a, 0x76]);
  } else {
    boot.set([
      0x21, 0, 0x80, 0x06, 16, 0x3e, 0x55, // HL=$8000, B=16, A=$55
      0x22, 0x05, 0x20, 0xfc,              // fill both planes of tile zero
      0x3e, 0xe6, 0xe0, 0x47,              // BGP=$E6
      0x3e, 0x91, 0xe0, 0x40,              // LCDC=$91
      0xc3, 0xfc, 0x00
    ]);
    boot.set([0x3e, 1, 0xe0, 0x50], 252);   // unmap the boot ROM
    cartridge.set([0x18, 0xfe], 256);       // JR -2
  }
  return [boot, cartridge] as const;
}

export async function createGameBoy(sim: WasmIrSimulator, json: string, read: ReadAsset,
    inspect = false, preset = ''): Promise<Omit<Machine, 'close'>> {
  const synthetic = syntheticGameBoy(preset);
  const stop = preset === 'stop';
  const [boot, cartridge, states] = synthetic ? firmware(stop) : await Promise.all(
    ['dmg_boot.bin', 'pop.gb', 'pop.verilator.checkpoints'].map(name => read(media + name))
  );
  const openingDot = stop ? 40 : preset === 'fetch' ? 12 : dotsPerFrame;
  const pad = new GameBoyPad(mask => setGameBoyButtons(sim, mask));
  let scene: GameBoyCheckpoint = 'level1';
  let ticks = 0;
  let trace: Sample[] = [];
  let checkpoint: Uint8Array | undefined;

  function snapshot(): Sample {
    const pins: Sample['pins'] = {
      pc: sim.peek('debug_pc'), frame: sim.runner_frame_count(), buttons: sim.peek('joystick') ^ 255
    };
    if (inspect || synthetic) {
      for (const name of probes) pins[name] = sim.peek(name);
      pins.ly = sim.runner_get_v_cnt();
    }
    if (preset === 'stripes') {
      pins.tileByte = boot[tileOperand];
      pins.bgpByte = boot[paletteOperand];
    }
    return { ticks, pins };
  }

  function record() {
    if (!inspect) return;
    if (trace.at(-1)?.ticks === ticks) trace.pop();
    if (trace.length === 64) trace.shift();
    trace.push(snapshot());
  }

  function current(): Sample {
    const sample = snapshot();
    if (!stop && preset !== 'fetch') sample.pixels = readGameBoyFrame(sim);
    // Expose the first tile row to the host without copying a full framebuffer
    // across the iframe boundary. Column zero occupies bits 15 and 14.
    if (preset === 'stripes' && sample.pixels) {
      sample.pins.firstShades = sample.pixels.subarray(0, 8).reduce((word, shade) => (word << 2) | shade, 0);
    }
    // A measurement of the presented image. Never attach pixels to a trace.
    if (checkpoint && sample.pixels) {
      let changed = 0;
      for (let i = 0; i < checkpoint.length; i++) {
        if (sample.pixels[i] !== checkpoint[i]) changed++;
      }
      sample.pins.changed = changed;
    }
    if (inspect) sample.trace = trace.slice();
    return sample;
  }

  function advance(count: number, untilVBlank = false) {
    const result = sim.runner_run_cycles(count, 0, false, untilVBlank);
    if (!result?.cycles_run || (untilVBlank ? result.frames_completed !== 1 : result.cycles_run !== count)) {
      throw new Error(untilVBlank ? 'LCD did not reach the next vertical blank' : 'Game Boy clock stalled');
    }
    ticks += result.cycles_run;
    pad.advance(result.cycles_run);
  }

  // Step the last 64 dots individually. Earlier dots can run in one call
  // without sampling thousands of pins or transferring framebuffers.
  function dots(count: number) {
    const tail = inspect ? Math.min(count, 64) : 0;
    if (count > tail) advance(count - tail);
    for (let i = 0; i < tail; i++) {
      advance(1);
      record();
    }
  }

  function restore(dot = openingDot) {
    trace = [];
    pad.clear();
    if (synthetic) {
      initializeGameBoy(sim, boot, cartridge);
      ticks = 0;
      record();
      dots(dot);
    } else {
      ticks = restoreGameBoyCheckpoint(sim, boot, cartridge, json, states!, scene);
      if (!sim.runner_set_gameboy_schedule(true)) throw new Error('Frame scheduling unavailable');
      if (inspect) checkpoint = readGameBoyFrame(sim);
      record();
    }
  }

  function control(name: string, value: number) {
    if ((!inspect && !synthetic) || !Number.isSafeInteger(value) || value < 0) return;
    if (name === 'dots' && value > 0 && value <= dotsPerFrame) dots(value);
    if (synthetic && name === 'seek' && value <= 2 * dotsPerFrame) restore(value);
    if (preset === 'stripes' && value <= 255 && (name === 'tile' || name === 'palette')) {
      // Change only the operands of the two LD A,n instructions. The actual
      // CPU, VRAM and PPU run again, even if only one palette bit changed.
      boot[name === 'tile' ? tileOperand : paletteOperand] = value;
      restore();
    }
    if (!synthetic && name === 'trial' && value <= 255) {
      restore();
      setGameBoyButtons(sim, value);
      record();
      advance(dotsPerFrame, true);
      setGameBoyButtons(sim, 0);
      record();
    }
    if (stop && value <= 255 && (name === 'switches' || name === 'wake')) {
      // These switches remain driven until changed, including while paused.
      // They do not use the physical controller's minimum tap duration.
      if (name === 'wake') restore(40 + 128);
      setGameBoyButtons(sim, value);
      record();
      if (name === 'wake') dots(8);
    }
  }

  restore();
  return {
    current,
    apply(command: Command) {
      switch (command.type) {
        case 'reset':
          if (synthetic && command.scene !== undefined) break;
          if (preset === 'stripes') {
            boot[tileOperand] = 0x55;
            boot[paletteOperand] = 0xe6;
          }
          scene = command.scene ?? scene;
          restore();
          break;
        case 'control':
          control(command.name, command.value);
          break;
        case 'key':
          if (synthetic) break;
          if (command.down) pad.down(command.source, command.bit);
          else pad.up(command.source, true);
          record();
          break;
        case 'release':
          if (!synthetic) { pad.clear(); record(); }
          break;
        case 'step':
          if (stop) dots(8); // LCD stays disabled during this program.
          else {
            advance(dotsPerFrame, true);
            record();
          }
          break;
      }
      return current();
    }
  };
}
