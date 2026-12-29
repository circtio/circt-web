# frozen_string_literal: true

# The widget builder only needs the assembler from the examples checkout.
# A downloaded lab loads the same assembler through the public Ruby SDK.
IMAGE_MODE = ARGV.delete('--image')
if IMAGE_MODE
  require 'json'
  require_relative '../../../../circt-rb-examples/gems/circt-riscv/lib/circt/examples/riscv/utilities/assembler'
  RV = RHDL::Examples::RISCV
else
  require 'circt/examples/riscv'
  RV = CIRCT::Examples::RISCV
end

ASM = RV::Assembler
ENTRY = 0x8000_0000
UART = 0x1000_0000
VECTOR = ENTRY + 0x80

# x11 holds the MMIO base, x1 the masked status, x10 the payload.
def echo(base = UART)
  [
    ASM.lui(11, base >> 12),  # +00  UART base
    ASM.lbu(1, 11, 5),        # +04  line status
    ASM.andi(1, 1, 1),        # +08  receive data ready?
    ASM.beq(1, 0, -8),        # +0C  retry at +04
    ASM.lbu(10, 11, 0),       # +10  read receive buffer
    ASM.lbu(1, 11, 5),        # +14  line status
    ASM.andi(1, 1, 32),       # +18  transmitter ready?
    ASM.beq(1, 0, -8),        # +1C  retry at +14
    ASM.sb(10, 11, 0),        # +20  write transmit register
    ASM.jal(0, -32)           # +24  resume at +04
  ]
end

def vector_setup
  [ASM.lui(1, ENTRY >> 12), ASM.addi(1, 1, VECTOR - ENTRY),
   ASM.csrrw(0, 0x305, 1)]    # mtvec, direct mode
end

def supervisor
  vector_setup + [
    ASM.lui(1, 1), ASM.addi(1, 1, -2048),
    ASM.csrrw(0, 0x300, 1),  # mstatus.MPP = S
    ASM.lui(1, ENTRY >> 12), ASM.addi(1, 1, 40),
    ASM.csrrw(0, 0x341, 1), ASM.mret,
    ASM.lui(1, 0x80000), ASM.addi(1, 1, 1),
    ASM.csrrw(0, 0x180, 1)   # satp = Sv32, root PPN = 1
  ] + echo(0x1000)
end

def page_tables(writable)
  # The instruction superpage still covers ENTRY. Only the UART leaf varies.
  { 0x1800 => 0x2000_000b, 0x1000 => 0x801,
    0x2004 => writable ? 0x0400_0007 : 0x0400_0003 }
end

def interrupt_setup
  vector_setup + [
    ASM.lui(5, 0xc000), ASM.addi(6, 0, 1),
    ASM.sw(6, 5, 40),                    # PLIC priority[10] = 1
    ASM.lui(7, 0xc002), ASM.addi(12, 0, 1024),
    ASM.sw(12, 7, 0),                    # enable source 10
    ASM.lui(8, 0xc200), ASM.sw(0, 8, 0),  # threshold = 0
    ASM.lui(11, UART >> 12), ASM.sb(6, 11, 1), # RX interrupt
    ASM.addi(9, 0, 0x200), ASM.csrrw(0, 0x304, 9),
    ASM.addi(1, 0, 8), ASM.csrrw(0, 0x300, 1),
    ASM.jal(0, 0)                         # wait for an interrupt
  ]
end

def interrupt_handler
  [
    ASM.lw(14, 8, 4),         # claim the pending PLIC source
    ASM.lbu(10, 11, 0),       # receive one byte
    ASM.sb(10, 11, 0),        # echo it on this always-ready UART
    ASM.sw(14, 8, 4),         # complete the claimed source
    ASM.mret
  ]
end

if IMAGE_MODE
  puts JSON.pretty_generate(
    entry: ENTRY, vector: VECTOR, polling: echo, supervisor: supervisor,
    writable: page_tables(true), protected: page_tables(false),
    fault: [ASM.csrrs(1, 0x342, 0), ASM.csrrs(2, 0x343, 0), ASM.jal(0, 0)],
    interrupts: interrupt_setup, handler: interrupt_handler
  )
  exit
end

def drive(part, **pins)
  pins.each { |name, value| part.set_input(name, value) }
  part.propagate
end

def pulse(part, **pins)
  [0, 1].each { |level| drive(part, **pins, clk: level) }
end
