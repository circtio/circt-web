// Only the ID of a bundled runner, view or demonstration can come from a link.
// Keep these choices separate from the generated hardware definitions.
export const views = {
  system: 'ioTab', schematic: 'componentGraphTab', components: 'componentTab',
  memory: 'memoryTab', waveforms: 'vcdTab', editor: 'editorTab'
} as const;

export const boards = {
  apple2: { name: 'Apple II', cpu: '6502', input: 'Keyboard', memory: 'RAM', display: 'Video', sound: 'Speaker',
    screen: 'Apple II', note: 'The 6502 and the video circuit take turns using RAM. Select a block to follow its connections.' },
  cpu: { name: '8-bit CPU', cpu: 'CPU8', input: 'Keyboard', memory: 'RAM', display: 'Text display',
    screen: '80 × 24 display', note: 'The processor stores character codes in RAM. The display reads 80 characters per row starting at $0800.' },
  mos6502: { name: 'MOS 6502', cpu: '6502', input: 'Keyboard', memory: 'Memory', display: 'Display',
    screen: '6502 display', note: 'The 6502 drives a 16-bit address and exchanges one byte at a time with the board.' },
  gameboy: { name: 'Game Boy', cpu: 'SM83', input: 'Joypad', memory: 'Cartridge', display: 'LCD', sound: 'Audio',
    screen: 'Game Boy', note: 'The SM83 runs the cartridge program. The LCD controller scans a frame in 70,224 dots.' },
  ao486: { name: 'AO486 · MS-DOS', cpu: 'AO486', input: 'Keyboard', memory: 'RAM', display: 'VGA text', floppy: 'Floppy',
    screen: 'MS-DOS 6.22', note: 'The BIOS loads the boot sector from the floppy into RAM. Watch DOS write characters to the VGA text page.' },
  riscv: { name: 'RISC-V · xv6', cpu: 'RV32', input: 'UART RX', memory: 'Memory', display: 'UART TX',
    screen: 'xv6 console', note: 'The CPU boots xv6 from RAM. The serial port connects the shell to this console.' },
  riscv_linux: { name: 'RISC-V · Linux', cpu: 'RV32', input: 'UART RX', memory: 'Memory', display: 'UART TX',
    screen: 'Linux console', note: 'The bootstrap starts Linux on RV32. The kernel writes boot messages to the serial port.' },
  generic: { name: 'Generic IR', cpu: 'Logic', input: 'Inputs', display: 'Outputs',
    screen: 'Model ports', note: 'The map samples an input, an internal signal and an output from your design. Open the schematic for individual nets.' }
};
export type Runner = keyof typeof boards;
export type Block = 'cpu' | 'input' | 'memory' | 'display' | 'sound' | 'bus' | 'floppy';
export function knownRunner(id: string): Runner {
  return Object.hasOwn(boards, id) ? id as Runner : 'generic';
}

export function isSerial(runner: Runner) {
  return runner === 'riscv' || runner === 'riscv_linux';
}

export function blocksFor(runner: Runner): Partial<Record<Block, string>> {
  const b = boards[runner];
  if (!('memory' in b)) return { input: b.input, cpu: b.cpu, display: b.display };
  return { input: b.input, cpu: b.cpu, memory: b.memory, display: b.display,
    ...('sound' in b ? { sound: b.sound } : 'floppy' in b ? { floppy: b.floppy } : { bus: 'Data bus' }) };
}

export function describeBlock(runner: Runner, block: Block) {
  if (runner === 'ao486') {
    switch (block) {
      case 'cpu': return 'EIP is the instruction offset within the current code segment. The map samples it at the CPU’s write-back stage.';
      case 'memory': return 'The memory bus selects four bytes at a time. The map shows the byte address at the start of each group.';
      case 'input': return 'The counter advances when the keyboard accepts a key. DOS can then read it through the BIOS.';
      case 'display': return 'The 80 × 25 text page starts at $B8000. Each character uses one byte for its code and one for its appearance.';
    }
  }
  const uart = isSerial(runner);
  switch (block) {
    case 'cpu': return runner === 'generic' ? 'Internal logic connects the model’s inputs and outputs.'
      : 'The program counter (PC) identifies an instruction address. A change here shows that execution advanced between samples.';
    case 'memory': return runner === 'gameboy' ? 'The cartridge bus carries addresses and bytes between the handheld and the cartridge.'
      : runner === 'apple2' ? 'Video and the CPU share this address bus. A write is shown only when the RAM write enable is asserted.'
      : 'The processor selects a location on the address bus. A read or write appears when its control signal is sampled.';
    case 'bus': return 'The data bus carries a value to or from the processor. The address selects the destination or source.';
    case 'floppy': return 'LBA is the last sector number read from the write-protected floppy. Sector 0 holds the boot code.';
    case 'input': return uart ? 'Characters sent from the console enter the serial receive queue.'
      : runner === 'gameboy' ? 'Joypad buttons are active low. Press a direction and watch its bit drop to zero.'
      : runner === 'generic' ? 'Input ports bring external signals into the model.'
      : 'Focus the display and type a key. The board passes the character to the running program.';
    case 'sound': return runner === 'gameboy' ? 'The audio unit mixes channels into left and right outputs. This sample shows the left channel.'
      : 'Accessing $C030 flips the speaker output. Rapid transitions create sound even when the browser is muted.';
    case 'display': return uart ? 'The serial transmitter sends one byte at a time. The console accumulates those bytes as text.'
      : runner === 'gameboy' ? 'The LCD scans 160 × 144 pixels. The frame counter advances after each refresh.'
      : runner === 'generic' ? 'Output ports expose the results of the circuit to its surroundings.'
      : runner === 'cpu' ? 'Each byte from $0800 to $0F7F represents one character in the 80 × 24 display.'
      : 'Screen bytes are arranged in interleaved rows. The first graphics page starts at $2000 and the text page starts at $0400.';
  }
}

export const demos = [
  { id: 'video', runner: 'apple2', block: 'display', title: 'Drawing with memory', note: 'The 6502 draws grid lines in $2000–$3FFF. Focus the display and press a letter to change their color.' },
  { id: 'keyboard', runner: 'apple2', block: 'input', title: 'Keyboard echo', note: 'Focus the display and type. The 6502 reads the keyboard latch at $C000 and copies each character to screen RAM.' },
  { id: 'glider', runner: 'cpu', block: 'memory', title: 'A glider in RAM', note: 'Each # marks a live cell. The CPU8 copies successive glider patterns into the 80 × 24 screen, wrapping at the edges.' },
  { id: 'mandelbrot', runner: 'cpu', block: 'cpu', title: 'Computing a fractal', note: 'The CPU8 uses fixed-point arithmetic to draw the Mandelbrot set. Each result becomes a dot or a # in screen RAM.' },
  { id: 'cycles', runner: 'mos6502', block: 'cpu', title: 'Inside the 6502', note: 'Follow the program counter and bus as a short program writes to screen memory.' },
  { id: 'lcd', runner: 'gameboy', block: 'display', title: 'Scanning the LCD', note: 'The CPU scrolls the skyline by one pixel every frame. Hold Right to invert the LCD palette.' },
  { id: 'dos', runner: 'ao486', block: 'floppy', speed: 'max', title: 'Booting MS-DOS', note: 'Boot MS-DOS 6.22 from a floppy. At the A:\\> prompt, type VER and press Enter.' },
  { id: 'xv6', runner: 'riscv', block: 'display', title: 'Booting xv6', note: 'Watch the kernel start, then type ls and press Enter at the shell prompt.' },
  { id: 'linux', runner: 'riscv_linux', block: 'display', title: 'Booting Linux', note: 'Linux starts in RAM and sends its boot log through the UART. Booting can take several minutes.' }
] as const;
export type Demo = (typeof demos)[number];

export function linkedDemo(search: string, runner: string) {
  const id = new URLSearchParams(search).get('demo');
  return demos.find(d => d.runner === runner && d.id === id);
}

interface ViewOptions {
  // Null explicitly clears the selection supplied by a demo.
  focus?: string | null;
  demo?: string;
  inset?: boolean;
}

export function viewLink(href: string, runner: Runner, tab: string, speed: string, { focus, demo, inset }: ViewOptions = {}) {
  const url = new URL(href);
  const view = Object.entries(views).find(([, id]) => id === tab)?.[0] ?? 'system';
  url.hash = '';
  url.search = new URLSearchParams({ runner, view }).toString();
  if (demo && demos.some(d => d.runner === runner && d.id === demo)) url.searchParams.set('demo', demo);
  if (focus && Object.hasOwn(blocksFor(runner), focus)) url.searchParams.set('focus', focus);
  else if (focus === null && url.searchParams.has('demo')) url.searchParams.set('focus', 'none');
  if (inset !== undefined && (view === 'schematic' || view === 'components')) {
    url.searchParams.set('inset', inset ? '1' : '0');
  }
  if (speed === 'slow' || speed === 'max') url.searchParams.set('speed', speed);
  return url.href;
}
