import { little32, type Context, type Encoder } from './context';
import { count, unknown } from './syntax';

const fixed = new Map(Object.entries({
  nop: 0x01000000, ret: 0x81c7e008, retl: 0x81c3e008, restore: 0x81e80000, save: 0x81e00000
}));
const branch = new Map(Object.entries({
  bn: 0, be: 1, bz: 1, ble: 2, bl: 3, bleu: 4, bcs: 5, blu: 5, bneg: 6, bvs: 7,
  ba: 8, b: 8, bne: 9, bnz: 9, bg: 10, bge: 11, bgu: 12, bcc: 13, bgeu: 13, bpos: 14, bvc: 15
}));
const arithmetic = new Map(Object.entries({
  add: 0, and: 1, or: 2, xor: 3, sub: 4, andn: 5, orn: 6, xnor: 7,
  addx: 8, mulx: 9, umul: 10, smul: 11, subx: 12, udivx: 13, udiv: 14, sdiv: 15,
  addcc: 16, andcc: 17, orcc: 18, xorcc: 19, subcc: 20, andncc: 21, orncc: 22, xnorcc: 23,
  sll: 0x25, srl: 0x26, sra: 0x27, sllx: 0x25, srlx: 0x26, srax: 0x27,
  sdivx: 0x2d, save: 0x3c, restore: 0x3d
}));
const memory = new Map(Object.entries({
  ld: 0, lduw: 0, ldub: 1, lduh: 2, ldd: 3, st: 4, stw: 4, stb: 5, sth: 6, std: 7,
  ldsw: 8, ldsb: 9, ldsh: 10, ldx: 11, ldstub: 13, stx: 14, swap: 15
}));

function word(n: number) {
  return little32(n).reverse();
}

function reg(text: string) {
  const name = text.toLowerCase();
  if (name === '%sp') return 14;
  if (name === '%fp') return 30;
  const m = /^%([goli])([0-7])$/.exec(name);
  if (m) return 'goli'.indexOf(m[1]) * 8 + Number(m[2]);
  if (/^%r(?:[0-9]|[12]\d|3[01])$/.test(name)) return Number(name.slice(2));
  throw new Error(`Expected a SPARC register, got “${text}”.`);
}

function operand(c: Context, text: string, shiftBits = 0) {
  if (text.startsWith('%') && !/^%(?:hi|lo)\(/i.test(text)) return reg(text);
  return 0x2000 | (shiftBits ? c.unsigned(text, shiftBits) : c.signed(text, 13) & 0x1fff);
}

function address(c: Context, text: string) {
  const m = /^(%\w+)\s*(?:([+-])\s*(.+))?$/.exec(text.trim());
  if (!m) throw new Error('Expected a register with optional displacement, e.g. %g1 + 8.');
  return (reg(m[1]) << 14) | (m[2] ? operand(c, (m[2] === '-' ? '-' : '') + m[3]) : 0);
}

export const sparc64: Encoder = (c, op, args) => {
  const [a, b, d] = args;
  const code = fixed.get(op);
  if (code !== undefined && !args.length) return word(code);
  if (op === 'sethi' || op === 'set') {
    count(args, 2);
    const rd = reg(b);
    if (op === 'sethi') return word(0x01000000 | rd << 25 | c.unsigned(a, 22));
    const n = c.immediate(a, 32);
    if (n < 4096) return sparc64(c, 'mov', [String(n), b]);
    const hi = word(0x01000000 | rd << 25 | n >>> 10);
    return n & 1023 ? [...hi, ...sparc64(c, 'or', [b, String(n & 1023), b])] : hi;
  }
  if (op === 'call') {
    count(args, 1);
    return word(0x40000000 | (c.relative(a, 0, 32, 4) >> 2) & 0x3fffffff);
  }
  const cond = branch.get(op.replace(/\.a$/, ''));
  if (cond !== undefined) {
    count(args, 1);
    const disp = c.relative(a, 0, 24, 4) >> 2;
    return word(0x00800000 | cond << 25 | (op.endsWith('.a') ? 1 << 29 : 0) | (disp & 0x3fffff));
  }
  if (op === 'jmp' || op === 'jmpl') {
    count(args, op === 'jmp' ? 1 : 2);
    return word(0x81c00000 | (op === 'jmp' ? 0 : reg(b) << 25) | address(c, a));
  }
  if (op === 'rd') {
    count(args, 2);
    const m = /^%asr(\d+)$/i.exec(a);
    if (!m || Number(m[1]) > 31) throw new Error('Expected %asr0 through %asr31.');
    return word(0x81400000 | reg(b) << 25 | Number(m[1]) << 14);
  }
  const mem = memory.get(op);
  if (mem !== undefined) {
    count(args, 2);
    const store = op.startsWith('st');
    const ptr = store ? b : a;
    if (!/^\[.+\]$/.test(ptr)) throw new Error('Enclose the address in brackets.');
    return word(0xc0000000 | reg(store ? a : b) << 25 | mem << 19 | address(c, ptr.slice(1, -1)));
  }
  if (op === 'cmp' || op === 'mov') {
    count(args, 2);
    return op === 'cmp' ? sparc64(c, 'subcc', [a, b, '%g0']) : sparc64(c, 'or', ['%g0', a, b]);
  }
  if (op === 'clr' || op === 'tst') {
    count(args, 1);
    return op === 'clr' ? sparc64(c, 'mov', ['%g0', a]) : sparc64(c, 'orcc', [a, '%g0', '%g0']);
  }
  if (/^(inc|dec)(cc)?$/.test(op)) {
    if (args.length !== 2) count(args, 1);
    const name = (op.startsWith('inc') ? 'add' : 'sub') + (op.endsWith('cc') ? 'cc' : '');
    return sparc64(c, name, [b ?? a, b ? a : '1', b ?? a]);
  }
  const fn = arithmetic.get(op);
  if (fn !== undefined) {
    count(args, 3);
    const shift = fn >= 0x25 && fn <= 0x27;
    const wide = shift && op.endsWith('x');
    const rhs = operand(c, b, !shift ? 0 : wide ? 6 : 5);
    return word(0x80000000 | reg(d) << 25 | fn << 19 | reg(a) << 14 | (wide ? 0x1000 : 0) | rhs);
  }
  unknown(op);
};
