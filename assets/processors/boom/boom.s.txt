# RV64, start at 0x10000. Count the lit pixels in a 32-bit pattern.
# Change only the RAM word at 0x80000000 between resets.
.text
.option norvc
.option norelax
_start:
    li      t0, 1
    slli    t0, t0, 31
    lw      t1, 0(t0)
    li      t2, 32
    li      a0, 0
.Lpixel:
    andi    t3, t1, 1
    beqz    t3, .Ldark
    addi    a0, a0, 1
.Ldark:
    srliw   t1, t1, 1
    addi    t2, t2, -1
    bnez    t2, .Lpixel
    sw      a0, 8(t0)
    lw      a1, 8(t0)
    addi    a1, a1, 1
    lui     t4, 0x10020
    sw      a0, 0(t4)
    fence   rw, rw
    sw      a1, 4(t4)
    fence   rw, rw
.Lpark:
    j       .Lpark
