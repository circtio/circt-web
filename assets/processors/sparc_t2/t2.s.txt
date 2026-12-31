! SPARC V9, start at 0x20. Strand t draws row t, then inverts it.
! The 64-bit result for each row is in the low byte of its own word.
.text
_start:
    mov     1, %g1
    stxa    %g1, [%g0] 0x45
    membar  #Sync
    nop
    ldxa    [%g0] 0x63, %g2
    sll     %g2, 3, %g5
    sethi   4, %g3
    add     %g3, %g5, %g3
    mov     1, %g1
    mov     128, %g4
    sll     %g1, %g2, %g1
    srl     %g4, %g2, %g4
    or      %g1, %g4, %g1
    stx     %g1, [%g3]
    ldx     [%g3], %g4
    xor     %g4, 255, %g4
    stx     %g4, [%g3 + 64]
.Lpark:
    ba      .Lpark
    nop
    nop
