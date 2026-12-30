import { MOS6502_MNEMONICS } from '../../apple2/lib/mos6502_disasm';
import { little16, type Encoder } from './context';
import { count, unknown } from './syntax';

const singles = new Map(Object.entries({ nop: 0, ret: 0xd0, hlt: 0xf0, not: 0xf2 }));
const nibbles = new Map(Object.entries({ add: 3, sub: 4, and: 5, or: 6, xor: 7, div: 14 }));
const direct = new Map(Object.entries({ call: 0xc0, mul: 0xf1, cmp: 0xf3 }));
const branches = new Map(Object.entries({ jz: 0x80, jnz: 0x90, jmp: 0xb0 }));
const longBranches = new Map(Object.entries({ jz: 0xf8, jnz: 0xfa, jmp: 0xf9 }));

// CPU8 has no generic extended ALU form. Only LDA/STA and CALL reserve
// nibble encodings for following operand bytes. Long branches are high-first.
export const cpu8: Encoder = (c, op, args) => {
  const single = singles.get(op);
  if (single !== undefined) {
    count(args, 0);
    return [single];
  }
  const branch = op.replace(/_long$/, '');
  if (branches.has(branch)) {
    count(args, 1);
    const target = c.unsigned(args[0], 16);
    if (op === branch && target < 16) return [branches.get(branch)! | target];
    return [longBranches.get(branch)!, target >> 8, target & 255];
  }
  if (op === 'ldi') {
    count(args, 1);
    return [0xa0, c.immediate(args[0].replace(/^#/, ''))];
  }
  if (op === 'lda' || op === 'sta') {
    count(args, 1);
    const code = op === 'lda' ? 0x10 : 0x20;
    const pointer = /^\[([^,]+),([^,]+)\]$/.exec(args[0]);
    if (pointer) return [code, c.unsigned(pointer[1]), c.unsigned(pointer[2])];
    const addr = c.unsigned(args[0]);
    if (addr >= 2 && addr < 16) return [code | addr];
    return [code | 1, addr];
  }
  const nibble = nibbles.get(op);
  const byte = direct.get(op);
  if (nibble === undefined && byte === undefined) unknown(op);
  count(args, 1);
  return nibble === undefined ? [byte!, c.unsigned(args[0])] : [(nibble << 4) | c.unsigned(args[0], 4)];
};

const mosCodes = new Map<string, Map<string, number>>();
for (const [code, [name, mode]] of Object.entries(MOS6502_MNEMONICS)) {
  const op = name.toLowerCase();
  if (!mosCodes.has(op)) mosCodes.set(op, new Map());
  mosCodes.get(op)!.set(mode, Number(code));
}

export const mos6502: Encoder = (c, op, args) => {
  const codes = mosCodes.get(op);
  if (!codes) unknown(op);
  function emit(mode: string, ...operands: number[]) {
    const code = codes?.get(mode);
    if (code === undefined) throw new Error(`Invalid addressing mode for ${op.toUpperCase()}.`);
    return [code, ...operands];
  }
  if (!args.length) return emit(codes.has('acc') ? 'acc' : 'imp');
  const [arg, index] = args;
  if (args.length === 1) {
    if (codes.has('rel')) return emit('rel', c.relative(arg, 2) & 255);
    if (codes.has('acc') && /^a$/i.test(arg)) return emit('acc');
    if (arg.startsWith('#')) return emit('imm', c.immediate(arg.slice(1)));
    const indirectX = /^\((.+),\s*x\s*\)$/i.exec(arg);
    if (indirectX) return emit('indx', c.unsigned(indirectX[1]));
    if (arg.startsWith('(') && arg.endsWith(')')) return emit('ind', ...little16(c.unsigned(arg, 16)));
  } else {
    count(args, 2);
    if (!/^[xy]$/i.test(index)) throw new Error('Use X or Y as the index register.');
    if (/^\(.+\)$/.test(arg)) {
      if (!/^y$/i.test(index)) throw new Error('Use (addr,X) for indexed-indirect addressing.');
      return emit('indy', c.unsigned(arg));
    }
  }
  const suffix = index?.toLowerCase() ?? '';
  const addr = c.unsigned(arg, 16);
  if (addr <= 255 && codes.has('zp' + suffix)) return emit('zp' + suffix, addr);
  return emit('abs' + suffix, ...little16(addr));
};
