# frozen_string_literal: true

# CPU8 program shared by the seven digital logic experiments.
ENTRY = 0xfffe
IMMEDIATE = 0x2a
DESTINATION = 0x0e

def program(immediate: IMMEDIATE, destination: DESTINATION)
  raise ArgumentError unless (0..255).cover?(immediate) && [0x0d, 0x0e].include?(destination)

  [0xa0, immediate, 0x20 | destination, 0xf0] # LDI, short STA, HLT
end

# Exact bytes of circt-web/assets/fixtures/cpu/software/print_hash_top_left.bin.
DISPLAY = [
  0xa0, 0x08, 0x2e, # pointer high
  0xa0, 0x00, 0x2f, # pointer low
  0xa0, 0x23,       # ASCII '#'
  0x20, 0x0e, 0x0f, # indirect store
  0xf0              # halt
].freeze

if ARGV.delete('--image')
  require 'json'
  puts JSON.generate(entry: ENTRY, bytes: program, display: DISPLAY)
  exit
end

require 'circt/examples/cpu8'

def boot(bytes = program, entry: ENTRY)
  board = CIRCT::Examples::CPU8::Harness.new
  board.load_program(bytes, entry)
  board.pc = entry
  board
end

def wire(board, name)
  board.cpu.internal_signals.fetch(name).get
end

# Drive the inputs of an isolated component and settle its outputs.
def drive(component, **pins)
  pins.each { |pin, value| component.set_input(pin, value) }
  component.propagate
end

def check(label, actual, expected)
  return if actual == expected

  raise "#{label} expected #{expected.inspect}, observed #{actual.inspect}"
end
