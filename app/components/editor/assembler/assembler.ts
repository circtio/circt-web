import { Context, type Encoder } from './context';
import { count, identifier, parseLine, stringData, type Statement } from './syntax';
import { programTarget } from './targets';
import { AssemblyError, type ProgramImage, type ProgramRow, type ProgramTarget } from './types';
import { cpu8, mos6502 } from './cpu8_6502';
import { lr35902 } from './gameboy';
import { rv32 } from './riscv';
import { sparc64 } from './sparc';
import { x86 } from './x86';

const encoders: Record<ProgramTarget['architecture'], Encoder> = { cpu8, mos6502, lr35902, rv32, sparc64, x86 };
// The editor assembles synchronously. Bound both the input and padding directives.
const maxBytes = 65536;
const dataSizes = new Map(Object.entries({
  db: 1, byte: 1, dw: 2, half: 2, short: 2, dd: 4, long: 4, dword: 4, dq: 8, xword: 8
}));

function padding(size: number, fill = 0) {
  if (size < 0 || size > maxBytes) throw new Error('Padding size must be between 0 and 65536 bytes.');
  return new Array<number>(size).fill(fill);
}

function directive(c: Context, op: string, args: string[], fixedWidth: boolean): number[] | null {
  const arch = c.target.architecture;
  switch (op) {
    case 'bits':
      count(args, 1);
      if (arch !== 'x86' || args[0] !== '16') throw new Error('Only BITS 16 on the x86 target is supported.');
      return [];
    case 'org': {
      count(args, 1);
      const next = c.value(args[0], true);
      if (next < 0 || next > (fixedWidth ? 0xffffffff : 0xffff)) throw new Error('Invalid origin address.');
      if (c.pc === c.origin) {
        c.pc = c.origin = next;
        return [];
      }
      if (next < c.pc) throw new Error('ORG cannot move backward over emitted bytes.');
      return padding(next - c.pc);
    }
    case 'align':
    case 'balign':
    case 'p2align': {
      count(args, 1);
      const n = c.value(args[0], true);
      const size = op === 'p2align' || (op === 'align' && arch === 'rv32') ? 2 ** n : n;
      if (!Number.isInteger(size) || size < 1 || size > maxBytes || (size & (size - 1))) {
        throw new Error('Alignment must be a power of two up to 65536 bytes.');
      }
      return padding((size - c.pc % size) % size);
    }
    case 'space':
    case 'skip':
    case 'zero':
    case 'resb':
      if (args.length !== 2 || op === 'resb' || op === 'zero') count(args, 1);
      return padding(c.value(args[0], true), args.length === 2 ? c.immediate(args[1]) : 0);
    case 'option':
      count(args, 1);
      if (arch !== 'rv32' || !['norvc', 'norelax'].includes(args[0])) throw new Error('Unsupported assembler option.');
      return [];
    case 'global':
    case 'globl':
      count(args, 1);
      if (!identifier.test(args[0])) throw new Error('Expected a symbol name.');
      if (c.final) c.value(args[0]);
      return [];
    case 'text':
    case 'data':
    case 'rodata':
      count(args, 0);
      return [];
    case 'section':
      count(args, 1);
      if (!/^\.(?:text|data|rodata)$/.test(args[0])) throw new Error('Only flat text and data sections are supported.');
      return [];
  }
  const quoted = ['ascii', 'asciz', 'string'].includes(op);
  const size = op === 'word' ? (fixedWidth ? 4 : 2) : quoted ? 1 : dataSizes.get(op);
  if (!size) return null;
  if (!args.length) throw new Error('Expected data after the directive.');
  const bytes: number[] = [];
  for (const arg of args) {
    const string = size === 1 ? stringData(arg) : null;
    if (string) {
      for (const byte of string) bytes.push(byte);
      if (quoted && op !== 'ascii') bytes.push(0);
    } else {
      if (quoted) throw new Error('Expected a quoted string.');
      const n = c.big(arg);
      const bits = BigInt(size * 8);
      if (c.final && (n < -(1n << (bits - 1n)) || n >= 1n << bits)) {
        throw new Error(`Value does not fit in ${bits}-bit data.`);
      }
      for (let i = 0; i < size; i++) {
        const shift = (arch === 'sparc64' ? size - i - 1 : i) * 8;
        bytes.push(Number((n >> BigInt(shift)) & 255n));
      }
    }
  }
  return bytes;
}

type Line = Statement & { line: number };

function parse(source: string, target: ProgramTarget) {
  const lines: Line[] = [];
  const names = new Set<string>();
  for (const [index, text] of source.split(/\r\n?|\n/).entries()) {
    try {
      const s = parseLine(text, target.architecture);
      if (!s.op && !s.label) continue;
      const equ = s.op === '.equ' || s.op === 'equ';
      if (equ) count(s.args, 2);
      const name = equ ? s.args[0] : s.label;
      if (name !== undefined) {
        if (!identifier.test(name) || name === '.' || (equ && s.label)) throw new Error('Invalid symbol name.');
        if (names.has(name)) throw new Error(`Duplicate symbol “${name}”.`);
        names.add(name);
      }
      lines.push({ ...s, line: index + 1 });
    } catch (e) {
      throw new AssemblyError(index + 1, e instanceof Error ? e.message : String(e));
    }
  }
  return lines;
}

export function assemble(runnerId: string, source: string): ProgramImage {
  const target = programTarget(runnerId);
  if (!target) throw new AssemblyError(1, 'Select a board with a supported instruction set.');
  if (source.length > 256 * 1024) throw new AssemblyError(1, 'Source exceeds the 262,144-character limit.');
  const lines = parse(source, target);
  const symbols = new Map<string, number>();
  const { architecture: arch, base } = target;
  const fixedWidth = arch === 'rv32' || arch === 'sparc64';
  const addressLimit = fixedWidth ? 0x100000000 : 0x10000;
  const bytes: number[] = [];
  const rows: ProgramRow[] = [];
  let entry: number | undefined;
  let final = false;
  let unstableLine = 1;
  // A forward reference can change an instruction's width, e.g. a zero-page
  // load or a short jump. Repeat layout until label addresses stop changing.
  for (let pass = 0; pass < 16; pass++) {
    const c = new Context(target, symbols, final);
    let changed = false;
    for (const { line, label, op, args } of lines) {
      try {
        const equ = op === '.equ' || op === 'equ';
        const name = equ ? args[0] : label;
        if (name) {
          const value = equ ? c.value(args[1], true) : c.pc;
          if (symbols.get(name) !== value) {
            changed = true;
            unstableLine = line;
          }
          symbols.set(name, value);
        }
        if (!op || equ) continue;
        const data = directive(c, op.replace(/^\./, ''), args, fixedWidth);
        const encoded = data ?? encoders[arch](c, op, args);
        if (!data && fixedWidth && final && c.pc % 4) throw new Error('Align this instruction to four bytes.');
        if (c.pc + encoded.length > addressLimit) throw new Error('Program exceeds the target address space.');
        if (c.pc + encoded.length - c.origin > maxBytes) throw new Error('Image exceeds the 65536-byte size limit.');
        if (final && encoded.length) {
          const address = base + c.pc;
          if (!data) entry ??= address;
          const size = !data && fixedWidth ? 4 : encoded.length;
          for (let i = 0; i < encoded.length; i += size) {
            rows.push({ line, offset: bytes.length + i, address: address + i, size, kind: data ? 'data' : 'instruction' });
          }
          for (const byte of encoded) bytes.push(byte);
        }
        c.pc += encoded.length;
      } catch (e) {
        throw new AssemblyError(line, e instanceof Error ? e.message : String(e));
      }
    }
    if (final) {
      if (entry === undefined) throw new AssemblyError(lines.at(-1)?.line ?? 1, 'Add at least one instruction.');
      return {
        target, source, bytes: Uint8Array.from(bytes), origin: c.origin, address: base + c.origin,
        entry, rows, symbols: Object.fromEntries(symbols)
      };
    }
    final = !changed;
  }
  throw new AssemblyError(unstableLine, 'Label addresses did not stabilize. Check for circular size dependencies.');
}
