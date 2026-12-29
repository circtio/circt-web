import { books } from './books/catalog';
import type { CheckResult } from './checks';
import type { GameBoyCheckpoint } from '../app/components/gameboy/lib/board';

export const demos = ['adder', 'gates', 'counter', 'register', 'alu', 'ram', 'pipeline', 'cpu', 'mos6502', 'apple2', 'riscv', 'gameboy'] as const;
export type Demo = typeof demos[number];
export const titles: Record<Demo, string> = {
  adder: 'Full adder', gates: 'Logic gates', counter: '4-bit counter', cpu: '8-bit CPU',
  register: '8-bit register', alu: '8-bit ALU', ram: '256-byte RAM', pipeline: 'Pipeline hazards',
  mos6502: 'MOS 6502', apple2: 'Apple II', riscv: 'RISC-V', gameboy: 'Game Boy'
};
export function isDemo(value: unknown): value is Demo {
  return demos.some(name => name === value);
}

/** Only keys in this catalog can change boot state. Never interpret a preset as a path. */
export const presets: Partial<Record<Demo, Record<string, string>>> = {
  cpu: { hash: 'Draw a hash', x: 'Draw an X' },
  mos6502: { absolute: 'Absolute jump' },
  apple2: { keyboard: 'Keyboard echo' },
  gameboy: { fetch: 'Instruction fetch', stop: 'STOP and wake', stripes: 'LCD stripes' },
  riscv: { registers: 'Register writes', store: 'UART store' }
};

for (const { demo, preset, title } of books) {
  const choices = presets[demo] ??= {};
  if (Object.hasOwn(choices, preset)) throw new Error('Duplicate program ' + demo + '/' + preset);
  choices[preset] = title;
}

export function isPreset(demo: Demo, preset: string): boolean {
  return preset === '' || Object.hasOwn(presets[demo] ?? {}, preset);
}

export type View = 'compact' | 'inspect' | 'cutaway';
export function isView(demo: Demo, view: string): view is View {
  return view === 'compact' || view === 'inspect' || (view === 'cutaway' && demo === 'gameboy');
}

export interface Sample {
  /** Intermediate clock edges from one command. Never includes framebuffers. */
  trace?: Sample[];
  pins: Record<string, number>;
  ticks: number;
  /** A finite observation window may end while the processor is running. */
  ended?: boolean;
  pixels?: Uint8Array;
  text?: string;
}

export function finished(sample: Sample) {
  return sample.ended || !!sample.pins.halted;
}

export type Command =
  | { type: 'control'; name: string; value: number }
  | { type: 'inputs'; a: number; b: number; cin?: number }
  | { type: 'reset'; lhs?: number; rhs?: number; scene?: GameBoyCheckpoint }
  | { type: 'step' }
  | { type: 'key'; source: string; bit: number; down: boolean }
  | { type: 'release' };

export type Condition = { signal: string; expected: number };
export type Stop = Condition & { reason: 'matched' | 'halted' | 'limit' | 'ended' };

export type Request = Command
  | ({ type: 'until' } & Condition)
  | { type: 'open'; demo: Demo; inspect?: boolean; preset?: string; checkpoint?: string; tick?: number; inputs?: Record<string, number> }
  | { type: 'restore' }
  | { type: 'checkpoint'; id: string }
  | { type: 'run'; enabled: boolean }
  | { type: 'presented' };

export type Reply =
  | { type: 'sample'; sample: Sample; history?: Sample[]; stop?: Stop; running: boolean; timed: boolean }
  | { type: 'error'; message: string };

/** Runs outside the interactive session. The host supplies no URLs or code. */
export type BenchRequest = { type: 'frames' } | { type: 'tests'; demo: Demo; preset: string; checkpoint?: string };
export type BenchReply =
  | { type: 'tests'; results: CheckResult[] }
  | { type: 'frames'; offset: number; frame: number; ticks: number; neutral: Uint8Array; right: Uint8Array }
  | { type: 'done' }
  | { type: 'error'; message: string };
