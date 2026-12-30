const totals = new Intl.NumberFormat('en-US');
const singular = { events: 'event', accesses: 'access', requests: 'request', writebacks: 'writeback' };
type Unit = keyof typeof singular;

export function eventTotal(count: number, unit: Unit) {
  return `${totals.format(count)} ${count === 1 ? singular[unit] : unit}`;
}

// The hierarchy uses paths relative to system.v. DDR is the external memory
// interface on the top module, so there is no separate DDR instance to open.
function component<Id extends string>(
  id: Id, label: string, unit: Unit, description: string, ...counters: readonly string[]
) {
  return { id, path: id === 'ddr' ? 'top' : id, label, unit, description, counters } as const;
}

export const systemComponents = [
  component('ao486', 'AO486', 'writebacks',
    'CPU pipeline writeback completions, including individual iterations of string instructions.', 'cpu_writebacks'),
  component('cache', 'L2 cache', 'requests',
    'Read and write requests accepted by the L2 cache, including DMA.', 'cache_requests'),
  component('ddr', 'DDR RAM', 'requests',
    'Read and write requests on the external DDR bus. A burst counts once.', 'ddram_reads', 'ddram_writes'),
  component('iobus', 'I/O bus', 'accesses',
    'Port read and write strobes, including accesses to unmapped ports.', 'iobus_accesses'),
  component('dma', 'DMA', 'events',
    'DMA register accesses plus bytes written to memory by the DMA controller.', 'dma_io', 'dma_bytes'),
  component('pic', 'PIC', 'events',
    'Interrupt controller register accesses plus interrupts acknowledged by the CPU.', 'pic_io', 'irq_count'),
  component('pit', 'PIT', 'events',
    'Timer port accesses plus rising edges of the timer interrupt (IRQ0).', 'pit_io', 'pit_irq_edges'),
  component('rtc', 'RTC', 'events',
    'Real-time clock and CMOS port accesses plus rising edges of IRQ8.', 'rtc_io', 'rtc_irq_edges'),
  component('vga', 'VGA', 'events',
    'VGA port accesses, video memory reads and writes, and vertical sync pulses.',
    'vga_io', 'vga_reads', 'vga_writes', 'frames'),
  component('floppy', 'Floppy', 'events',
    'Floppy controller port accesses and sector reads.', 'floppy_io', 'floppy_sectors_read'),
  component('ide0', 'IDE 0', 'accesses',
    'Reads and writes to the primary IDE controller ports.', 'ide0_io'),
  component('ide1', 'IDE 1', 'accesses',
    'Reads and writes to the secondary IDE controller ports.', 'ide1_io'),
  component('ps2', 'PS/2', 'events',
    'PS/2 port accesses, including port 61h shared with the PIT, plus acknowledged keyboard interrupts (IRQ1).',
    'ps2_io', 'irq1_count'),
  component('joystick', 'Joystick', 'accesses',
    'Reads and writes to the joystick port (201h).', 'joystick_io'),
  component('sound', 'Sound', 'accesses',
    'Reads and writes to the Sound Blaster and FM synthesizer ports.', 'sound_io'),
  component('uart1', 'UART 1', 'accesses',
    'Reads and writes to the COM1 serial port registers.', 'uart1_io'),
  component('uart2', 'UART 2', 'accesses',
    'Reads and writes to the COM2 serial port registers.', 'uart2_io'),
  component('mpu', 'MPU MIDI', 'accesses',
    'Reads and writes to the MIDI interface ports.', 'mpu_io')
] as const;

export type SystemComponent = typeof systemComponents[number];
export type SystemComponentId = SystemComponent['id'];
type Reading = { value: number | null; delta: number; level: number };
export type SystemActivity = Readonly<Record<SystemComponentId, Readonly<Reading>>>;

interface Pins {
  readonly generation?: number;
  has_signal(name: string): boolean;
  peek(name: string): number;
  get_signal_idx?(name: string): number;
  peek_by_idx?(index: number): number;
}

// Cache worker snapshot slots once. An absent counter invalidates its whole
// measurement, since a partial sum would hide events from the user.
function counter(pins: Pins, name: string) {
  if (!pins.has_signal(name)) return null;
  const index = pins.get_signal_idx?.(name) ?? -1;
  const read = index >= 0 && pins.peek_by_idx ? () => pins.peek_by_idx!(index) : () => pins.peek(name);
  return { read, previous: 0 };
}

export class SystemActivitySampler {
  private readonly activity = {} as Record<SystemComponentId, Reading>;
  private readonly meters;
  private cycle?: number;
  private generation?: number;
  private elapsed = 0;

  constructor(private readonly pins: Pins) {
    this.meters = systemComponents.map(({ id, counters }) => {
      const reading: Reading = { value: null, delta: 0, level: 0 };
      this.activity[id] = reading;
      return { reading, counters: counters.map(name => counter(pins, name)) };
    });
  }

  reset() {
    this.cycle = undefined;
  }

  /** Reuses the snapshot. elapsedMs is running time, frozen while paused. */
  sample(cycle: number, elapsedMs: number): SystemActivity {
    const first = this.cycle == null || cycle < this.cycle || this.generation !== this.pins.generation;
    const fade = Math.max(0, elapsedMs - this.elapsed) / 800;
    for (const { reading, counters } of this.meters) {
      reading.delta = 0;
      reading.level = first ? 0 : Math.max(0, reading.level - fade);
      if (!first && cycle === this.cycle) continue;
      let total: number | null = 0;
      let delta = 0;
      for (const counter of counters) {
        const raw = counter?.read();
        if (!counter || raw == null || !Number.isFinite(raw)) {
          total = null;
          break;
        }
        // Subtract each uint32 independently so a wrap cannot mask a short
        // burst on another pin between two worker snapshots.
        const value = raw >>> 0;
        total += value;
        delta += (value - counter.previous) >>> 0;
        counter.previous = value;
      }
      if (first || total == null || reading.value == null) {
        reading.value = total;
        reading.level = 0;
      } else {
        reading.value += delta;
        reading.delta = delta;
        if (delta) reading.level = 1;
      }
    }
    this.cycle = cycle;
    this.generation = this.pins.generation;
    this.elapsed = elapsedMs;
    return this.activity;
  }
}
