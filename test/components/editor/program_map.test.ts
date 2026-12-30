import test from 'node:test';
import assert from 'node:assert/strict';
import { programClock } from '../../../app/components/sim/services/program_clock';
import type { WasmIrSimulator } from '../../../app/components/sim/runtime/wasm_ir_simulator';
import { assemble } from '../../../app/components/editor/assembler';
import { ProgramMap, moveBreakpoints, exportSourceMap } from '../../../app/components/editor/lib/program_map';

test('a source stop uses only the first PC, and data or operand bytes cannot stop the CPU', () => {
  const image = assemble('riscv', 'li t1, 0x4578acde\n.word 42\nret');
  const map = new ProgramMap(image);
  assert.equal(image.rows.length, 4);
  assert.deepEqual(map.addresses(new Set([1, 2])), [image.entry]);
  assert.equal(image.rows[map.index(image.entry + 4)].line, 1);
  assert.equal(map.index(image.entry + 9), -1);
  assert.equal(map.index(image.address - 1), -1);
  assert.equal(map.index(image.address + image.bytes.length), -1);
  const mos = new ProgramMap(assemble('mos6502', 'jmp $0800'));
  assert.equal(mos.index(0x802), 0);
  assert.equal(mos.instructions.has(0x802), false);
  assert.deepEqual(JSON.parse(exportSourceMap(image)).rows, image.rows);
});

test('unchanged instructions retain their stops across insertions and deletions', () => {
  const first = ['a', 'b', 'c', 'd'];
  const next = ['a', 'x', 'y', 'c', 'd'];
  assert.deepEqual([...moveBreakpoints(first, next, new Set([1, 2, 3, 4]))], [1, 4, 5]);
  assert.deepEqual([...moveBreakpoints(next, first, new Set([1, 3, 4, 5]))], [1, 3, 4]);
});

test('Memory shows mapped bytes from the live window and follows a PC inside an operand', () => {
  const image = assemble('apple2', 'lda #$42\nsta $0400\n.byte 1, 2, 3');
  const map = new ProgramMap(image);
  const { bytes } = image;
  assert.match(map.memorySource(0x800, bytes, 65536, 0x804), /^>> 0802\s+8D 00 04\s+2\s+sta \$0400$/m);
  assert.match(map.memorySource(0x800, bytes, 65536, 0x806), /^   0805\s+01 02 03\s+3\s+\.byte/m);
  assert.doesNotMatch(map.memorySource(0x800, bytes, 65536, 0x806), />>/);
  const altered = bytes.slice(1, 4);
  altered[0] = 0x3c;
  const partial = map.memorySource(0x801, altered, 65536, null);
  assert.match(partial, /3C.*changed/);
  assert.match(partial, /8D 00/);
  assert.doesNotMatch(partial, /A9 42|\.byte/);
  assert.match(map.memorySource(0x900, bytes, 65536, null), /outside/i);
  const wrap = map.memorySource(0xfffe, new Uint8Array([0, 0, ...new Uint8Array(0x800), ...bytes]), 65536, 0x800);
  assert.match(wrap, /^>> 0800\s+A9 42/m);
});

test('a large source listing is bounded and centers on a high physical address', () => {
  const image = assemble('riscv', 'nop\n'.repeat(1000));
  const text = new ProgramMap(image).memorySource(image.address, image.bytes, 2 ** 32,
    image.address + 4 * 999);
  assert.match(text, /^>> 80000F9C\s+13 00 00 00\s+1000\s+nop/m);
  assert.ok(text.split('\n').length < 300);
});

test('stepping shares a bounded map of instruction starts without stopping at data or firmware', () => {
  const image = assemble('riscv', 'li t1, 0x4578acde\n.word 42\n.org 0x8000fffc\nret');
  const map = new ProgramMap(image);
  const { start, instructionBits } = map.stepTargets;
  assert.equal(start, 0x80000000);
  assert.equal(instructionBits.byteLength, 8192);
  assert.equal(instructionBits[0], 0b00010001, 'both instructions from li');
  assert.equal(instructionBits[1], 0, 'data');
  assert.equal(instructionBits.at(-1), 0b00010000);
  assert.equal(map.stepTargets.instructionBits, instructionBits, 'reuse between clicks');
  assert.equal(map.stepTargets.resume, true);
});

test('Next instruction ignores padding, wrapped PCs and unmapped targets in a large RV32 image', () => {
  const image = assemble('riscv', 'li t1, 0x4578acde\n.word 42\n.org 0x8000fffc\nret');
  const map = new ProgramMap(image);
  let pc = image.address;
  const clock = programClock({
    get_signal_idx(name: string) { return name === 'debug_pc' ? 0 : -1; },
    peek_by_idx() { return pc; }
  } as unknown as WasmIrSimulator, 'riscv');
  const check = clock.check(structuredClone(map.stepTargets));
  assert.equal(check(false), undefined, 'resume past the current instruction');
  for (const offset of [4, 8, 0x7fff, 0xfffc, 0x10000, -1, -image.address]) {
    pc = image.address + offset;
    assert.deepEqual(check(true), offset === 4 || offset === 0xfffc ? { core: 0, address: pc } : undefined);
  }
});
