# Machine program assembler

Choose a machine and edit its starter program. **Build .bin** assembles the
current text in the browser. **Load into memory** starts a fresh run of the
program at its first instruction. Rebuild and reload after editing.

| Machine | Default origin | What to try |
| --- | --- | --- |
| CPU8 | `$0020` | Change the first digit in `ldi '0'`. Direct `lda` and `sta` use byte addresses. In `sta [2,3]`, locations 2 and 3 hold the high and low address bytes. ALU instructions such as `add 6` read locations 0–15. Branches widen automatically. |
| MOS 6502 and Apple II | `$0800` | Use documented NMOS 6502 instructions. Try `lda #$41`, `lda ($20),y` or `sta $0400,x`. Page-one text starts at `$0400`. |
| Game Boy | `$0150` | Change the tile pattern in `ld a, %11000011`. SM83 operands include `[hl+]`, `[hl-]`, `ldh [$40],a` and CB-prefixed shifts and bit operations. Keep code in cartridge ROM. |
| RISC-V, Linux and pipeline | `0x80000000` | Write bytes to the UART at `0x10000000`. Use RV32 integer and multiply/divide instructions, CSR operations, ABI names or `x0`–`x31`, and aliases such as `li`, `la`, `call`, `j` and `ret`. |
| SPARC64 W1 | `0x10000` | Both cores run the program. Try integer ALU operations, `ldx`, `stx`, `set`, `mov`, `cmp` and branches. Fill the branch delay slot explicitly. Each frame row uses 32 bytes starting at `0x2000`. |
| AO486 system and CPU | `2000:0100` | Use 16-bit NASM-style integer, stack, branch, string and port I/O instructions. Try `mov byte [es:di], 'A'`. The bare-metal loader sets CS, DS, ES and SS to `2000h`. Use VGA memory at `B800:0000`. DOS services are unavailable. |

## Shared syntax

- Write one statement per line. Instructions and registers ignore case.
  Labels such as `loop:` and constants such as `COUNT = 10` or
  `.equ COUNT, 10` are case-sensitive. Branch operands name the destination.
- Use `;` for comments. RV32 and SPARC also accept `#`, and SPARC accepts `!`.
- Write integers as `42`, `0x2a`, `$2a`, `2Ah`, `0b101010`, `%101010` or `'*'`.
  Expressions support parentheses, integer arithmetic, shifts, bitwise
  operators, the current address (`$`, `*` or `.`), and low/high byte
  selectors (`<label`, `>label`). RV32 and SPARC support `%hi()` and `%lo()`.
- `org` or `.org` sets the logical start. A later forward origin fills the
  gap with zeros. `.balign 4` aligns the next item to four bytes, required
  for RV32 and SPARC instructions. Use `.space 16` for 16 zero bytes.
- `db`, `dw`, `dd` and `dq` emit 1, 2, 4 and 8 bytes per number. `.word`
  emits four bytes on RV32 and SPARC and two elsewhere. SPARC uses
  big-endian data. Use `.byte "Hello", 0` or `.asciz "Hello"` for a terminated
  byte string. Escapes include `\n`, `\r`, `\t`, `\0` and `\x41`.

## Images and source maps

The assembler produces a flat binary of at most 65,536 bytes. Board memory
and loader limits also apply. The editor accepts a single file of up to
262,144 characters. If a paste would exceed this limit, the editor leaves
the file unchanged. Sections stay in source order. The assembler has no
includes, macros or external linker.

Each map row holds a one-based source line, zero-based binary offset, physical
address, byte count and kind. Only instruction starts are breakpoint targets.
A pseudo-instruction may produce several machine instructions on the same
line. Data and padding also have rows so each byte can be traced to its
source. The AO486 logical offset `0x100` maps to physical address `0x20100`.

**Next instruction** (**F10** in the source) runs up to 8,192 clocks to
find the next mapped instruction. It can stop on the same line again,
including during a loop or a multi-instruction expansion. On W1, either
core can reach that instruction first. **Memory → Source** lets you check
the live bytes against the loaded program.
