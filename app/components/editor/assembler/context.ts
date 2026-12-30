import { expression } from './syntax';
import type { ProgramTarget } from './types';

export type Encoder = (c: Context, op: string, args: string[]) => number[];

export function little16(value: number) {
  return [value & 255, (value >> 8) & 255];
}

export function little32(value: number) {
  return [...little16(value), ...little16(value >>> 16)];
}

/** Range checks run after layout, once forward references have real addresses. */
export class Context {
  pc: number;
  origin: number;
  constructor(
    readonly target: ProgramTarget,
    readonly symbols: Map<string, number>,
    readonly final: boolean
  ) {
    this.pc = this.origin = target.origin;
  }

  big(text: string, requireSymbols = this.final, provisional = 0) {
    return expression(text, this.target.architecture, this.pc, this.origin, this.symbols, requireSymbols) ?? BigInt(provisional);
  }

  value(text: string, requireSymbols = this.final, provisional = 0) {
    const n = Number(this.big(text, requireSymbols, provisional));
    if (!Number.isSafeInteger(n)) throw new Error('Value is too large for an operand.');
    return n;
  }

  range(n: number, min: number, max: number, what: string) {
    if (this.final && (n < min || n > max)) {
      throw new Error(`${what} must be between ${min} and ${max}, got ${n}.`);
    }
    return n;
  }

  unsigned(text: string, bits = 8) {
    return this.range(this.value(text), 0, 2 ** bits - 1, `${bits}-bit value`);
  }

  signed(text: string, bits = 8) {
    return this.range(this.value(text), -(2 ** (bits - 1)), 2 ** (bits - 1) - 1, `Signed ${bits}-bit value`);
  }

  immediate(text: string, bits = 8) {
    const n = this.range(this.value(text), -(2 ** (bits - 1)), 2 ** bits - 1, `${bits}-bit value`);
    return n < 0 ? n + 2 ** bits : n;
  }

  relative(text: string, length: number, bits = 8, align = 1) {
    const offset = this.value(text) - this.pc - length;
    if (this.final && offset % align !== 0) throw new Error(`Target must be aligned to ${align} bytes.`);
    return this.range(offset, -(2 ** (bits - 1)), 2 ** (bits - 1) - 1, `${bits}-bit branch offset`);
  }
}
