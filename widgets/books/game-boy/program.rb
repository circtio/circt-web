# Original SM83 diagnostic for the monochrome Game Boy model.
# ruby program.rb --image emits the boot ROM and three cartridge variants.
BOOT = Array.new(256, 0)
BOOT[0, 22] = [
  0x21, 0x00, 0x80,       # LD HL,$8000    first tile
  0x06, 0x10,             # LD B,16        two bytes for each of eight rows
  0x3e, 0x55,             # LD A,$55       repeating bit pattern
  0x22,                   # LD (HL+),A     store and advance HL
  0x05,                   # DEC B
  0x20, 0xfc,             # JR NZ,-4       loop to $0007
  0x3e, 0xe6, 0xe0, 0x47, # BGP = $E6
  0x3e, 0x91, 0xe0, 0x40, # LCDC = $91
  0xc3, 0xfc, 0x00        # JP $00FC
]
BOOT[0xfc, 4] = [0x3e, 1, 0xe0, 0x50] # Write FF50, continue at $0100

POLL = [
  0x3e, 0x20, 0xe0, 0x00, # Select directions in P1
  0xf0, 0x00,             # LDH A,($00)    sample P1
  0xe6, 1,                # AND 1          test the selected row's first bit
  0x20, 0xfa,             # JR NZ,-6       retry if released
  0x3e, 0xe4, 0xe0, 0x47, # BGP = $E4
  0x18, 0xfe              # JR -2          preserve the change
]

INTERRUPTS = [
  0x31, 0xfe, 0xff,       # LD SP,$FFFE
  0x3e, 0x20, 0xe0, 0x00, # Select directions
  0x3e, 1, 0xe0, 0xff,    # IE = 1         permit VBlank only
  0xfb, 0x00,             # EI, NOP        let EI take effect
  0x76, 0x18, 0xfd        # HALT, JR -3    wait again after RETI
]
VBLANK = [
  0xf0, 0x00, 0xe6, 1,    # Sample P1 and isolate bit zero
  0x3e, 0xe6,             # LD A,$E6       preserves flags
  0x20, 2,                # JR NZ,+2       skip next load if released
  0x3e, 0xe4,             # LD A,$E4
  0xe0, 0x47, 0xd9        # Write BGP and RETI
]

# Set up a steady DAC level, overflow the timer, shift eight serial bits.
WRITES = [
  [0x26, 0x80], [0x24, 0x77], [0x25, 0x10], [0x12, 0xf0],
  [0x06, 0xbc], [0x05, 0xff], [0x07, 0x05],
  [0x01, 0xa5], [0x02, 0x81]
]
DEVICES = WRITES.flat_map { |offset, byte| [0x3e, byte, 0xe0, offset] } + [
  0xf0, 2, 0xe6, 0x80, 0x20, 0xfa, # Poll bit 7 of SC until it clears
  0xf0, 1, 0x47,                   # Copy SB to B
  0xf0, 0x0f, 0x4f                 # Copy IF to C
]

# The host patches only immediate operands before reset.
if ARGV.delete('--image')
  require 'json'
  puts JSON.generate(
    boot: BOOT, tile: 6, entry: 0x100, vector: 0x40,
    programs: [
      { code: POLL, handler: [], row: 0x101, palette: 0x10b },
      { code: INTERRUPTS, handler: VBLANK, row: 0x104, palette: 0x49 },
      { code: DEVICES + POLL, handler: [], row: 0x131, palette: 0x13b,
        route: 0x109, timer: 0x119 }
    ]
  )
  exit
end

require 'circt/examples/gameboy'
DMG = CIRCT::Examples::GameBoy

def device(klass, **inputs)
  chip = klass.new
  chip.cache_combinational_behavior!(static_expressions: true)
  inputs.each { |name, value| chip.set_input(name, value) }
  chip
end

def edge(chip, clock = :clk, **inputs)
  inputs.each { |name, value| chip.set_input(name, value) }
  chip.set_input(clock, 0)
  chip.propagate
  yield if block_given? # Inspect signals just before the rising edge.
  chip.set_input(clock, 1)
  chip.propagate
end

def read_pins(chip, *pins)
  pins.map { |name| chip.get_output(name) }
end

def reset_cpu
  cpu = device(DMG::SM83, clken: 1, wait_n: 1, int_n: 1, nmi_n: 1, busrq_n: 1)
  edge(cpu, reset_n: 0, data_in: 0)
  cpu.set_input(:reset_n, 1)
  cpu
end

def board_dot(board, boot = BOOT, cart = [])
  index = board.get_output(:boot_rom_addr)
  address = board.get_output(:ext_bus_addr) | (board.get_output(:ext_bus_a15) << 15)
  edge(board, :clk_sys, boot_rom_do: boot.fetch(index, 0), cart_do: cart.fetch(address, 0))
end

def reset_board(boot = BOOT, joystick: 0xff)
  board = device(DMG::Gameboy, speedup: 1, joystick: joystick, reset: 1)
  board_dot(board, boot)
  board.set_input(:reset, 0)
  board
end
