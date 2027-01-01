// SPDX-License-Identifier: MIT
// One processor_run tick is one clock of the *board*. The replica can
// take many clocks per guest machine cycle. The calculator uses its measured
// microinstruction count because its implementation is word-parallel.
const boardClocks = new Map<string, number>([
  ['atari2600', 315e6 / 88 / 3 * 4], // four phases per NTSC 6507 clock
  ['apollo', 50e6],                  // gate delay, 2.048 MHz crystal
  ['pdp1', 50e6],                    // 250 ticks per 5 µs memory slot
  ['altair8800', 27e6],              // includes UART and panel timing
  ['i4004', 750000],
  ['ym2151', 3579545],
  ['hp35', 3500 * 115610 / 56262]   // 196 kHz / 56, on the supplied key script
]);

export function historicalHz(id: unknown) {
  return typeof id === 'string' ? boardClocks.get(id) : undefined;
}

export function historicalBatch(id: string, fallback: number) {
  const hz = historicalHz(id);
  return hz ? Math.max(fallback, Math.ceil(hz / 60)) : fallback;
}

// The cycle pin wraps every 86 seconds on a 50 MHz board. Extend that
// count for the startup overlay. Only a worker reset should release keys.
export class PanelClock {
  cycles = 0;
  private generation?: number;

  sample(pin: number, generation?: number) {
    const previous = this.cycles >>> 0;
    const reset = generation == null ? pin < previous : generation !== this.generation;
    this.generation = generation;
    this.cycles = reset ? pin : this.cycles + ((pin - previous) >>> 0);
    return reset;
  }
}

// Mode 2 lets the worker bound interactive calls on continuously clocked
// models and returns at VSYNC on Atari. For other calibrated boards the
// same wall-time limit replaces the short debug quantum (mode 1).
export function interactiveMode(id: string) {
  switch (id) {
    case 'atari2600': case 'apollo': case 'pdp1': case 'altair8800': return 2;
    default: return historicalHz(id) ? 0 : 1;
  }
}
