import test from 'node:test';
import assert from 'node:assert/strict';
import { assemble, AssemblyError, programTarget } from '../../../../app/components/editor/assembler';

const origins = {
  cpu: 0x20, mos6502: 0x800, apple2: 0x800, gameboy: 0x150,
  riscv: 0x80000000, riscv_linux: 0x80000000, riscv_pipeline: 0x80000000,
  sparc64: 0x10000, ao486: 0x100, ao486_cpu: 0x100
};

test('each board has an editable program and a map covering the entire image', () => {
  for (const [id, origin] of Object.entries(origins)) {
    const target = programTarget(id);
    assert.ok(target);
    assert.equal(target.id, id);
    assert.equal(target.origin, origin);
    assert.equal(target.base, id.startsWith('ao486') ? 0x20000 : 0);
    assert.ok(target.help && target.label && target.fileName);
    const image = assemble(id, target.sample);
    assert.equal(image.source, target.sample);
    assert.equal(image.origin, origin);
    assert.equal(image.address, target.base + origin);
    assert.equal(image.entry, image.address);
    assert.ok(image.bytes instanceof Uint8Array && image.bytes.length > 0);
    let offset = 0;
    for (const row of image.rows) {
      assert.equal(row.offset, offset);
      assert.equal(row.address, image.address + offset);
      assert.ok(row.line > 0 && row.line <= image.source.split('\n').length);
      assert.ok(row.size > 0 && ['data', 'instruction'].includes(row.kind));
      offset += row.size;
    }
    assert.equal(offset, image.bytes.length);
  }
});

test('an unsupported board never silently selects an assembler', () => {
  for (const id of ['generic', 'unknown', '__proto__', 'constructor']) {
    assert.equal(programTarget(id), null);
    assert.throws(() => assemble(id, 'nop'), AssemblyError);
  }
});

test('NASM-style origin is relative to the load segment, including label references', () => {
  const source = [
    'bits 16', 'org 0x200', '', 'start:', '  mov si, msg', '  jmp done',
    'msg db "a; b", 0 ; trailing comment', 'done: hlt'
  ].join('\r\n');
  const image = assemble('ao486', source);
  assert.deepEqual([...image.bytes], [0xbe, 5, 2, 0xeb, 5, 97, 59, 32, 98, 0, 0xf4]);
  assert.deepEqual(image.symbols, { start: 0x200, msg: 0x205, done: 0x20a });
  assert.deepEqual(image.rows, [
    { line: 5, offset: 0, address: 0x20200, size: 3, kind: 'instruction' },
    { line: 6, offset: 3, address: 0x20203, size: 2, kind: 'instruction' },
    { line: 7, offset: 5, address: 0x20205, size: 5, kind: 'data' },
    { line: 8, offset: 10, address: 0x2020a, size: 1, kind: 'instruction' }
  ]);
});

test('data, constants, current addresses and expressions are assembled with exact source ranges', () => {
  const image = assemble('mos6502', [
    '* = $0300', 'SIZE = 2*3 + 1', 'table: .byte %1010, >end, <end, "a,;b"',
    '.word table+SIZE, *-table', '.org $0310', 'end: nop'
  ].join('\n'));
  assert.deepEqual([...image.bytes], [
    0xa, 3, 0x10, 97, 44, 59, 98, 7, 3, 7, 0, 0, 0, 0, 0, 0, 0xea
  ]);
  assert.equal(image.address, 0x300);
  assert.equal(image.entry, 0x310);
  assert.deepEqual(image.rows.map(row => [row.line, row.size, row.kind]), [
    [3, 7, 'data'], [4, 4, 'data'], [5, 5, 'data'], [6, 1, 'instruction']
  ]);
});

test('quoted data handles escaped quotes, control codes and comment delimiters', () => {
  const source = String.raw`.equ MASK, 1 << 3 | 2
    .byte MASK, ~0 & 255, ('A' + 1), 4 * (3 + 2)
    .asciz "a,#;\n\"b\"\x21" # comment
    .balign 4
    nop`;
  const image = assemble('riscv', source);
  assert.deepEqual([...image.bytes], [10, 255, 66, 20, 97, 44, 35, 59, 10, 34, 98, 34, 33, 0, 0, 0, 19, 0, 0, 0]);
  assert.equal(image.entry, 0x80000010);
});

test('invalid source reports the specific 1-based line and never returns a partial image', () => {
  const failures: [string, number, RegExp][] = [
    ['', 1, /instruction/i],
    ['; missing instruction\n.byte 42', 2, /instruction/i],
    ['start: nop\nstart: nop', 2, /duplicate/i],
    ['.org 0\n\n  jmp nowhere', 3, /nowhere/],
    ['nop\n.byte 1, -129', 2, /8-bit/i],
    ['nop\n.byte 1, 2,', 2, /operand/i],
    ['.byte "oops', 1, /quot|string/i],
    ['.byte (3 + 2', 1, /bracket|parenth/i],
    ['.byte 4/0', 1, /zero/i],
    ['.byte 2+3*', 1, /expression/i],
    ['.byte $80oops', 1, /expression/i],
    ['.byte 0x300 | 1', 1, /8-bit/i],
    ['.org $fffe\njmp $1234', 2, /address/i],
    ['.org $0200\nnop\n.org $0100', 3, /backward|overlap/i],
    ['nop\n.space 0x40000000', 2, /limit|size|large/i],
    ['.org unknown\nnop', 1, /unknown/i],
    ['nop\n bogus 1', 2, /bogus/i]
  ];
  for (const [source, line, message] of failures) {
    assert.throws(() => assemble('mos6502', source), (e: unknown) => {
      assert.ok(e instanceof AssemblyError);
      assert.equal(e.line, line, source);
      assert.match(e.message, message, source);
      return true;
    });
  }
});

test('invalid origins, unstable layouts and foreign relocations identify the source line', () => {
  const failures: [string, number, RegExp][] = [
    ['; origin outside 6502 memory\n.org $10000\nnop', 2, /origin/i],
    ['.org 0\nnop\nlda 259 - dest\ndest: nop', 4, /stabili/i],
    ['nop\nlda #%hi($1234)', 2, /expression/i],
    ['nop\n.byte ' + '('.repeat(80) + '0' + ')'.repeat(80), 2, /nesting/i]
  ];
  for (const [source, line, message] of failures) {
    assert.throws(() => assemble('mos6502', source), (e: unknown) =>
      e instanceof AssemblyError && e.line === line && message.test(e.message), source);
  }
});
