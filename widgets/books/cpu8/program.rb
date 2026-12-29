# frozen_string_literal: true

# CPU8 accepts a byte image. All addresses below assume entry at $0020.
ENTRY = 0x0020
TEXT_BASE = 0x0800

def checksum(data: 0xfd, check_byte: 3, cell: 810)
  raise RangeError unless (0..1919).cover?(cell)
  raise RangeError unless [data, check_byte].all? { |byte| (0..255).cover?(byte) }

  high, low = (TEXT_BASE + cell).divmod(256)
  [
    0xa0, high, 0x2e,       # $0020  LDI high, STA $0E
    0xa0, low, 0x2f,        # $0023  LDI low,  STA $0F
    0xa0, data, 0x2c,       # $0026  LDI data, STA $0C
    0xa0, check_byte,       # $0029  LDI check byte
    0x3c, 0x2d,             # $002B  ADD $0C,  STA $0D
    0xf8, 0x00, 0x35,       # $002D  JZ_LONG $0035
    0xa0, 0x4e,             # $0030  LDI 'N'
    0xf9, 0x00, 0x37,       # $0032  JMP_LONG $0037
    0xa0, 0x59,             # $0035  LDI 'Y'
    0x20, 0x0e, 0x0f,       # $0037  STA [$0E,$0F]
    0xf0                    # $003A  HLT
  ]
end

# Build the web fixture from this program and the original CPU8 example.
if ARGV.delete('--image')
  require 'json'
  file = File.expand_path('../../../assets/fixtures/cpu/software/mandelbrot_80x24.bin', __dir__)
  puts JSON.generate(entry: ENTRY, base: TEXT_BASE, code: checksum,
                     offsets: { high: 1, low: 4, data: 7, check_byte: 10 },
                     mandelbrot: File.binread(file).bytes)
  exit
end

require 'circt/examples/cpu8'

def boot(code = checksum, entry: ENTRY)
  board = CIRCT::Examples::CPU8::Harness.new
  board.load_program(code, entry)
  board.pc = entry
  board
end

# Clock zero is the sample after reset and loading the entry address.
def trace(board, clocks)
  yield 0 if block_given?
  1.upto(clocks) do |clock|
    break if board.halted
    board.clock_cycle
    yield clock if block_given?
  end
end

def pin(board, name)
  board.cpu.get_output(name)
end

def wire(board, name)
  board.cpu.internal_signals.fetch(name).value.to_i
end
