export interface ProgramTarget {
  id: string;
  architecture: 'cpu8' | 'mos6502' | 'lr35902' | 'rv32' | 'sparc64' | 'x86';
  label: string;
  fileName: string;
  sample: string;
  help: string;
  /** Default logical address and physical base of the address space. */
  origin: number;
  base: number;
}

/** One machine instruction or one data directive. A pseudo-op can have several rows. */
export interface ProgramRow {
  line: number;
  offset: number;
  address: number;
  size: number;
  kind: 'instruction' | 'data';
}

export interface ProgramImage {
  target: ProgramTarget;
  source: string;
  bytes: Uint8Array;
  /** Logical origin used by labels. */
  origin: number;
  /** Physical load address and address of the first instruction. */
  address: number;
  entry: number;
  rows: ProgramRow[];
  symbols: Record<string, number>;
}

export class AssemblyError extends Error {
  constructor(readonly line: number, message: string) {
    super(message);
    this.name = 'AssemblyError';
  }
}
