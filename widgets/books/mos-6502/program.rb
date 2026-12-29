# frozen_string_literal: true

# Standalone MOS 6502 images, shared by the Ruby harness and browser runner.
ENTRY = 0x8000
CHECKSUM = [
  0x20, 0x08, 0x80, # $8000  JSR SUM
  0x85, 0x20,       # $8003  STA $20
  0x6c, 0xff, 0x12, # $8005  JMP ($12FF)
  0xa9, 0x00,       # $8008  SUM   LDA #$00
  0xa2, 0x04,       # $800A        LDX #$04
  0x18,             # $800C  LOOP  CLC
  0x7d, 0xff, 0x02, # $800D        ADC $02FF,X
  0xca,             # $8010        DEX
  0xd0, 0xf9,       # $8011        BNE LOOP
  0x60              # $8013        RTS
].freeze
BUFFER = [0x02, 0x7f, 0x80, 0x81].freeze
POINTERS = { 0x12fe => 0x34, 0x12ff => 0x56, 0x1200 => 0x78, 0x1300 => 0x9a }.freeze
CHECKSUM_CLOCKS = 97

# Bubble sort from spec/examples/mos6502/integration/algorithms_spec.rb.
# The last lab assembles the source independently and checks all 40 bytes.
SORT = [
  0xa9, 0x00, 0x85, 0x20, 0xa2, 0x00, # $8000  OUTER
  0xb5, 0x10, 0x85, 0x21, 0xe8,       # $8006  INNER
  0xd5, 0x10, 0x90, 0x10, 0xf0, 0x0e, # $800B  CMP / BCC / BEQ
  0xb5, 0x10, 0xca, 0x95, 0x10, 0xe8, # $8011  swap
  0xa5, 0x21, 0x95, 0x10, 0xa9, 0x01, 0x85, 0x20,
  0xe0, 0x04, 0xd0, 0xe3,             # $801F  NO_SWAP
  0xa5, 0x20, 0xd0, 0xd9, 0x00        # $8023  test swap flag / BRK
].freeze
ITEMS = [5, 2, 8, 1, 9].freeze
SORT_LIMIT = 1024

if ARGV.delete('--image')
  require 'json'
  puts JSON.pretty_generate(entry: ENTRY, checksum: CHECKSUM, buffer: BUFFER,
                            pointers: POINTERS, clocks: CHECKSUM_CLOCKS,
                            sort: SORT, items: ITEMS, limit: SORT_LIMIT)
  exit
end

require 'circt/examples/mos6502'
MOS = CIRCT::Examples::MOS6502

def load_board(code = CHECKSUM, bytes: BUFFER, base: 0x0300)
  cpu = MOS::CPU.new('cpu').cache_combinational_behavior!(static_expressions: true)
  board = MOS::Harness.new(nil, cpu: cpu)
  board.load_program(code, ENTRY)
  bytes.each_with_index { |value, i| board.write_mem(base + i, value) }
  POINTERS.each { |address, value| board.write_mem(address, value) }
  [board, cpu]
end

# Sample the transaction before the active edge, then record the registers
# it produced. The hash uses the clock numbers printed in the waveform.
def capture(board, cpu, limit = CHECKSUM_CLOCKS)
  edges = {}
  1.upto(limit) do |clock|
    addr = cpu.get_output(:addr)
    rw = cpu.get_output(:rw)
    sync = cpu.get_output(:sync)
    byte = rw == 1 ? board.read_mem(addr) : cpu.get_output(:data_out)
    board.clock_cycle
    edges[clock] = { addr: addr, rw: rw, sync: sync, byte: byte,
                     pc: board.pc, a: board.a, x: board.x, sp: board.sp, p: board.p }
    break if board.halted?
  end
  edges
end
