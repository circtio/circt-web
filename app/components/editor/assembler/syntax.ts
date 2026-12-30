import type { ProgramTarget } from './types';

type Architecture = ProgramTarget['architecture'];
export interface Statement {
  label?: string;
  op: string;
  args: string[];
}

export function count(args: string[], expected: number) {
  if (args.length !== expected) {
    throw new Error(`Expected ${expected} operand${expected === 1 ? '' : 's'}, got ${args.length}.`);
  }
}

export function unknown(op: string): never {
  throw new Error(`Unknown instruction “${op}”.`);
}

// Keep commas inside pointers and comments inside quoted data intact.
function splitLine(text: string, arch: Architecture) {
  const parts: string[] = [];
  const brackets: string[] = [];
  let start = 0;
  let quote = '';
  let i = 0;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ';' || (ch === '#' && (arch === 'rv32' || arch === 'sparc64')) ||
      (ch === '!' && arch === 'sparc64') || (ch === '/' && text[i + 1] === '/')) {
      break;
    } else if (ch === '[' || ch === '(') {
      brackets.push(ch === '[' ? ']' : ')');
    } else if (ch === ']' || ch === ')') {
      if (brackets.pop() !== ch) throw new Error('Mismatched bracket or parenthesis.');
    } else if (ch === ',' && !brackets.length) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (quote) throw new Error('Unterminated quoted string.');
  if (brackets.length) throw new Error('Unclosed bracket or parenthesis.');
  parts.push(text.slice(start, i).trim());
  return parts;
}

export const identifier = /^[A-Za-z_.][\w.]*$/;

export function parseLine(text: string, arch: Architecture): Statement {
  // SPARC permits a branch annul suffix as part of the mnemonic.
  if (arch === 'sparc64') text = text.replace(/^(\s*(?:[\w.]+:\s*)?b\w+),a\s/i, '$1.a ');
  const [head, ...args] = splitLine(text, arch);
  const labelled = /^([a-z_.][\w.]*)(?:\s*:|\s+(?=(?:equ|db|dw|dd|dq|resb)\b)|\s*(?==))\s*/i.exec(head);
  const label = labelled?.[1];
  const body = head.slice(labelled?.[0].length ?? 0);
  if (/^\*\s*=/.test(body)) return { label, op: 'org', args: [body.replace(/^\*\s*=\s*/, ''), ...args] };
  const match = /^(=|[^\s]+)\s*(.*)$/.exec(body);
  const op = match?.[1].toLowerCase() ?? '';
  if (match?.[2]) args.unshift(match[2]);
  else if (args.length) throw new Error('Missing operand before comma.');
  if (args.includes('')) throw new Error('Missing operand after comma.');
  if (op === '=' || (op === 'equ' && label)) {
    if (!label) throw new Error('A constant needs a name.');
    return { op: '.equ', args: [label, ...args] };
  }
  return { label, op, args };
}

const escapes = new Map(Object.entries({
  n: 10, r: 13, t: 9, b: 8, '0': 0, '\\': 92, "'": 39, '"': 34
}));

function readString(text: string, start: number) {
  const bytes: number[] = [];
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i++];
    if (ch === text[start]) return { bytes, end: i };
    if (ch === '\\') {
      const esc = text[i++];
      if (esc === 'x' && /^[0-9a-f]{2}/i.test(text.slice(i))) {
        bytes.push(parseInt(text.slice(i, i + 2), 16));
        i += 2;
      } else {
        const value = escapes.get(esc);
        if (value === undefined) throw new Error(`Unknown escape \\${esc}.`);
        bytes.push(value);
      }
    } else {
      if (ch.charCodeAt(0) > 255) throw new Error('Use single-byte characters or explicit byte values.');
      bytes.push(ch.charCodeAt(0));
    }
  }
  throw new Error('Unterminated string.');
}

export function stringData(text: string) {
  if (!/^['"]/.test(text)) return null;
  const { bytes, end } = readString(text, 0);
  return end === text.length ? bytes : null;
}

const precedence = new Map(Object.entries({
  '|': 1, '^': 2, '&': 3, '<<': 4, '>>': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6
}));

function binary(op: string, left: bigint, right: bigint) {
  if ((op === '/' || op === '%') && !right) throw new Error('Division by zero.');
  if ((op === '<<' || op === '>>') && (right < 0 || right > 63)) throw new Error('Shift count must be 0–63.');
  switch (op) {
    case '+': return left + right;
    case '-': return left - right;
    case '*': return left * right;
    case '/': return left / right;
    case '%': return left % right;
    case '&': return left & right;
    case '|': return left | right;
    case '^': return left ^ right;
    case '<<': return left << right;
    case '>>': return left >> right;
    default: throw new Error('Invalid operator.');
  }
}

// Integer-only expressions. Parse user text without invoking a JS evaluator.
// BigInt keeps 64-bit SPARC data and addresses above 0x7fffffff exact.
export function expression(
  text: string, arch: Architecture, pc: number, origin: number,
  symbols: ReadonlyMap<string, number>, requireSymbols: boolean
): bigint | null {
  let i = 0;
  let unresolved = false;
  const skip = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const invalid = () => new Error(`Invalid expression “${text}”.`);
  function atom(depth: number): bigint {
    if (depth > 64) throw new Error('Expression nesting exceeds 64 levels.');
    skip();
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const { bytes, end } = readString(text, i);
      if (bytes.length !== 1) throw new Error('Expected one character.');
      i = end;
      return BigInt(bytes[0]);
    }
    const literal = /^(?:0x[\da-f]+|[0-9][\da-f]*h\b|\$[\da-f]+|0b[01]+|%[01]+|\d+)/i.exec(text.slice(i))?.[0];
    if (literal) {
      if (literal.length > 66) throw new Error('Integer literal is too large.');
      i += literal.length;
      return BigInt(literal.replace(/^\$/, '0x').replace(/^%/, '0b').replace(/^(.+)h$/i, '0x$1'));
    }
    const name = /^[a-z_.][\w.]*/i.exec(text.slice(i))?.[0];
    if (name) {
      i += name.length;
      if (name === '.') return BigInt(pc);
      const value = symbols.get(name);
      if (value === undefined) {
        if (requireSymbols) throw new Error(`Unknown symbol “${name}”.`);
        unresolved = true;
      }
      return BigInt(value ?? 0);
    }
    const modifier = /^%(hi|lo)\(/i.exec(text.slice(i))?.[1].toLowerCase();
    if (modifier && arch !== 'rv32' && arch !== 'sparc64') throw invalid();
    if (modifier || ch === '(') {
      i += modifier ? 4 : 1;
      const n = parse(0, depth + 1);
      if (text[i++] !== ')') throw invalid();
      if (!modifier) return n;
      if (arch === 'rv32') {
        return modifier === 'hi' ? ((n + 2048n) >> 12n) & 0xfffffn : BigInt.asIntN(12, n);
      }
      return modifier === 'hi' ? (n >> 10n) & 0x3fffffn : n & 1023n;
    }
    i++;
    switch (ch) {
      case '$': if (text[i] === '$') { i++; return BigInt(origin); } return BigInt(pc);
      case '*': return BigInt(pc);
      case '+': return atom(depth + 1);
      case '-': return -atom(depth + 1);
      case '~': return ~atom(depth + 1);
      case '<': return atom(depth + 1) & 255n;
      case '>': return (atom(depth + 1) >> 8n) & 255n;
      default: throw invalid();
    }
  }
  function parse(min: number, depth: number): bigint {
    let n = atom(depth);
    while (true) {
      skip();
      const op = /^(<<|>>)/.exec(text.slice(i))?.[0] ?? text[i];
      const priority = precedence.get(op);
      if (!priority || priority < min) return n;
      i += op.length;
      const rhs = parse(priority + 1, depth + 1);
      // Unknown symbols are placeholders during layout, not zero divisors.
      n = unresolved ? 0n : binary(op, n, rhs);
      if (n < -(1n << 64n) || n >= (1n << 64n)) throw new Error('Expression exceeds 64 bits.');
    }
  }
  const value = parse(0, 0);
  if (i !== text.length) throw invalid();
  return unresolved ? null : value;
}
