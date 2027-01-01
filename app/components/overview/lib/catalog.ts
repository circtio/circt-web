import { isHistorical } from '../../processors/history';
import { historicBoards, historicDemos, instruments } from '../../processors/instruments';
import { isAo486Runner } from '../../ao486/preset';
import { experiments, isProcessor, processorId } from '../../processors/experiments';
import { systemComponents, type SystemComponentId } from '../../ao486/system_activity';

// Only the ID of a bundled runner, view or demonstration can come from a link.
// Keep these choices separate from the generated hardware definitions.
export const views = {
  system: 'ioTab', schematic: 'componentGraphTab', hierarchy: 'componentTab',
  memory: 'memoryTab', waveforms: 'vcdTab', editor: 'editorTab'
} as const;

export const boards = {
  ...historicBoards,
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
  sparc_t2: { name: 'OpenSPARC T2', cpu: 'Picked', input: 'Strands', memory: 'RAM', display: 'Rows', bus: 'Dual picks',
    screen: 'Strand scheduling', note: 'A single core selects strands from two groups of four. Each strand draws one row and then inverts it.' },
  a2o: { name: 'IBM A2O', cpu: 'POWER', input: 'Chains', memory: 'RAM', display: 'Product', bus: 'Wishbone',
    screen: 'Multiply dependencies', note: 'One POWER thread multiplies by three 64 times. Compare one accumulator with four independent accumulators.' },
  boom: { name: 'SonicBOOM v3', cpu: 'Commits', input: 'Pixels', memory: 'Last access', display: 'Mailbox', bus: 'TileLink',
    screen: 'Branch prediction', note: 'One RV64 tile counts the lit pixels. Change the pattern to see how often the core recovers from a wrong branch prediction.' },
  sparc_t1: { name: 'OpenSPARC T1', cpu: 'W-stage', input: 'Arrived', memory: 'L2 stores', display: 'Good traps', bus: 'DRAM reads',
    screen: '32-strand barrier', note: 'Eight cores wait for all 32 strands. Each strand writes its own word four times. The board checks the final words in L2.' },
  nvdla: { name: 'NVIDIA NVDLA', cpu: 'CSB writes', input: 'Workload', memory: 'Last write', display: 'Checked', bus: 'AXI reads',
    screen: 'MNIST digit recognition', note: 'Draw a digit or pick an MNIST sample. Watch five INT8 layers turn the image into ten scores, one for each digit.' },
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
  if ('bus' in b) return { input: b.input, cpu: b.cpu, memory: b.memory, bus: b.bus, display: b.display };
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
  if (isHistorical(runner)) {
    const parts = instruments[runner].instruments;
    return parts[block as keyof typeof parts]?.note ?? boards[runner].note;
  }
  if (isProcessor(runner)) {
    const index = { input: 0, cpu: 1, memory: 2, bus: 3, display: 4 }[block as 'input' | 'cpu' | 'memory' | 'bus' | 'display'];
    const notes = {
      nvdla: [
        'The CNN reads a 28 × 28 grayscale image. The filter inspector uses an 8 × 8 image with eight input channels.',
        'The host configures each convolution over the control bus and starts the memory reader last.',
        'The CNN reads each layer from the previous layer’s writes and stores ten signed scores at 0x7000. Filter results begin at 0x800.',
        'Every accepted 64-bit read returns input features or filter weights. The accelerator requests both through its DMA engine.',
        'Each layer ends with an interrupt. The board checks every output byte, including all intermediate feature maps.'
      ],
      sparc_t2: [
        'Each set bit enables one hardware strand. Bits 0–3 and 4–7 form separate pick groups.',
        'The mask shows the strands selected on the last clock. A pick can occur before the instruction retires.',
        'Each strand stores a 64-bit word at 0x1000 plus eight times its strand ID, then reloads it.',
        'This count advances on a clock where the core selects one strand from each group.',
        'A strand finishes when the second RAM bank accepts its inverted row at 0x1040 plus eight times its strand ID.'
      ],
      a2o: [
        'The serial ROM updates r4 four times. The parallel ROM updates r4, r5, r6 and r7 once each.',
        'The last completion PC comes from the two CP2 lanes. The four loop multiplies occupy 0x40 through 0x4C.',
        'The program stores the product at 0x1000 and reloads it before adding one.',
        'The bridge transfers one 32-bit word at a time with one wait cycle. The counter includes instruction fetches.',
        'The first result is the low 32 bits of 3⁶⁴. The second store at 0x1040 must be one greater.'
      ],
      boom: [
        'All three patterns contain sixteen set bits. The loop reads the least significant bit first.',
        'The reorder buffer commits instructions in program order. Only retired loop branches advance the pixel counter.',
        'The tile starts at 0x10000 and loads the input word from 0x80000000.',
        'The manager accepts one request at a time. It starts its response one cycle later.',
        'The tile stores the count and the incremented result at 0x10020000 and 0x10020004.'
      ],
      sparc_t1: [
        'Each bit marks a strand that reached the shared barrier. All 32 must arrive before the first leaves.',
        'The eight cores report virtual and physical PCs at writeback. The same instruction can appear again after a translation fault.',
        'The count excludes the first address translation fault for each strand. The final check reads the actual L2 arrays.',
        'This counter observes L2 read requests. The board supplies data only over the physical DDR2 pins.',
        'Each bit records a strand reaching Sun’s good trap. After 128 more clocks the board checks 129 bytes in L2.'
      ]
    };
    return notes[runner][index] ?? boards[runner].note;
  }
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
  { id: 'strands', runner: 'sparc_t2', block: 'bus', title: 'Draw with eight strands', note: boards.sparc_t2.note },
  { id: 'chains', runner: 'a2o', block: 'cpu', title: 'One chain or four?', note: boards.a2o.note },
  { id: 'pixels', runner: 'boom', block: 'cpu', title: 'Predict the pixels', note: boards.boom.note },
  { id: 'barrier', runner: 'sparc_t1', block: 'input', title: 'Wait for 32 strands', note: boards.sparc_t1.note },
  { id: 'mnist', runner: 'nvdla', block: 'display', title: 'Recognize handwritten digits', note: boards.nvdla.note },
  { id: 'filters', runner: 'nvdla', block: 'display', title: 'Find edges with NVDLA',
    note: 'Inspect the arithmetic of a single convolution. Select an output pixel to see its 3 × 3 neighborhood.' },
  ...historicDemos,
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
  const variant = url.searchParams.get('variant');
  const preserve = isProcessor(runner) && processorId(url.searchParams.get('runner')) === runner &&
    experiments[runner].variants.some(item => item.id === variant);
  url.hash = '';
  url.search = new URLSearchParams({ runner, view }).toString();
  if (fullWait) url.searchParams.set('startupKey', 'off');
  if (preserve && variant) url.searchParams.set('variant', variant);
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
