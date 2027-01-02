import { historicIds, type Historical } from './history';
import { historicalExperiments, historicalPanels } from './historical_models';

const parts = ['input', 'cpu', 'memory', 'bus', 'display'] as const;
type Part = typeof parts[number];
type Pin<K extends Historical> = keyof typeof historicalPanels[K]['widths'] & string;
type Instrument = { label: string; pin: string; bits: number; note: string };

function system<K extends Historical>(runner: K, year: number, region: string,
  wiring: Record<Part, [string, Pin<K>, string]>) {
  const { label: name, variants: [demo] } = historicalExperiments[runner];
  const widths: Record<string, number> = historicalPanels[runner].widths;
  const instruments = {} as Record<Part, Instrument>;
  const labels = {} as Record<Part, string>;
  for (const part of parts) {
    const [label, pin, note] = wiring[part];
    instruments[part] = { label, pin, bits: widths[pin], note };
    labels[part] = label;
  }
  return { year, region, instruments, board: { ...labels, name, screen: demo.label, note: demo.description } };
}

export const instruments = {
  atari2600: system('atari2600', 1977, 'Cartridge', {
    input: ['Skimmer', 'skimmer', 'The joystick moves the skimmer beneath a falling spark. Fire speeds up the fall.'],
    cpu: ['6507', 'address', 'The cartridge bus presents twelve address bits for each read.'],
    memory: ['ROM byte', 'rom_byte', 'Read the current 4 KiB cartridge window. For F8, F6 and F4, the bank signal reports the selected bank.'],
    bus: ['Reads', 'reads', 'Count cartridge read strobes from the system.'],
    display: ['TIA frames', 'frames', 'The program times the beam by writing the television interface registers.']
  }),
  apollo: system('apollo', 1969, 'Fixed rope', {
    input: ['Restart', 'restart', 'Channel 77 records restart conditions during the lunar module test.'],
    cpu: ['Time pulse', 'phase', 'Twelve timing pulses sequence a memory cycle. Each high bit identifies a pulse.'],
    memory: ['Rope address', 'rope_addr', 'Fixed memory holds the Luminary 099 flight program in 16-bit words.'],
    bus: ['Rope reads', 'rope_reads', 'These reads happen on the fixed-memory interface of the gate network.'],
    display: ['Channel', 'channel', 'The monitor retains the latest channel data alongside memory addresses.']
  }),
  cray1: system('cray1', 1976, 'Central memory', {
    input: ['Length', 'vl', 'The vector length register determines how many elements participate in a vector instruction.'],
    cpu: ['Parcel', 'parcel', 'The CPU decodes instructions one 16-bit parcel at a time.'],
    memory: ['Last value', 'last', 'Each result written to central memory should be twice its source.'],
    bus: ['Stores', 'writes', 'The adapter checks the order and value of every accepted store.'],
    display: ['Sum', 'sum', 'The 64 doubled elements add up to 21,952.']
  }),
  pdp1: system('pdp1', 1960, 'Core memory', {
    input: ['Test word', 'test', 'The test switches change the relative speed of the two oscillators.'],
    cpu: ['Program counter', 'pc', 'An 18-bit computer uses a 12-bit address inside this field of core memory.'],
    memory: ['Core address', 'address', 'Each core word occupies three bytes in the inspector with its high bits first.'],
    bus: ['Stores', 'stores', 'The program stores updated oscillator positions in writable core memory.'],
    display: ['Dots', 'dots', 'An I/O transfer to device 07 deposits a point on the phosphor screen.']
  }),
  amiga: system('amiga', 1985, 'Chip RAM', {
    input: ['Boat X', 'sprite_x', 'The 68000 reads the joystick and updates the sprite position.'],
    cpu: ['68000', 'address', 'The processor starts from the ROM reset vectors and programs the custom chips.'],
    memory: ['Chip data', 'data', 'The CPU and the custom chips share the chip RAM interface.'],
    bus: ['Reads', 'reads', 'Read traffic includes display fetches as well as the boot program.'],
    display: ['Frames', 'frames', 'Denise combines bitplanes and sprites with palette changes from the Copper.']
  }),
  i4004: system('i4004', 1971, '4001 ROM', {
    input: ['Bus', 'bus', 'The shared four-bit bus carries addresses and data at different times.'],
    cpu: ['Accumulator', 'acc', 'The 4004 adds two earlier terms and keeps the low four bits.'],
    memory: ['Stored', 'stored', 'The program stores sixteen nibbles in 4002 RAM and reads them back.'],
    bus: ['Readbacks', 'terms', 'Each readback is checked in order against the expected sequence.'],
    display: ['Sum', 'sum', 'The sum adds the verified low nibbles. A carry marks overflow beyond 15.']
  }),
  ym2151: system('ym2151', 1984, 'Register writes', {
    input: ['Key on', 'gate', 'Channel zero plays one diagnostic tone. Releasing the key lets its envelope decay.'],
    cpu: ['FM register', 'reg_address', 'Each operator has separate frequency and envelope settings.'],
    memory: ['Data', 'reg_data', 'The inspector shows the latest byte sent to each register.'],
    bus: ['Writes', 'writes', 'The test respects the chip busy interval between writes.'],
    display: ['Samples', 'samples', 'The two signed outputs feed the waveform and playback at the chip sample rate.']
  }),
  pdp11: system('pdp11', 1975, 'Main memory', {
    input: ['Instruction', 'instruction', 'The program starts with one bit set in a 16-bit word.'],
    cpu: ['Program counter', 'pc', 'Shifts and exclusive OR generate the next row of Rule 90.'],
    memory: ['Address', 'address', 'The memory adapter acknowledges byte and word transfers from the W11.'],
    bus: ['Retired', 'retired', 'The counter advances when an instruction completes.'],
    display: ['DL11 bytes', 'chars', 'Read the serial output one character at a time until the processor halts.']
  }),
  psx: system('psx', 1994, 'Video memory', {
    input: ['GTE command', 'gte_opcode', 'RTPT projects three vertices. NCLIP computes the signed area to reject hidden faces.'],
    cpu: ['MIPS PC', 'pc', 'The CPU executes uncached instructions from the boot image at BFC00000.'],
    memory: ['VRAM address', 'vram_address', 'Each masked GPU write can update four adjacent 15-bit pixels.'],
    bus: ['GP0 writes', 'gp0_words', 'The 32-bit GPU command stream carries polygons and vertex colors.'],
    display: ['Display starts', 'frames', 'Each GP1 display-start command selects a view of VRAM. Several can occur during one screen refresh.']
  }),
  hp35: system('hp35', 1972, 'Calculator ROM', {
    input: ['Key', 'key', 'Each button sends an octal key code. Manual input replaces the remaining demo keys.'],
    cpu: ['Program counter', 'pc', 'The HP-35 executes ten-bit microinstructions in three ROM banks.'],
    memory: ['Opcode', 'opcode', 'The inspector shows each ten-bit instruction in a little-endian pair of bytes.'],
    bus: ['Keys', 'keys', 'The adapter holds each key for 1,200 clocks before releasing it.'],
    display: ['Digits', 'mantissa', 'The upper digits of register A and a mask in B drive the display.']
  }),
  altair8800: system('altair8800', 1975, '64 KiB RAM', {
    input: ['Switches', 'switches', 'The panel scans and debounces the sixteen switches. IN FF reads the upper byte.'],
    cpu: ['8080 PC', 'pc', 'The 8080 rotates a single bit and combines it with the sense switches.'],
    memory: ['Address', 'address', 'The actual shift-register chain latches the panel address and data.'],
    bus: ['OUT FF', 'outputs', 'Each write to port FF marks a new row in the ribbon.'],
    display: ['Serial bytes', 'chars', 'The receiver samples the 88-2SIO output pin at the center of each bit.']
  }),
  snes: system('snes', 1990, 'Work RAM', {
    input: ['Joypad', 'joypad', 'Automatic polling shifts the controller bits into a register during vertical blank.'],
    cpu: ['65C816', 'address', 'The processor reads a LoROM program and sets up the PPU with DMA.'],
    memory: ['ROM byte', 'data', 'The cartridge maps 32 KiB of ROM into the upper half of each bank.'],
    bus: ['PPU writes', 'ppu_writes', 'The peripheral bus carries background tiles and sprite-table updates.'],
    display: ['Frames', 'frames', 'The viewport samples 256 pixels on each of 224 visible scanlines.']
  })
};

export const historicBoards = Object.fromEntries(historicIds.map(id => [id, instruments[id].board])) as
  Record<Historical, typeof instruments[Historical]['board']>;
export const historicDemos = historicIds.map(runner => {
  const { demo: id, variants: [first] } = historicalExperiments[runner];
  return { id, runner, block: 'display', title: first.label, note: first.description, speed: 'max' } as const;
});
