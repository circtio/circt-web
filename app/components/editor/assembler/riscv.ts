import { CSR_NAMES } from '../../riscv/lib/riscv_disasm';
import { little32, type Context, type Encoder } from './context';
import { count, unknown } from './syntax';

const abi = 'zero ra sp gp tp t0 t1 t2 s0 s1 a0 a1 a2 a3 a4 a5 a6 a7 s2 s3 s4 s5 s6 s7 s8 s9 s10 s11 t3 t4 t5 t6'.split(' ');
const csrNumbers = new Map(Object.entries(CSR_NAMES).map(([n, name]) => [name, Number(n)]));
const fixed = new Map(Object.entries({
  nop: 0x13, ret: 0x8067, ecall: 0x73, ebreak: 0x100073, wfi: 0x10500073,
  mret: 0x30200073, sret: 0x10200073, fence: 0x0ff0000f, 'fence.i': 0x100f
}));
const alu = ['add', 'sll', 'slt', 'sltu', 'xor', 'srl', 'or', 'and'];
const mulDiv = ['mul', 'mulh', 'mulhsu', 'mulhu', 'div', 'divu', 'rem', 'remu'];
const immediate = ['addi', 'slli', 'slti', 'sltiu', 'xori', 'srli', 'ori', 'andi'];
const branch = new Map(Object.entries({ beq: 0, bne: 1, blt: 4, bge: 5, bltu: 6, bgeu: 7 }));
const reversed = new Map(Object.entries({ bgt: 'blt', ble: 'bge', bgtu: 'bltu', bleu: 'bgeu' }));
const load = new Map(Object.entries({ lb: 0, lh: 1, lw: 2, lbu: 4, lhu: 5 }));
const store = ['sb', 'sh', 'sw'];
const csrOps = new Map(Object.entries({ csrrw: 1, csrrs: 2, csrrc: 3, csrrwi: 5, csrrsi: 6, csrrci: 7 }));

function reg(text: string) {
  const name = text.trim().toLowerCase();
  if (name === 'fp') return 8;
  if (/^x(?:[0-9]|[12]\d|3[01])$/.test(name)) return Number(name.slice(1));
  const i = abi.indexOf(name);
  if (i < 0) throw new Error(`Expected a register, got “${text}”.`);
  return i;
}

function address(c: Context, text: string) {
  const m = /^(.*)\(([^()]+)\)$/.exec(text);
  if (!m) throw new Error('Expected offset(register), e.g. 4(sp).');
  return { base: reg(m[2]), offset: c.signed(m[1].trim() || '0', 12) };
}

function iType(opcode: number, rd: number, fn: number, rs1: number, imm: number) {
  return little32(opcode | rd << 7 | fn << 12 | rs1 << 15 | imm << 20);
}

// The low 12 bits of ADDI/JALR are signed. Round before splitting at bit 12.
function pair(destination: number, value: number, relative: boolean, jump: boolean) {
  const base = jump && !destination ? 6 : destination;
  const upper = ((value + 0x800) & ~0xfff) | base << 7 | (relative ? 0x17 : 0x37);
  const low = (value << 20) >> 20;
  if (!relative && (value | 0) === low) return iType(0x13, destination, 0, 0, low);
  if (!relative && !low) return little32(upper);
  return [...little32(upper), ...iType(jump ? 0x67 : 0x13, destination, 0, base, low)];
}

export const rv32: Encoder = (c, op, args) => {
  const code = fixed.get(op);
  if (code !== undefined) {
    count(args, 0);
    return little32(code);
  }
  const [a, b, d] = args;
  if (op === 'li' || op === 'la') {
    count(args, 2);
    return pair(reg(a), op === 'la' ? c.unsigned(b, 32) - c.pc : c.immediate(b, 32), op === 'la', false);
  }
  if (op === 'lui' || op === 'auipc') {
    count(args, 2);
    return little32((op === 'lui' ? 0x37 : 0x17) | reg(a) << 7 | c.immediate(b, 20) << 12);
  }
  if (op === 'mv' || op === 'not' || op === 'seqz') {
    count(args, 2);
    return iType(0x13, reg(a), op === 'mv' ? 0 : op === 'not' ? 4 : 3, reg(b), op === 'mv' ? 0 : op === 'not' ? -1 : 1);
  }
  if (op === 'neg' || op === 'snez' || op === 'sgtz' || op === 'sltz') {
    count(args, 2);
    const mnemonic = op === 'neg' ? 'sub' : op === 'snez' ? 'sltu' : 'slt';
    return rv32(c, mnemonic, op === 'sltz' ? [a, b, 'zero'] : [a, 'zero', b]);
  }
  const f3 = alu.indexOf(op);
  const m = mulDiv.indexOf(op);
  if (f3 >= 0 || m >= 0 || op === 'sub' || op === 'sra') {
    count(args, 3);
    const fn = f3 >= 0 ? f3 : m >= 0 ? m : op === 'sub' ? 0 : 5;
    const f7 = f3 >= 0 ? 0 : m >= 0 ? 1 : 0x20;
    return iType(0x33, reg(a), fn, reg(b), reg(d) | f7 << 5);
  }
  const fn = op === 'srai' ? 5 : immediate.indexOf(op);
  if (fn !== -1) {
    count(args, 3);
    const imm = fn === 1 || fn === 5 ? c.unsigned(d, 5) : c.signed(d, 12);
    return iType(0x13, reg(a), fn, reg(b), imm | (op === 'srai' ? 0x400 : 0));
  }
  const ld = load.get(op);
  const st = store.indexOf(op);
  if (ld !== undefined || st >= 0) {
    count(args, 2);
    const { base, offset } = address(c, b);
    if (ld !== undefined) return iType(3, reg(a), ld, base, offset);
    return little32(0x23 | (offset & 31) << 7 | st << 12 | base << 15 | reg(a) << 20 | (offset >> 5) << 25);
  }
  if (op === 'call' || op === 'tail') {
    count(args, 1);
    return pair(op === 'call' ? 1 : 0, c.relative(a, 0, 32, 4), true, true);
  }
  if (op === 'j' || op === 'jal') {
    if (op === 'j' || args.length !== 2) count(args, 1);
    const rd = args.length === 2 ? reg(a) : op === 'jal' ? 1 : 0;
    const n = c.relative(args.at(-1)!, 0, 21, 4);
    return little32(0x6f | rd << 7 | (n & 0xff000) | (n & 0x800) << 9 | (n & 0x7fe) << 20 | (n & 0x100000) << 11);
  }
  if (op === 'jr' || op === 'jalr') {
    if (op === 'jr' || args.length === 1) {
      count(args, 1);
      return iType(0x67, op === 'jr' ? 0 : 1, 0, reg(a), 0);
    }
    if (args.length === 3) return iType(0x67, reg(a), 0, reg(b), c.signed(d, 12));
    count(args, 2);
    const { base, offset } = address(c, b);
    return iType(0x67, reg(a), 0, base, offset);
  }
  if (/^b(eq|ne|lt|le|gt|ge)z$/.test(op)) {
    count(args, 2);
    return rv32(c, op.slice(0, -1), [a, 'zero', b]);
  }
  const reverse = reversed.get(op);
  if (reverse) {
    count(args, 3);
    return rv32(c, reverse, [b, a, d]);
  }
  const cond = branch.get(op);
  if (cond !== undefined) {
    count(args, 3);
    const n = c.relative(d, 0, 13, 4);
    return little32(0x63 | (n & 0x800) >> 4 | (n & 0x1e) << 7 | cond << 12 |
      reg(a) << 15 | reg(b) << 20 | (n & 0x7e0) << 20 | (n & 0x1000) << 19);
  }
  if (op === 'csrr') {
    count(args, 2);
    return rv32(c, 'csrrs', [a, b, 'zero']);
  }
  if (/^csr[wsc]i?$/.test(op)) {
    count(args, 2);
    return rv32(c, 'csrr' + op.slice(3), ['zero', a, b]);
  }
  const csr = csrOps.get(op);
  if (csr !== undefined) {
    count(args, 3);
    const number = csrNumbers.get(b.toLowerCase()) ?? c.unsigned(b, 12);
    return iType(0x73, reg(a), csr, csr >= 5 ? c.unsigned(d, 5) : reg(d), number);
  }
  unknown(op);
};
