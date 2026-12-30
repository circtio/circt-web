import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { assemble, AssemblyError } from '../../../../app/components/editor/assembler';
import { MOS6502_MNEMONICS, format6502Operand } from '../../../../app/components/apple2/lib/mos6502_disasm';

function check(id: string, source: string, hex: string) {
  const image = assemble(id, source);
  assert.equal(Buffer.from(image.bytes).toString('hex'), hex.replace(/\s/g, ''), source);
}

test('CPU8 uses true nibble, reserved direct, indirect and long forms', () => {
  check('cpu', `org 0
    nop
    lda 0
    sta 1
    lda 2
    sta $f
    add 3
    sub 4
    and 5
    or 6
    xor 7
    div 8
    not
    ldi #'x'
    sta [2, 3]
    lda [4, 5]
    mul 6
    cmp 7
    jz 2
    jnz 5
    jmp 6
    jmp_long $1234
    jz_long $4321
    jnz_long $8901
    call subroutine
    hlt
subroutine: ret`, '00 1100 2101 12 2f 33 44 55 66 77 e8 f2 a078 200203 100405 f106 f307 82 95 b6 f91234 f84321 fa8901 c029 f0 d0');
  check('cpu', 'top: ldi 1\njnz top\njmp end\nend: hlt', 'a001 fa0020 f90028 f0');
});

test('NMOS 6502 matches all 151 opcodes recognized by the simulator disassembler', () => {
  assert.equal(Object.keys(MOS6502_MNEMONICS).length, 151);
  for (const [code, [mnemonic, mode]] of Object.entries(MOS6502_MNEMONICS)) {
    const bytes = [Number(code), 0x56, 0x12];
    const operand = format6502Operand(mode, 0x800, (address: number) => bytes[address - 0x800]);
    const source = mnemonic + ' ' + operand.operand;
    assert.deepEqual([...assemble('apple2', source).bytes], bytes.slice(0, operand.bytes), source);
  }
  check('mos6502', 'loop: lda #$41\nsta $400,x\ndex\nbne loop', 'a941 9d0004 ca d0f8');
  check('mos6502', '.org 0\nlda value\nvalue: .byte 1', 'a502 01');
});

test('SM83 transfers, auto-increment, signed displacements, ALU, control and CB instructions', () => {
  check('gameboy', `ld sp, $fffe
    ld hl, sp-2
    ld [hl+], a
    ld a, (hl-)
    ld [hl], 31
    ld [bc], a
    ld a, [$c000]
    ld [$c007], sp
    ldh [$ff40], a
    ldh a, [$41]
    ld a, [c]
    inc hl
    dec [hl]
    add hl, de
    add sp, -4
    adc a, [hl]
    xor a
    cp $0a
    push af
    pop bc
    bit 7, [hl]
    set 2, a
    res 0, b
    swap a
    sra h
    rlc c
    rlca
    rst $38
    jp hl
    stop`, '31feff f8fe 22 3a 361f 02 fa00c0 0807c0 e040 f041 f2 23 35 19 e8fc 8e af fe0a f5 c1 cb7e cbd7 cb80 cb37 cb2c cb01 07 ff e9 1000');
  check('gameboy', 'loop: dec b\njr nz, loop\ncall z, done\njp c, loop\ndone: ret nc', '05 20fd cc5901 da5001 d0');
});

test('RV32 assembler builds the checked-in LLVM pipeline guest byte for byte', () => {
  const read = (path: string) => readFileSync(new URL('../../../../' + path, import.meta.url));
  const source = read('tools/rv32_pipeline/uart.s').toString();
  const image = assemble('riscv_pipeline', source);
  assert.deepEqual(image.bytes, new Uint8Array(read('assets/rv32_pipeline/uart.bin')));
  const line = source.split('\n').findIndex(text => text.trim().startsWith('la a0, banner')) + 1;
  assert.deepEqual(image.rows.filter(r => r.line === line).map(r => [r.address, r.size]), [
    [0x80000004, 4], [0x80000008, 4]
  ]);
});

test('RV32 immediate split, signed loads, backward branch, M extension and trap', () => {
  check('riscv_linux', `li a0, 0x12345fff
    li a1, -1
again: lw t0, -4(sp)
    mul a2, a0, a1
    sw a2, 8(sp)
    bne x0, t0, again
    ebreak`, '37653412 1305f5ff 9305f0ff 8322c1ff 3306b502 2324c100 e31a50fe 73001000');
});

test('SPARC V9 instructions and 64-bit constants are big-endian', () => {
  check('sparc64', `rd %asr26, %g1
    andcc %g1, 1, %g0
    srlx %g1, 8, %g2
    sethi %hi(0x1040), %g6
    or %g6, %lo(0x1040), %g6
    stx %g1, [%g6]
    clr %l0
    mov 1, %l1
    sllx %l1, 63, %l2
again: stx %l0, [%g7 + 0]
    cmp %g3, 64
    bne again
    add %g7, 2 * 32, %g7
done: ba,a done
    nop
    .align 8
    .xword 0x1451451451451451, 0xa28a28a28a28a28a`,
    '83468000 80886001 85307008 0d000004 8c11a040 c2718000 a0100000 a2102001 a52c703f e071e000 80a0e040 12bffffe 8e01e040 30800000 01000000 00000000 1451451451451451 a28a28a28a28a28a');
});

test('16-bit x86 supports a VGA string loop and changing contents', () => {
  check('ao486_cpu', `bits 16
org 100h
    mov ax, 0xb800
    mov es, ax
    xor di, di
    mov si, msg
    mov ah, 0x0b
    cld
write:
    lodsb
    test al, al
    jz done
    stosw
    jmp write
done:
    mov ax, 0x4c00
    int 0x21
msg db "HI", 0`, 'b800b8 8ec0 31ff be1a01 b40b fc ac 84c0 7403 ab ebf8 b8004c cd21 484900');
});

test('16-bit x86 addressing modes, segment overrides, relative calls and repeated strings', () => {
  check('ao486', `push cs
    pop ds
    mov byte [es:di], 'Z'
    mov word [bx+si+2], 0x0f20
    mov al, [bp]
    mov [0x0400], ax
    add bx, 2
    cmp ah, 5
    call echo
    cli
    hlt
echo:
    push ax
    mov cx, 3
    rep stosw
    pop ax
    ret`, '0e 1f 26c6055a c74002200f 8a4600 a30004 83c302 80fc05 e80200 fa f4 50 b90300 f3ab 58 c3');
});

test('operand and branch diagnostics cover every architecture', () => {
  for (const [id, instruction] of [
    ['cpu', 'add 16'], ['cpu', 'lda 0x1234'], ['cpu', 'ldi 256'], ['cpu', 'sta [1, 256]'],
    ['mos6502', 'sta #2'], ['mos6502', 'bne $900'], ['mos6502', 'lda ($1234),y'],
    ['gameboy', 'ld [hl], [hl]'], ['gameboy', 'bit 8, a'], ['gameboy', 'jr $400'], ['gameboy', 'rst 9'],
    ['riscv', 'addi x32, x0, 0'], ['riscv', 'addi a0, a1, 2048'], ['riscv', 'beq a0, a1, 0x80004000'],
    ['sparc64', 'mov 4096, %g1'], ['sparc64', 'sllx %g1, 64, %g2'], ['sparc64', 'ba 0x10003'],
    ['ao486', 'bits 32'], ['ao486', 'mov al, bx'], ['ao486', 'mov al, 256'],
    ['ao486', 'mov [di], 2'], ['ao486', 'mov ax, [ax]'], ['ao486', 'loop 0x300']
  ]) {
    assert.throws(() => assemble(id, 'nop\n' + instruction), (e: unknown) =>
      e instanceof AssemblyError && e.line === 2 && Boolean(e.message), id + ' ' + instruction);
  }
});

test('x86 register MOV keeps destination first and handles both memory directions', () => {
  check('ao486', `mov ax, bx
    mov al, ah
    mov dx, [bx+si+2]
    mov [si+bx-2], dx
    mov ds, ax
    mov bx, es
    lea di, [bp+di+0x1234]
    shl ax, 1
    shr ah, cl
    xor word [di], 0x1234
    out dx, al
    in ax, 0x40`, '89d8 88e0 8b5002 8950fe 8ed8 8cc3 8dbb3412 d1e0 d2ec 81353412 ee e540');
});

test('x86 automatically widens branches only beyond the signed byte range', () => {
  for (const [source, first] of [
    ['jmp end\nresb 127\nend: hlt', 'eb7f'],
    ['jmp end\nresb 128\nend: hlt', 'e98000'],
    ['jne end\nresb 128\nend: hlt', '0f858000'],
    ['jmp near end\nend: hlt', 'e90000']
  ]) {
    const image = assemble('ao486', source);
    assert.equal(Buffer.from(image.bytes.slice(0, image.rows[0].size)).toString('hex'), first);
  }
  assert.throws(() => assemble('ao486', 'jmp short end\nresb 128\nend: hlt'), /branch offset/);
});

test('6502 distinguishes indexed-indirect addresses from invalid bracket placement', () => {
  check('mos6502', 'lda ($20,x)\nlda ($20),y', 'a120 b120');
  assert.throws(() => assemble('mos6502', 'lda ($20),x'), /address|index/i);
});

test('forward expressions compute against actual label differences', () => {
  check('mos6502', 'lda #128/(after-before)\nbefore: nop\nafter: nop', 'a980 eaea');
  check('riscv', 'lui a0, %hi(msg)\naddi a0, a0, %lo(msg)\nmsg: .word msg', '37050080 13058500 08000080');
});

test('the full SM83 CB instruction table covers all registers and [HL]', () => {
  const regs = ['b', 'c', 'd', 'e', 'h', 'l', '[hl]', 'a'];
  const ops = ['rlc', 'rrc', 'rl', 'rr', 'sla', 'sra', 'swap', 'srl'];
  for (const op of ['bit', 'res', 'set']) {
    for (let bit = 0; bit < 8; bit++) ops.push(op + ' ' + bit + ',');
  }
  const lines = ops.flatMap(op => regs.map(reg => op + ' ' + reg));
  const image = assemble('gameboy', lines.join('\n'));
  assert.deepEqual([...image.bytes], Array.from({ length: 256 }, (_, op) => [0xcb, op]).flat());
  assert.equal(image.rows.length, 256);
});
