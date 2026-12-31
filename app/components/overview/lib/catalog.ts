import { isAo486Runner } from '../../ao486/preset';
import { systemComponents, type SystemComponentId } from '../../ao486/system_activity';

// Only the ID of a bundled runner, view or demonstration can come from a link.
// Keep these choices separate from the generated hardware definitions.
export const views = {
  system: 'ioTab', schematic: 'componentGraphTab', hierarchy: 'componentTab',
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
  sparc64: { name: 'SPARC64 · W1', cpu: 'Core 0', cpu1: 'Core 1', memory: 'Shared RAM', display: 'Mailbox', bus: 'Wishbone',
    screen: 'Sierpiński triangle', note: 'Two SPARC cores draw alternating rows in shared RAM. Each dot is one bit written by a core.' },
  ao486: { name: 'AO486 · Full system', screen: 'MS-DOS 6.22',
    note: 'Follow the processor, memory and peripherals as DOS boots. Select a device to see what its counter measures.' },
  ao486_cpu: { name: 'AO486 · CPU only', cpu: 'AO486', input: 'Keyboard', memory: 'RAM', display: 'VGA text', floppy: 'Floppy',
    screen: 'MS-DOS 6.22', note: 'The BIOS loads the boot sector from the floppy into RAM. Watch DOS write characters to the VGA text page.' },
  riscv_pipeline: { name: 'RISC-V · Pipeline', cpu: 'RV32', input: 'UART RX', memory: 'Memory', display: 'UART TX',
    screen: 'Five-stage pipeline', note: 'Follow an instruction from fetch to write-back. The program prints a banner and then echoes serial input.' },
  riscv: { name: 'RISC-V · xv6', cpu: 'RV32', input: 'UART RX', memory: 'Memory', display: 'UART TX',
    screen: 'xv6 console', note: 'The CPU boots xv6 from RAM. The serial port connects the shell to this console.' },
  riscv_linux: { name: 'RISC-V · Linux', cpu: 'RV32', input: 'UART RX', memory: 'Memory', display: 'UART TX',
    screen: 'Linux console', note: 'The bootstrap starts Linux on RV32. The kernel writes boot messages to the serial port.' },
  generic: { name: 'Custom design', cpu: 'Logic', input: 'Inputs', display: 'Outputs',
    screen: 'Model ports', note: 'The map samples an input, an internal signal and an output from your design. Open the schematic for individual nets.' }
};
export type Runner = keyof typeof boards;
export type Block = 'cpu' | 'cpu1' | 'input' | 'memory' | 'display' | 'sound' | 'bus' | 'floppy';
export type MapTarget = Block | SystemComponentId;
const systemLabels = Object.fromEntries(systemComponents.map(device => [device.id, device.label]));
export function knownRunner(id: string): Runner {
  return Object.hasOwn(boards, id) ? id as Runner : 'generic';
}

export function isSerial(runner: Runner) {
  return runner === 'riscv' || runner === 'riscv_linux' || runner === 'riscv_pipeline';
}

export function blocksFor(runner: Runner): Partial<Record<MapTarget, string>> {
  if (runner === 'ao486') return systemLabels;
  if (runner === 'sparc64') {
    const { cpu, cpu1, bus, memory, display } = boards.sparc64;
    return { cpu, cpu1, bus, memory, display };
  }
  const b = boards[runner];
  if (!('memory' in b)) return { input: b.input, cpu: b.cpu, display: b.display };
  return { input: b.input, cpu: b.cpu, memory: b.memory, display: b.display,
    ...('sound' in b ? { sound: b.sound } : 'floppy' in b ? { floppy: b.floppy } : { bus: 'Data bus' }) };
}

// Preserve shared selections from the earlier five-block board map.
const previousTargets = { cpu: 'ao486', memory: 'cache', input: 'ps2', display: 'vga' } as const;
export function mapTarget(runner: Runner, name: string): MapTarget | undefined {
  if (runner === 'ao486' && Object.hasOwn(previousTargets, name)) {
    return previousTargets[name as keyof typeof previousTargets];
  }
  if (Object.hasOwn(blocksFor(runner), name)) return name as MapTarget;
}

export function describeBlock(runner: Runner, block: MapTarget) {
  if (runner === 'ao486') return systemComponents.find(c => c.id === block)?.description;
  if (runner === 'sparc64') {
    switch (block) {
      case 'cpu': return 'Core 0 starts with one lit cell and draws the even rows. It waits for both cores to verify their work.';
      case 'cpu1': return 'Core 1 starts with two lit cells and draws the odd rows. It writes its verified row count to shared RAM.';
      case 'bus': return 'The Wishbone bridge serves both cores. The count advances when memory acknowledges a transfer.';
      case 'memory': return 'The cores share a 4 KiB framebuffer at $2000–$2FFF. Each row takes four 64-bit writes.';
      case 'display': return 'Each core checks its rows. Core 0 publishes the total at $1008 and writes the final status at $1000.';
    }
  }
  if (runner === 'ao486_cpu') {
    switch (block) {
      case 'cpu': return 'EIP is the instruction offset within the current code segment. The map samples it at the CPU’s write-back stage.';
      case 'memory': return 'The memory bus selects four bytes at a time. The map shows the byte address at the start of each group.';
      case 'input': return 'The counter advances when the keyboard accepts a key. DOS can then read it through the BIOS.';
      case 'display': return 'The 80 × 25 text page starts at $B8000. Each character uses one byte for its code and one for its appearance.';
    }
  }
  if (runner === 'riscv_pipeline' && block === 'cpu') {
    return 'The fetch address feeds the first stage. A stall holds instructions in place. A taken branch discards instructions fetched on the old path.';
  }
  const uart = isSerial(runner);
  switch (block) {
    case 'cpu1': return 'The second processor shares the memory bus.';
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
  { id: 'glider', runner: 'cpu', block: 'memory', title: 'A glider in RAM', note: 'The CPU8 writes each # into screen RAM. Zoom joins the four corners so you can follow the glider across the edges.' },
  { id: 'mandelbrot', runner: 'cpu', block: 'cpu', title: 'Computing a fractal', note: 'The CPU8 uses fixed-point arithmetic to draw the Mandelbrot set. Each result becomes a dot or a # in screen RAM.' },
  { id: 'cycles', runner: 'mos6502', block: 'cpu', title: 'Inside the 6502', note: 'Follow the program counter and bus as a short program writes to screen memory.' },
  { id: 'lcd', runner: 'gameboy', block: 'display', title: 'Scanning the LCD', note: 'The CPU scrolls the skyline by one pixel every frame. Hold Right to invert the LCD palette.' },
  { id: 'triangle', runner: 'sparc64', block: 'memory', title: 'Two cores, one triangle', note: 'Core 0 draws even rows and core 1 draws odd rows. A cell lights up when exactly one of its two diagonal neighbors above is lit.' },
  { id: 'dos', runner: 'ao486', block: 'floppy', speed: 'max', title: 'Booting MS-DOS', note: 'Watch the full board read a floppy, move data through DMA and display the DOS prompt on VGA.' },
  { id: 'dos-cpu', runner: 'ao486_cpu', block: 'floppy', speed: 'max', title: 'DOS on the CPU core', note: 'Boot MS-DOS 6.22 on the AO486 CPU with simulated PC devices. At the A:\\> prompt, type VER and press Enter.' },
  { id: 'pipeline', runner: 'riscv_pipeline', block: 'cpu', title: 'Inside a five-stage CPU', note: 'Watch instructions move between stages. When Echo > appears, send a line to see it travel through the UART.' },
  { id: 'xv6', runner: 'riscv', block: 'display', title: 'Booting xv6', note: 'Watch the kernel start, then type ls and press Enter at the shell prompt.' },
  { id: 'linux', runner: 'riscv_linux', block: 'display', title: 'Booting Linux', note: 'Linux starts in RAM and sends its boot log through the UART. Booting can take several minutes.' }
] as const;
export type Demo = (typeof demos)[number];

export function linkedDemo(search: string, runner: string) {
  const demo = new URLSearchParams(search).get('demo');
  const id = runner === 'sparc64' && demo === 'squares' ? 'triangle'
    : runner === 'ao486_cpu' && demo === 'dos' ? 'dos-cpu' : demo;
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
  const fullWait = isAo486Runner(runner) && url.searchParams.get('startupKey') === 'off';
  url.hash = '';
  url.search = new URLSearchParams({ runner, view }).toString();
  if (fullWait) url.searchParams.set('startupKey', 'off');
  const example = demos.find(d => d.runner === runner && d.id === demo);
  if (example) url.searchParams.set('demo', example.id);
  if (focus && mapTarget(runner, focus)) url.searchParams.set('focus', focus);
  else if (focus === null && url.searchParams.has('demo')) url.searchParams.set('focus', 'none');
  if (inset !== undefined && (view === 'schematic' || view === 'hierarchy')) {
    url.searchParams.set('inset', inset ? '1' : '0');
  }
  if (speed === 'slow' || speed === 'max' || (speed === 'normal' && example && 'speed' in example)) {
    url.searchParams.set('speed', speed);
  }
  return url.href;
}
