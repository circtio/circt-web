# RV32 pipeline exercise. All instructions are 32 bits for the stage PC view.
# The guest drives the UART on its own, including the incrementing digits.
.section .text
.option norvc
.option norelax
.global _start

_start:
  lui t0, 0x10000               # 16550 at 0x10000000
  la a0, banner
  jal ra, puts
  li t1, '0'
  li t2, '9'
digits:
  sb t1, 0(t0)
  addi t1, t1, 1
  bge t2, t1, digits

prompt:
  la a0, echo
  jal ra, puts
  li t3, 0
wait:
  lbu t1, 5(t0)                 # Wait for the receive-data-ready bit.
  andi t1, t1, 1
  beqz t1, wait
  lbu t1, 0(t0)
  li t2, 13
  beq t1, t2, prompt
  li t2, 10
  beq t1, t2, prompt
  li t2, 8
  bne t1, t2, print
  beqz t3, wait                 # Keep Backspace inside the entered text.
  addi t3, t3, -2
print:
  addi t3, t3, 1
  sb t1, 0(t0)
  j wait

puts:
  lbu t1, 0(a0)
  beqz t1, done
  sb t1, 0(t0)
  addi a0, a0, 1
  j puts
done:
  ret

banner:
  .asciz "RV32  IF ID EX MEM WB\r\nUART TX  "
echo:
  .asciz "\r\nEcho > "
  .balign 4
