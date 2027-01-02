import type { BootMedia } from '../../ao486/pc';
import type { resolveRunnerIoConfig } from '../../runner/lib/io_config';
import type { WasmIrSimulator } from './wasm_ir_simulator';

export type IoConfig = ReturnType<typeof resolveRunnerIoConfig>;

export interface MachineInit {
  preset: Record<string, unknown>;
  baseURL: string;
  pcMedia?: BootMedia;
  names: string[];
  clocks: string[];
  transferChunkBytes?: number;
  traceEnabled?: boolean;
}

export interface MachineMetadata {
  backend: string;
  features: Record<string, boolean>;
  runner: ReturnType<WasmIrSimulator['runner_kind']>;
  runnerMode: boolean;
  memoryMode: ReturnType<WasmIrSimulator['memory_mode']>;
  inputNames: string[];
  outputNames: string[];
  names: string[];
  registers: number;
  signalCount: number;
  clocks: [string, string][];
  io: { enabled: boolean; ioConfig: IoConfig; baseRomBytes: Uint8Array | null };
  watches: string[];
  log: string[];
}

export interface Breakpoint { name: string; value: bigint }
export interface MachineProgram {
  id: string;
  address: number;
  entry: number;
  bytes: Uint8Array;
}
export interface SourcePoint { address: number; core: number }
export type SourceRun =
  | { addresses: number[]; resume?: boolean }
  | { start: number; instructionBits: Uint8Array; resume: true };

export interface Advance {
  source?: SourceRun;
  type: 'advance';
  count: number;
  clock: string | null;
  key?: number;
  breakpoints?: Breakpoint[];
  interactive?: boolean;
}

export interface Execution {
  /** Physical board events advanced before the next monitored clock. */
  pendingClock?: boolean;
  sourceHit?: SourcePoint;
  cycles_run: number;
  key_cleared: boolean;
  /** A serialized keyboard may accept a host byte before the guest reads it. */
  keyAccepted?: boolean;
  /** The last bit of a host key has reached the board. */
  inputSent?: boolean;
  speaker_toggles: number;
  text_dirty: boolean;
  /** This finite guest reached its status store or the hardware stopped. */
  finished?: 'passed' | 'failed' | 'timeout';
  hit?: { signal: string; value: bigint };
}

export interface UartTail { length: number; bytes: Uint8Array }

export interface Snapshot {
  processorVariant?: number;
  /** Immutable panel, video or sample bytes captured with these pins. */
  retroPanel?: Uint8Array;
  localMedia?: boolean;
  /** AXI memory through the active NVDLA workload's final output. */
  dlaMemory?: Uint8Array;
  programPCs?: number[];
  sound?: number;
  uart?: UartTail;
  signals: Uint32Array;
  trace: { enabled: boolean; changes: number; vcd: string };
}

export type MachineCommand =
  | { type: 'boot' }
  | { type: 'program'; program: MachineProgram }
  | { type: 'reset'; releaseCycles?: number; variant?: number; digitImage?: Uint8Array; media?: Uint8Array | null }
  | { type: 'panelInput'; word: number }
  | { type: 'trace'; action: 'start' | 'stop' | 'clear' }
  | { type: 'vcd' }
  | { type: 'input'; bytes: Uint8Array }
  | { type: 'read' | 'screen'; offset: number; length: number; mapped: boolean; addressSpace?: number }
  | { type: 'write'; address: number; value: number; mapped: boolean }
  | { type: 'load'; offset: number; bytes: Uint8Array; rom: boolean }
  | { type: 'resetVector'; address: number }
  | Advance;

export interface MachineResult {
  error?: string;
  metadata?: MachineMetadata;
  bytes?: Uint8Array;
  ok?: boolean;
  vcd?: string;
  snapshot?: Snapshot;
  execution?: Execution;
}
