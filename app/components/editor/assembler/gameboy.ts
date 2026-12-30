import { little16, type Context, type Encoder } from './context';
import { count, unknown } from './syntax';

const simple = new Map(Object.entries({
  nop: 0, rlca: 0x07, rrca: 0x0f, rla: 0x17, rra: 0x1f,
  daa: 0x27, cpl: 0x2f, scf: 0x37, ccf: 0x3f, halt: 0x76,
  reti: 0xd9, di: 0xf3, ei: 0xfb
}));
const regs = ['b', 'c', 'd', 'e', 'h', 'l', '[hl]', 'a'];
const pairs = ['bc', 'de', 'hl', 'sp'];
const alu = ['add', 'adc', 'sub', 'sbc', 'and', 'xor', 'or', 'cp'];
const rotate = ['rlc', 'rrc', 'rl', 'rr', 'sla', 'sra', 'swap', 'srl'];
const conditions = ['nz', 'z', 'nc', 'c'];

function indirect(s: string) {
  if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('(') && s.endsWith(')'))) {
    return s.slice(1, -1).trim();
  }
  return null;
}

function normalize(s: string) {
  const address = indirect(s);
  return (address === null ? s : '[' + address.replace(/\s+/g, '') + ']').toLowerCase();
}

function load(c: Context, op: string, args: string[]) {
  count(args, 2);
  const [dst, src] = args.map(normalize);
  const d = regs.indexOf(dst);
  const s = regs.indexOf(src);
  const pair = pairs.indexOf(dst);
  const store = src === 'a';
  const address = indirect(args[store ? 0 : 1]);
  if (op === 'ldh') {
    if (address === null || (!store && dst !== 'a')) throw new Error('LDH requires A and a high-memory address.');
    if (/^c$/i.test(address)) return [store ? 0xe2 : 0xf2];
    const n = c.value(address);
    const low = c.range(n >= 0xff00 ? n - 0xff00 : n, 0, 255, 'LDH offset');
    return [store ? 0xe0 : 0xf0, low];
  }
  if (d !== -1 && s !== -1) {
    if (d === 6 && s === 6) throw new Error('LD cannot copy memory to memory.');
    return [0x40 + 8 * d + s];
  }
  if (address !== null && (store || dst === 'a')) {
    const ptr = store ? dst : src;
    const k = ['[bc]', '[de]', '[hl+]', '[hl-]'].indexOf(ptr);
    if (k !== -1) return [(store ? 0x02 : 0x0a) + 16 * k];
    if (ptr === '[c]') return [store ? 0xe2 : 0xf2];
    return [store ? 0xea : 0xfa, ...little16(c.unsigned(address, 16))];
  }
  if (indirect(args[0]) !== null && src === 'sp') return [0x08, ...little16(c.unsigned(indirect(args[0])!, 16))];
  if (dst === 'sp' && src === 'hl') return [0xf9];
  if (dst === 'hl' && /^sp\s*[+-]/.test(src)) return [0xf8, c.signed(args[1].slice(2)) & 255];
  if (indirect(args[1]) === null) {
    if (d !== -1) return [0x06 + 8 * d, c.immediate(args[1])];
    if (pair !== -1) return [0x01 + 16 * pair, ...little16(c.immediate(args[1], 16))];
  }
  throw new Error('Invalid LD operands.');
}

export const lr35902: Encoder = (c, op, args) => {
  const code = simple.get(op);
  if (code !== undefined || op === 'stop') {
    count(args, 0);
    return code === undefined ? [0x10, 0] : [code];
  }
  if (op === 'ld' || op === 'ldh') return load(c, op, args);
  const first = args.length ? normalize(args[0]) : '';
  const reg = regs.indexOf(first);
  const pair = pairs.indexOf(first);
  if (op === 'inc' || op === 'dec') {
    count(args, 1);
    if (reg !== -1) return [(op === 'inc' ? 4 : 5) + 8 * reg];
    if (pair !== -1) return [(op === 'inc' ? 3 : 11) + 16 * pair];
    throw new Error('Expected a register, register pair or [HL].');
  }
  if (op === 'push' || op === 'pop') {
    count(args, 1);
    const index = ['bc', 'de', 'hl', 'af'].indexOf(first);
    if (index === -1) throw new Error('Expected BC, DE, HL or AF.');
    return [(op === 'push' ? 0xc5 : 0xc1) + 16 * index];
  }
  const operation = alu.indexOf(op);
  if (operation !== -1) {
    if (args.length === 2 && op === 'add') {
      if (first === 'sp') return [0xe8, c.signed(args[1]) & 255];
      const src = pairs.indexOf(normalize(args[1]));
      if (first === 'hl' && src !== -1) return [0x09 + 16 * src];
    }
    if (args.length !== 2 || first !== 'a') count(args, 1);
    const value = args.at(-1)!;
    const index = regs.indexOf(normalize(value));
    if (index !== -1) return [0x80 + operation * 8 + index];
    return [0xc6 + operation * 8, c.immediate(value)];
  }
  const rot = rotate.indexOf(op);
  const bit = ['bit', 'res', 'set'].indexOf(op);
  if (rot !== -1 || bit !== -1) {
    count(args, rot !== -1 ? 1 : 2);
    const index = regs.indexOf(normalize(args.at(-1)!));
    if (index === -1) throw new Error('Expected an 8-bit register or [HL].');
    const group = rot !== -1 ? rot : 8 * (bit + 1) + c.unsigned(args[0], 3);
    return [0xcb, group * 8 + index];
  }
  if (op === 'rst') {
    count(args, 1);
    const vector = c.unsigned(args[0], 6);
    if (c.final && vector % 8) throw new Error('RST needs a multiple of 8 from $00 to $38.');
    return [0xc7 + vector];
  }
  if (['jp', 'jr', 'call', 'ret'].includes(op)) {
    const conditional = args.length === (op === 'ret' ? 1 : 2);
    if (!conditional) count(args, op === 'ret' ? 0 : 1);
    const condition = conditions.indexOf(first);
    if (conditional && condition === -1) throw new Error('Expected NZ, Z, NC or C.');
    if (op === 'ret') return [conditional ? 0xc0 + 8 * condition : 0xc9];
    if (op === 'jp' && !conditional && (first === 'hl' || first === '[hl]')) return [0xe9];
    const dest = args.at(-1)!;
    if (op === 'jr') return [conditional ? 0x20 + 8 * condition : 0x18, c.relative(dest, 2) & 255];
    const jump = op === 'jp';
    const code = conditional ? (jump ? 0xc2 : 0xc4) + 8 * condition : jump ? 0xc3 : 0xcd;
    return [code, ...little16(c.unsigned(dest, 16))];
  }
  unknown(op);
};
