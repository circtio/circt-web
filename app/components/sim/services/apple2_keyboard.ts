import type { Execution } from '../runtime/machine_protocol';
import type { WasmIrSimulator } from '../runtime/wasm_ir_simulator';

// Set 2 make codes supported by the Apple II keyboard's ASCII lookup ROM.
const scanCodes = new Map<number, number>();
function mapKeys(keys: string, codes: number[]) {
  for (let i = 0; i < keys.length; i++) scanCodes.set(keys.charCodeAt(i), codes[i]);
}
mapKeys('ABCDEFGHIJKLMNOPQRSTUVWXYZ', [
  0x1c, 0x32, 0x21, 0x23, 0x24, 0x2b, 0x34, 0x33, 0x43, 0x3b, 0x42, 0x4b, 0x3a,
  0x31, 0x44, 0x4d, 0x15, 0x2d, 0x1b, 0x2c, 0x3c, 0x2a, 0x1d, 0x22, 0x35, 0x1a
]);
const digits = [0x45, 0x16, 0x1e, 0x26, 0x25, 0x2e, 0x36, 0x3d, 0x3e, 0x46];
const shifted = ')!@#$%^&*(';
mapKeys('0123456789', digits);
mapKeys(shifted, digits);
mapKeys(' \r\b\t\x1b\x7f\x15\x0b', [0x29, 0x5a, 0x66, 0x0d, 0x76, 0x71, 0x74, 0x75]);
const SHIFT = 0x12;
const RELEASE = 0xf0;
const SCANLINE_CYCLES = 65;

export function apple2KeySupported(key: number) {
  return scanCodes.has(key);
}

type Board = Pick<WasmIrSimulator, 'has_signal' | 'poke' | 'peek' | 'runner_run_cycles'>;

export function hasApple2Keyboard(sim: Pick<Board, 'has_signal'> | undefined, mode?: string) {
  return mode === 'apple2_special' && sim?.has_signal?.('ps2_clk') && sim.has_signal('ps2_data');
}

export function idleApple2Keyboard(sim: Pick<Board, 'poke'>) {
  // Idle-low would be seen as a falling edge by the synchronizer after reset.
  sim.poke('ps2_clk', 1);
  sim.poke('ps2_data', 1);
}

// The keyboard samples the data line on falling edges. A runner cycle already
// includes fourteen master clocks, enough for each synchronizer and decoder.
// Split only the requested cycles and retain any partial frame until resume.
export class Apple2Keyboard {
  private readonly codes: number[] = [];
  private phase = 0;
  private parity = 1;
  private shift = false;
  private pending = false;
  private held = 0;
  private readonly hasLatch: boolean;
  private readonly hasStrobe: boolean;

  constructor(readonly sim: Board) {
    this.hasLatch = sim.has_signal('k');
    this.hasStrobe = sim.has_signal('read_key');
    idleApple2Keyboard(sim);
  }

  private drive() {
    const bit = this.phase >> 1;
    if (!(this.phase & 1)) {
      const value = bit === 0 ? 0 : bit === 9 ? this.parity : bit === 10 ? 1
        : (this.codes[0] >> (bit - 1)) & 1;
      this.parity ^= value;
      this.sim.poke('ps2_data', value);
    }
    this.sim.poke('ps2_clk', 1 - (this.phase & 1));
  }

  run(count: number, key: number | undefined, out: Execution = {
    cycles_run: 0, key_cleared: false, text_dirty: false, speaker_toggles: 0
  }) {
    out.keyAccepted ??= false;
    const end = out.cycles_run + count;
    while (out.cycles_run < end) {
      if (!this.pending && !this.codes.length && !out.keyAccepted && key != null) {
        const code = scanCodes.get(key);
        if (code != null) {
          this.shift = shifted.includes(String.fromCharCode(key));
          if (this.shift) this.codes.push(SHIFT);
          this.codes.push(code);
        }
        out.keyAccepted = true;
      }
      const sending = this.codes.length > 0;
      if (sending) this.drive();
      // The RTL adapters lack the native key-cleared event. Look for the
      // physical read strobe only while a key is outstanding.
      const single = sending || (this.pending && !this.hasLatch);
      const batch = this.sim.runner_run_cycles(single ? 1 : end - out.cycles_run);
      if (!batch?.cycles_run) throw new Error('Apple II keyboard clock did not advance');
      out.cycles_run += batch.cycles_run;
      out.speaker_toggles += batch.speaker_toggles;
      out.text_dirty ||= batch.text_dirty;

      if (sending) {
        if (++this.phase < 22) continue;
        this.phase = 0;
        this.parity = 1;
        const code = this.codes.shift();
        idleApple2Keyboard(this.sim);
        if (code !== SHIFT && code !== RELEASE) {
          this.pending = true;
          this.held = 0;
          out.inputSent = true;
        }
      } else if (this.pending) {
        const cleared = this.hasLatch ? batch.key_cleared : this.hasStrobe ? this.sim.peek('read_key') === 1
          : (this.sim.peek('ram_addr') & 0xfff0) === 0xc010;
        // Verilator exposes only the shared video/CPU address. When video
        // owns the sampled bus a strobe can go unseen. Space deliveries by
        // one scanline in that case, without claiming the guest read the key.
        this.held += batch.cycles_run;
        if (!cleared && (this.hasLatch || this.hasStrobe || this.held < SCANLINE_CYCLES)) continue;
        this.pending = false;
        out.key_cleared ||= cleared;
        // Shift affects the combinational ASCII output. Keep it down until
        // the guest has acknowledged the key, even across a pause.
        if (this.shift) this.codes.push(RELEASE, SHIFT);
      }
    }
    return out;
  }
}
