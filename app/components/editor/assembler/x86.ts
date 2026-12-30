import { little16, type Context, type Encoder } from './context';
import { count, unknown } from './syntax';

const byteRegs = 'al cl dl bl ah ch dh bh'.split(' ');
const wordRegs = 'ax cx dx bx sp bp si di'.split(' ');
const segments = 'es cs ss ds fs gs'.split(' ');
const segmentPrefixes = [0x26, 0x2e, 0x36, 0x3e, 0x64, 0x65];
const addressing = ['bx+si', 'bx+di', 'bp+si', 'bp+di', 'si', 'di', 'bp', 'bx'];
const arithmetic = 'add or adc sbb and sub xor cmp'.split(' ');
const unary = 'inc dec not neg mul imul div idiv'.split(' ');
const shifts = 'rol ror rcl rcr shl shr sal sar'.split(' ');
const stringOps = new Map(Object.entries({
  movsb: 0xa4, movsw: 0xa5, cmpsb: 0xa6, cmpsw: 0xa7, stosb: 0xaa, stosw: 0xab,
  lodsb: 0xac, lodsw: 0xad, scasb: 0xae, scasw: 0xaf, insb: 0x6c, insw: 0x6d, outsb: 0x6e, outsw: 0x6f
}));
const fixed = new Map(Object.entries({
  nop: 0x90, hlt: 0xf4, cli: 0xfa, sti: 0xfb, cld: 0xfc, std: 0xfd, clc: 0xf8,
  stc: 0xf9, cmc: 0xf5, cbw: 0x98, cwd: 0x99, pushf: 0x9c, popf: 0x9d, sahf: 0x9e,
  lahf: 0x9f, pusha: 0x60, popa: 0x61, iret: 0xcf, int3: 0xcc, leave: 0xc9, xlat: 0xd7
}));
const condition = new Map(Object.entries({
  jo: 0, jno: 1, jb: 2, jc: 2, jnae: 2, jae: 3, jnc: 3, jnb: 3, je: 4, jz: 4, jne: 5, jnz: 5,
  jbe: 6, jna: 6, ja: 7, jnbe: 7, js: 8, jns: 9, jp: 10, jpe: 10, jnp: 11, jpo: 11,
  jl: 12, jnge: 12, jge: 13, jnl: 13, jle: 14, jng: 14, jg: 15, jnle: 15
}));
const loops = new Map(Object.entries({ loopne: 0xe0, loopnz: 0xe0, loope: 0xe1, loopz: 0xe1, loop: 0xe2, jcxz: 0xe3 }));

type Size = 8 | 16;
type Operand =
  | { kind: 'reg' | 'seg'; index: number; size: Size }
  | { kind: 'imm'; text: string; size?: Size }
  | { kind: 'mem'; prefix: number[]; mode: number; index: number; displacement: number[]; size?: Size };

function memory(c: Context, text: string, size?: Size): Operand {
  const m = /^(?:(\w+):\s*)?\[\s*(?:(\w+):\s*)?(.+)\]$/i.exec(text);
  if (!m || (m[1] && m[2])) throw new Error('Expected a 16-bit memory operand, e.g. [es:di+2].');
  const segment = (m[1] ?? m[2])?.toLowerCase();
  const seg = segments.indexOf(segment);
  if (segment && seg < 0) throw new Error('Unknown segment override.');
  const prefix = segment ? [segmentPrefixes[seg]] : [];
  const regs: string[] = [];
  // Replace additive register terms with zero, leaving the displacement
  // expression for the same parser as immediate values and data directives.
  const expr = m[3].replace(/(^|\+)\s*(bx|bp|si|di)\s*(?=\+|-|$)/gi, (_, plus, name) => {
    regs.push(name.toLowerCase());
    return plus + '0';
  });
  const n = c.value(expr);
  if (!regs.length) {
    c.range(n, -32768, 65535, '16-bit displacement');
    return { kind: 'mem', size, prefix, index: 6, mode: 0, displacement: little16(n) };
  }
  if (regs[0] === 'si' || regs[0] === 'di') regs.reverse();
  const index = addressing.indexOf(regs.join('+'));
  if (index < 0) throw new Error('Use BX or BP with SI or DI for a 16-bit address.');
  c.range(n, -32768, 65535, '16-bit displacement');
  const mode = n === 0 && index !== 6 ? 0 : n >= -128 && n <= 127 ? 1 : 2;
  const displacement = mode === 0 ? [] : mode === 1 ? [n & 255] : little16(n);
  return { kind: 'mem', size, prefix, index, mode, displacement };
}

function operand(c: Context, text: string): Operand {
  const prefix = /^(byte|word)\s+(?:ptr\s+)?/i.exec(text);
  const size = prefix ? (prefix[1].toLowerCase() === 'byte' ? 8 : 16) : undefined;
  const raw = text.slice(prefix?.[0].length ?? 0);
  const name = raw.toLowerCase();
  if (raw.includes('[') && !/^['"]/.test(raw)) return memory(c, raw, size);
  const byte = byteRegs.indexOf(name);
  const word = wordRegs.indexOf(name);
  const seg = segments.indexOf(name);
  if (byte < 0 && word < 0 && seg < 0) return { kind: 'imm', text: raw, size };
  if (size && size !== (byte >= 0 ? 8 : 16)) throw new Error('Size conflicts with register.');
  if (seg >= 0) return { kind: 'seg', index: seg, size: 16 };
  return { kind: 'reg', index: Math.max(byte, word), size: byte >= 0 ? 8 : 16 };
}

function modRM(opcode: number, field: number, rm: Operand) {
  if (rm.kind === 'reg') return [opcode, 0xc0 | field << 3 | rm.index];
  if (rm.kind !== 'mem') throw new Error('Expected a register or memory operand.');
  return [...rm.prefix, opcode, rm.mode << 6 | field << 3 | rm.index, ...rm.displacement];
}

function width(a: Operand, b?: Operand) {
  if (a.size && b?.size && a.size !== b.size) throw new Error('Operand sizes do not match.');
  const bits = a.size ?? b?.size;
  if (!bits) throw new Error('Specify BYTE or WORD for the memory operand.');
  return bits;
}

function immediate(c: Context, text: string, bits: Size) {
  return bits === 8 ? [c.immediate(text)] : little16(c.immediate(text, 16));
}

function mov(c: Context, dst: Operand, src: Operand) {
  const bits = width(dst, src);
  const w = bits === 16 ? 1 : 0;
  if (dst.kind === 'seg') {
    if (dst.index === 1) throw new Error('MOV cannot load CS.');
    return modRM(0x8e, dst.index, src);
  }
  if (src.kind === 'seg') return modRM(0x8c, src.index, dst);
  if (src.kind === 'imm') {
    const data = immediate(c, src.text, bits);
    if (dst.kind === 'reg') return [0xb0 + w * 8 + dst.index, ...data];
    return [...modRM(0xc6 + w, 0, dst), ...data];
  }
  const load = src.kind === 'mem';
  const reg = load ? dst : src;
  const rm = load ? src : dst;
  if (reg.kind !== 'reg') throw new Error('Expected a register in MOV.');
  if (reg.index === 0 && rm.kind === 'mem' && rm.mode === 0 && rm.index === 6) {
    return [...rm.prefix, (load ? 0xa0 : 0xa2) + w, ...rm.displacement];
  }
  return modRM((load ? 0x8a : 0x88) + w, reg.index, rm);
}

function alu(c: Context, op: string, dst: Operand, src: Operand) {
  const test = op === 'test';
  const group = arithmetic.indexOf(op);
  const bits = width(dst, src);
  const w = bits === 16 ? 1 : 0;
  if (src.kind === 'imm') {
    const value = c.immediate(src.text, bits);
    const signed = (value << 16) >> 16;
    if (!test && w && signed >= -128 && signed <= 127) return [...modRM(0x83, group, dst), value & 255];
    const data = w ? little16(value) : [value];
    if (dst.kind === 'reg' && !dst.index) return [(test ? 0xa8 : group * 8 + 4) + w, ...data];
    return [...modRM((test ? 0xf6 : 0x80) + w, test ? 0 : group, dst), ...data];
  }
  if (src.kind === 'reg') return modRM((test ? 0x84 : group * 8) + w, src.index, dst);
  if (dst.kind === 'reg') return modRM((test ? 0x84 : group * 8 + 2) + w, dst.index, src);
  throw new Error('Expected a register or immediate operand.');
}

function jump(c: Context, op: string, text: string) {
  const form = /^(short|near)\s+/i.exec(text);
  const distance = form?.[1].toLowerCase();
  const dest = text.slice(form?.[0].length ?? 0);
  const cond = condition.get(op);
  const call = op === 'call';
  const arg = operand(c, dest);
  if (arg.kind !== 'imm') {
    if (distance === 'short' || cond !== undefined || arg.size === 8) throw new Error('Expected a near 16-bit address.');
    return modRM(0xff, call ? 2 : 4, arg);
  }
  if (call && distance === 'short') throw new Error('CALL requires a near address.');
  // Start unresolved branches short. A premature near form shifts forward
  // labels by 1–2 bytes and can keep a legal +127 jump from shrinking.
  const target = c.range(c.value(arg.text, c.final, c.pc), 0, 65535, '16-bit address');
  const delta = target - c.pc - 2;
  if (!call && (distance === 'short' || (!distance && delta >= -128 && delta <= 127))) {
    return [cond === undefined ? 0xeb : 0x70 + cond, c.range(delta, -128, 127, 'Short branch offset') & 255];
  }
  // Near branches wrap IP within the current segment.
  return cond === undefined
    ? [call ? 0xe8 : 0xe9, ...little16(delta - 1)]
    : [0x0f, 0x80 + cond, ...little16(delta - 2)];
}

function stack(c: Context, op: string, arg: Operand) {
  const push = op === 'push';
  if (arg.kind === 'imm' && push) {
    const n = (c.immediate(arg.text, 16) << 16) >> 16;
    if (n >= -128 && n <= 127 && arg.size !== 16) return [0x6a, n & 255];
    if (arg.size === 8) throw new Error('PUSH byte needs a signed 8-bit value.');
    return [0x68, ...little16(n)];
  }
  if (arg.size === 8) throw new Error('Use a 16-bit stack operand.');
  if (arg.kind === 'reg') return [(push ? 0x50 : 0x58) + arg.index];
  if (arg.kind === 'seg') {
    if (!push && arg.index === 1) throw new Error('POP cannot load CS.');
    if (arg.index >= 4) return [0x0f, (push ? 0xa0 : 0xa1) + 8 * (arg.index - 4)];
    return [(push ? 6 : 7) + 8 * arg.index];
  }
  return modRM(push ? 0xff : 0x8f, push ? 6 : 0, arg);
}

export const x86: Encoder = (c, op, args) => {
  const code = fixed.get(op) ?? stringOps.get(op);
  if (code !== undefined) {
    count(args, 0);
    return [code];
  }
  if (/^rep(e|ne|z|nz)?$/.test(op)) {
    count(args, 1);
    const string = stringOps.get(args[0].toLowerCase());
    if (string === undefined) throw new Error('REP needs a string instruction.');
    return [op.startsWith('repn') ? 0xf2 : 0xf3, string];
  }
  if (op === 'ret' || op === 'retf') {
    const base = op === 'ret' ? 0xc2 : 0xca;
    if (!args.length) return [base + 1];
    count(args, 1);
    return [base, ...little16(c.unsigned(args[0], 16))];
  }
  if (op === 'int') {
    count(args, 1);
    return [0xcd, c.unsigned(args[0])];
  }
  if (op === 'in' || op === 'out') {
    count(args, 2);
    const input = op === 'in';
    const reg = args[input ? 0 : 1].toLowerCase();
    const port = args[input ? 1 : 0];
    if (reg !== 'ax' && reg !== 'al') throw new Error('Port I/O needs AL or AX.');
    const opcode = (input ? 0xe4 : 0xe6) + (reg === 'ax' ? 1 : 0);
    return port.toLowerCase() === 'dx' ? [opcode + 8] : [opcode, c.unsigned(port)];
  }
  const loop = loops.get(op);
  if (loop !== undefined || op === 'jmp' || op === 'call' || condition.has(op)) {
    count(args, 1);
    return loop === undefined ? jump(c, op, args[0]) : [loop, c.relative(args[0], 2) & 255];
  }
  const single = unary.indexOf(op);
  if (single !== -1 || op === 'push' || op === 'pop') {
    count(args, 1);
    const arg = operand(c, args[0]);
    if (single === -1) return stack(c, op, arg);
    const w = width(arg) === 16 ? 1 : 0;
    if (w && single <= 1 && arg.kind === 'reg') return [0x40 + single * 8 + arg.index];
    return modRM((single <= 1 ? 0xfe : 0xf6) + w, single, arg);
  }
  const shift = shifts.indexOf(op);
  if (!['mov', 'lea', 'test', 'xchg', ...arithmetic].includes(op) && shift < 0) unknown(op);
  count(args, 2);
  const [dst, src] = args.map(arg => operand(c, arg));
  if (op === 'mov') return mov(c, dst, src);
  if (op === 'lea') {
    if (dst.kind !== 'reg' || dst.size !== 16 || src.kind !== 'mem') throw new Error('Use LEA r16, [address].');
    return modRM(0x8d, dst.index, src);
  }
  if (op === 'xchg') {
    const reg = dst.kind === 'reg' ? dst : src;
    if (reg.kind !== 'reg') throw new Error('XCHG requires a register.');
    return modRM(width(dst, src) === 16 ? 0x87 : 0x86, reg.index, reg === dst ? src : dst);
  }
  if (shift >= 0) {
    const field = op === 'sal' ? 4 : shift;
    const w = width(dst) === 16 ? 1 : 0;
    if (args[1].toLowerCase() === 'cl') return modRM(0xd2 + w, field, dst);
    const n = c.unsigned(args[1]);
    if (n === 1) return modRM(0xd0 + w, field, dst);
    return [...modRM(0xc0 + w, field, dst), n];
  }
  return alu(c, op, dst, src);
};
