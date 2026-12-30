import type { ProgramTarget } from './types';

const cpu8 = `org $20
    ldi 8       ; Screen starts at $0800
    sta 2       ; High address byte
    ldi 0
    sta 3       ; Low address byte
    ldi 1
    sta 4
    ldi 10
    sta 5
    ldi '0'
    sta 6
digit:
    lda 3
    add 6
    sta [2,3]   ; Write through the pointer
    lda 3
    add 4
    sta 3
    cmp 5
    jnz digit
    hlt`;

const mos = `.org $0800
    bit $c051   ; Text mode
    bit $c054   ; Page one
    ldx #0
write:
    lda msg,x
    beq done
    ora #$80    ; Normal video
    sta $0400,x
    inx
    jmp write
done:
    jmp done

msg: .byte "HELLO, CIRCT!", 0`;

const gameboy = `org $0150
    di
    xor a
    ldh [$40], a  ; LCD off
    ld hl, $8000  ; Background tile 0
    ld b, 8
    ld a, %11000011
row:
    ld [hl+], a
    cpl
    ld [hl+], a
    dec b
    jr nz, row

    ld a, $e4
    ldh [$47], a  ; Palette
    ld a, $91
    ldh [$40], a  ; LCD and background on
done:
    halt
    jr done`;

const rv32 = `.org 0x80000000
    lui t0, 0x10000  # UART at 0x10000000
    la t1, msg
write:
    lbu t2, 0(t1)
    beqz t2, done
    sb t2, 0(t0)
    addi t1, t1, 1
    j write
done:
    j done

msg: .asciz "Hello, CIRCT!\\r\\n"`;

const sparc = `.org 0x10000
    rd %asr26, %g1    ! Core and thread
    srlx %g1, 8, %g2
    and %g2, 4, %g2
    sllx %g2, 3, %g2  ! Row offset 0 or 32
    set 0x1040, %g6
    add %g6, %g2, %g6
    stx %g1, [%g6]
    set 0x2000, %g7   ! Frame buffer
    add %g7, %g2, %g7
    clr %g3
    mov -1, %g4
row:
    stx %g4, [%g7]
    stx %g4, [%g7 + 16]
    srlx %g4, 1, %g4
    add %g3, 1, %g3
    stx %g3, [%g6 + 8]
    cmp %g3, 64
    bne row
    add %g7, 64, %g7  ! Delay slot

    stx %g3, [%g6 + 24]
    cmp %g2, 0
    bne done
    xor %g6, 32, %g7
wait:
    ldx [%g7 + 24], %g5
    cmp %g5, 64
    bne wait
    nop
    add %g3, %g5, %g5
    set 0x1000, %g6   ! Result and status
    stx %g5, [%g6 + 8]
    mov 1, %g1
    stx %g1, [%g6]
done:
    ba done
    nop`;

const x86 = `bits 16
org  0x100

start:
    mov ax, 0xb800  ; VGA text
    mov es, ax
    xor di, di
    mov si, msg
    mov ah, 0x0b    ; VGA color
    cld

write:
    lodsb
    test al, al
    jz done
    stosw           ; Write cell
    jmp write

done:
    cli
    hlt

msg db "HELLO, CIRCT!", 0`;

export function programTarget(id: string): ProgramTarget | null {
  switch (id) {
    case 'cpu':
      return {
        id, architecture: 'cpu8', label: 'CPU8 assembly', fileName: 'digits.asm',
        origin: 0x20, base: 0, sample: cpu8,
        help: 'LDI loads a byte. ALU operands select memory 0–15. Use LDA or STA [high,low] for indirect access. Labels, ORG, DB and DW are supported.'
      };
    case 'apple2':
    case 'mos6502':
      return {
        id, architecture: 'mos6502', label: '6502 assembly', fileName: 'hello.asm',
        origin: 0x800, base: 0, sample: mos,
        help: 'NMOS 6502 instructions, labels, .org, .byte and .word. Use # for immediates, $ for hex, and <label or >label for the low or high byte.'
      };
    case 'gameboy':
      return {
        id, architecture: 'lr35902', label: 'Game Boy · SM83 assembly', fileName: 'tiles.asm',
        origin: 0x150, base: 0, sample: gameboy,
        help: 'SM83 instructions, labels, ORG, DB and DW. Use [HL] for indirect loads, $ for hex and % for binary.'
      };
    case 'riscv':
    case 'riscv_pipeline':
    case 'riscv_linux':
      return {
        id, architecture: 'rv32', label: 'RV32 assembly', fileName: 'hello.s',
        origin: 0x80000000, base: 0, sample: rv32,
        help: 'RV32 integer instructions, ABI or x0–x31 registers, li, la, j, call and ret. Use .org, .byte, .word and .asciz for data. This program runs directly on the CPU, without an operating system.'
      };
    case 'sparc64':
      return {
        id, architecture: 'sparc64', label: 'SPARC V9 assembly', fileName: 'stripes.s',
        origin: 0x10000, base: 0, sample: sparc,
        help: 'Big-endian SPARC integer instructions, branches with delay slots, set, mov, cmp, .org, .word and .xword. Both cores share the program.'
      };
    case 'ao486':
    case 'ao486_cpu':
      return {
        id, architecture: 'x86', label: 'x86 assembly · 16-bit', fileName: 'hello.asm',
        origin: 0x100, base: 0x20000, sample: x86,
        help: '16-bit NASM-style subset with integer, memory, branch and string instructions. Use BITS 16, ORG, DB and DW. Labels are relative to segment 2000h. This program runs without DOS services.'
      };
    default:
      return null;
  }
}
