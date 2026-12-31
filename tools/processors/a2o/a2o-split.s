# Big-endian POWER, entry 0. Start with the LiteX data translation setup.
# Boot setup follows IBM dev/src/asm/boot.s, IBM Corp. 2020, CC BY 4.0.
# https://creativecommons.org/licenses/by/4.0/
.text
_start:
    lis     3, 0x8c00
    li      0, 31
    li      2, 0x415
    li      4, 0
    li      8, 0x25f
    mtspr   1020, 3
    .long   0x7c4011a6      # eratwe r2, r0, 2
    .long   0x7c8009a6      # eratwe r4, r0, 1
    .long   0x7d0001a6      # eratwe r8, r0, 0
    isync
# 3^64 mod 2^32. This loop has 4 accumulators.
# The same three multiplies fold r4..r7 back into a single answer.
    li 3, 16
    li 4, 1
    li 5, 1
    li 6, 1
    li 7, 1
    li 8, 3
# Loop starts at 0x40. Observe the four completions at 0x40 through 0x4c.
.Lloop:
    mullw 4,4,8
    mullw 5,5,8
    mullw 6,6,8
    mullw 7,7,8
    addic. 3,3,-1
    bne .Lloop
    mullw 4,4,5
    mullw 4,4,6
    mullw 4,4,7
    stw     4, 0x1000(0)
    lwz     5, 0x1000(0)
    addi    5, 5, 1
    stw     5, 0x1040(0)
.Lpark:
    b       .Lpark
