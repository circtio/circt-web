import type { GameBoyCheckpoint } from '../app/components/gameboy/lib/board';

export const demos = ['adder', 'gates', 'counter', 'cpu', 'mos6502', 'apple2', 'riscv', 'gameboy'] as const;
export type Demo = typeof demos[number];
export const titles: Record<Demo, string> = {
  adder: 'Full adder', gates: 'Logic gates', counter: '4-bit counter', cpu: '8-bit CPU',
  mos6502: 'MOS 6502', apple2: 'Apple II', riscv: 'RISC-V', gameboy: 'Game Boy'
};
export function isDemo(value: unknown): value is Demo {
  return demos.some(name => name === value);
}

export interface Sample {
  pins: Record<string, number>;
  ticks: number;
  pixels?: Uint8Array;
  text?: string;
}

export type Command =
  | { type: 'control'; name: string; value: number }
  | { type: 'inputs'; a: number; b: number; cin?: number }
  | { type: 'reset'; lhs?: number; rhs?: number; scene?: GameBoyCheckpoint }
  | { type: 'step' }
  | { type: 'key'; source: string; bit: number; down: boolean }
  | { type: 'release' };

export type Request = Command
  | { type: 'open'; demo: Demo }
  | { type: 'run'; enabled: boolean }
  | { type: 'presented' };

export type Reply =
  | { type: 'sample'; sample: Sample; history?: Sample[]; running: boolean; timed: boolean }
  | { type: 'error'; message: string };
