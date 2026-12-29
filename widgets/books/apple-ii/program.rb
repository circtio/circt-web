# frozen_string_literal: true

ENTRY = 0x0200
ECHO = [
  0x2c, 0x51, 0xc0,  # $0200  BIT $C051      select text
  0xa2, 39,          # $0203  LDX #39        last column
  0xad, 0x00, 0xc0,  # $0205  LDA $C000      wait for a key
  0x10, 0xfb,        # $0208  BPL $0205      branch if bit 7 is clear
  0x9d, 0x00, 0x04,  # $020A  STA $0400,X    write the whole byte
  0x2c, 0x10, 0xc0,  # $020D  BIT $C010      clear the keyboard strobe
  0xe8,              # $0210  INX
  0xe0, 40,          # $0211  CPX #40
  0xd0, 0xf0,        # $0213  BNE $0205      next column
  0xa2, 0x00,        # $0215  LDX #0         wrap
  0x4c, 0x05, 0x02   # $0217  JMP $0205
].freeze

DIAGNOSTIC = ECHO.dup
DIAGNOSTIC[20] = 0x05 # after the second write, BNE $021A
DIAGNOSTIC.concat([
  0xad, 0x60, 0xc0,  # $021A  LDA $C060      game input 0
  0x8d, 0x00, 0x03,  # $021D  STA $0300
  0x2c, 0x30, 0xc0,  # $0220  BIT $C030      toggle speaker
  0xad, 0x00, 0xc6,  # $0223  LDA $C600      slot 6 ROM
  0x8d, 0x01, 0x03,  # $0226  STA $0301
  0x2c, 0xe9, 0xc0,  # $0229  BIT $C0E9      disk motor on
  0xad, 0xec, 0xc0,  # $022C  LDA $C0EC      read disk data
  0x8d, 0x02, 0x03,  # $022F  STA $0302
  0x2c, 0xe8, 0xc0,  # $0232  BIT $C0E8      disk motor off
  0x2c, 0x30, 0xc0,  # $0235  BIT $C030      toggle speaker again
  0x4c, 0x38, 0x02   # $0238  JMP $0238
]).freeze

TERMINAL = [
  0x2c, 0x51, 0xc0,  # $0200  BIT $C051
  0xa9, 0x00,        # $0203  LDA #$00
  0x85, 0x00,        # $0205  STA $00        low byte of row base
  0xa9, 0x04,        # $0207  LDA #$04
  0x85, 0x01,        # $0209  STA $01        high byte of row base
  0xa0, 37,          # $020B  LDY #37        column
  0xa9, 0xbe,        # $020D  LDA #$BE       '>'
  0x91, 0x00,        # $020F  STA ($00),Y
  0xc8,              # $0211  INY
  0xad, 0x00, 0xc0,  # $0212  LDA $C000
  0x10, 0xfb,        # $0215  BPL $0212
  0x2c, 0x10, 0xc0,  # $0217  BIT $C010
  0x91, 0x00,        # $021A  STA ($00),Y
  0xc8,              # $021C  INY
  0xc0, 40,          # $021D  CPY #40
  0xd0, 0xf1,        # $021F  BNE $0212
  0xa0, 0x00,        # $0221  LDY #0
  0xa5, 0x00,        # $0223  LDA $00
  0x49, 0x80,        # $0225  EOR #$80       alternate the first two rows
  0x85, 0x00,        # $0227  STA $00
  0x2c, 0x30, 0xc0,  # $0229  BIT $C030
  0x4c, 0x12, 0x02   # $022C  JMP $0212
].freeze

# Testbench time is in complete 14 MHz clock periods, starting at tick 1.
RESET_TICKS = 14
FIRST_TICK = 215
SPACING = 865
DWELL = 5
SCANS = [0x1c, 0x32, 0x1e].freeze # A, B, 2

def frame(scan)
  bits = Array.new(8) { |i| scan[i] }
  [0, *bits, bits.sum.even? ? 1 : 0, 1]
end

if ARGV.delete('--image')
  require 'json'
  puts JSON.pretty_generate(
    entry: ENTRY, echo: ECHO, diagnostic: DIAGNOSTIC, terminal: TERMINAL,
    reset: RESET_TICKS, first_tick: FIRST_TICK, spacing: SPACING, dwell: DWELL,
    frames: SCANS.to_h { |scan| [scan, frame(scan)] }
  )
  exit
end

require 'circt/examples/apple2'
Apple = CIRCT::Examples::Apple2

def text_address(row, column, page = 1)
  page * 0x400 + ((row & 7) << 7) + (row >> 3) * 40 + column
end

def initialize_board
  board = Apple::Apple2.new('board').cache_combinational_behavior!(static_expressions: true)
  { clk_14m: 0, flash_clk: 0, ram_do: 0, pd: 0, ps2_clk: 1, ps2_data: 1,
    gameport: 0, pause: 0, reset: 1 }.each { |pin, value| board.set_input(pin, value) }
  board
end

# The external memory sees the address from the low half of each clock.
def tick_board(board, memory)
  board.set_input(:clk_14m, 0)
  board.propagate
  address = board.get_output(:ram_addr)
  board.set_input(:ram_do, memory[address])
  board.propagate
  board.set_input(:clk_14m, 1)
  board.propagate
  address = board.get_output(:ram_addr)
  if board.get_output(:ram_we) == 1 && address < 0xc000
    memory[address] = board.get_output(:d)
  end
end

def run_board(program, ticks:, scans: SCANS.first(2), gameport: 0, entry: ENTRY)
  memory = Array.new(65_536, 0)
  memory[0xfffc, 2] = [entry & 255, entry >> 8]
  memory[ENTRY, program.length] = program
  board = initialize_board
  board.set_input(:gameport, gameport)
  events = {}
  scans.each_with_index do |scan, index|
    start = FIRST_TICK + index * SPACING
    frame(scan).each_with_index do |bit, i|
      [1, 0, 1].each_with_index do |level, j|
        events[start + (3 * i + j) * DWELL] = [level, bit]
      end
    end
  end
  1.upto(ticks) do |t|
    board.set_input(:reset, 0) if t == RESET_TICKS + 1
    if (event = events[t])
      board.set_input(:ps2_clk, event.first)
      board.set_input(:ps2_data, event.last)
    end
    tick_board(board, memory)
    yield t, board, memory if block_given?
  end
  memory
end

# Isolated component experiments use the same two clock levels without RAM.
def pulse_chip(chip)
  [0, 1].each do |level|
    chip.set_input(:clk_14m, level)
    chip.propagate
  end
end
