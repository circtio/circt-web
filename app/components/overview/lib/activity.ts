import { isAo486Runner } from '../../ao486/preset';
import { isHistorical } from '../../processors/history';
import { instruments } from '../../processors/instruments';
import { isProcessor } from '../../processors/experiments';
import { canSamplePin, type SnapshotSource } from '../../sim/runtime/backend_defs';

/** A sample is a view of the latest accepted machine state, never an instruction trace. */
export interface Reading {
  /** Strength of recent changes, independent of whether a pin is high. */
  level: number;
  /** A one-sample event, such as a strobe or a dirty frame, independent of the held value. */
  event?: boolean;
  baseline?: boolean;
  value: number | null;
  label: string;
  bits: number;
}

export interface ActivitySnapshot {
  cpu: Reading;
  cpu1: Reading;
  memory: Reading;
  bus: Reading;
  input: Reading;
  display: Reading;
  sound: Reading;
  floppy: Reading & { lastLba: number | null; sectorsRead: number | null; sectorsWritten: number | null };
  address: number | null;
  data: number | null;
  addressBits: number;
  dataBits: number;
  operation: 'read' | 'write' | null;
}

export interface ActivityBatch {
  speaker_toggles?: number;
  key_cleared?: boolean;
  text_dirty?: boolean;
  /** Raw active-low Game Boy joypad pins that were clocked by the worker. */
  joystick?: number;
  /** A one-shot host event. It does not imply that hardware consumed the byte. */
  inputSent?: boolean;
}

export interface Pins extends SnapshotSource {
  has_signal(name: string): boolean;
  peek(name: string): number;
  get_signal_idx?(name: string): number;
  peek_by_idx?(index: number): number;
  input_names?(): readonly string[];
  output_names?(): readonly string[];
  runner_frame_count?(): number;
  runner_riscv_uart_tx_len?(): number;
}

interface SignalDirectory {
  names?: readonly string[];
  widths?: ReadonlyMap<string, number>;
  signalInfo?: ReadonlyMap<string, { kind: string }>;
  clockCandidates?: readonly string[];
}

type Sample = () => number | null;
const unavailable = () => null;

// Resolve aliases and slots once. WorkerSimulator reads only its local snapshot,
// and native Game Boy pins can be read by index without encoding names each time.
export function pin(sim: Pins, name: string): Sample {
  if (!sim.has_signal(name) || !canSamplePin(sim, name)) return unavailable;
  const slot = sim.get_signal_idx?.(name) ?? -1;
  return slot >= 0 && sim.peek_by_idx
    ? () => sim.peek_by_idx!(slot) >>> 0
    : () => sim.peek(name) >>> 0;
}

function hostCounter(sim: Pins, name: string): Sample {
  const read = pin(sim, name);
  return () => {
    const value = read();
    return value === 0xffffffff ? null : value;
  };
}

class Meter implements Reading {
  level = 0;
  event = false;
  baseline = true;
  value: number | null = null;
  label: string;

  constructor(readonly name: string, readonly bits = 0, readonly read: Sample = unavailable) {
    this.label = name;
  }

  observe(first: boolean, fade: number, event = false, value = this.read()) {
    const changed = !first && value !== this.value;
    this.baseline = first;
    this.event = event;
    this.value = value;
    this.level = first ? 0 : Math.max(0, this.level - fade);
    if (event || changed) this.level = Math.min(1, this.level + 0.65);
    if (!this.level) this.label = this.name;
  }

  // The first available count after a gap establishes a new baseline.
  observeCount(first: boolean, fade: number, value = this.read()) {
    this.observe(first || this.value == null || value == null, fade, false, value);
  }
}

// Plot transfers, including repeated visits to the same sector. The LBA
// itself is useful on the map, but can stay at zero through multiple reads.
class FloppyMeter extends Meter {
  lastLba: number | null = null;
  sectorsRead: number | null = null;
  sectorsWritten: number | null = null;

  constructor(private readonly reads: Sample = unavailable, private readonly writes: Sample = unavailable,
    private readonly lba: Sample = unavailable) {
    super('Sectors', 32);
  }

  sample(first: boolean, fade: number) {
    this.lastLba = this.lba();
    this.sectorsRead = this.reads();
    this.sectorsWritten = this.writes();
    const total = this.sectorsRead == null || this.sectorsWritten == null
      ? null : this.sectorsRead + this.sectorsWritten;
    this.observeCount(first, fade, total);
  }
}

// Prefer a register for the internal state and a wide data port over a
// single control bit. Resolve once so every column describes the same pin.
// The simulator's snapshot slots cannot represent more than 32 bits.
function representative(sim: Pins, meta: SignalDirectory | null, names: readonly string[], label: string) {
  let best: Meter | undefined;
  for (const name of names) {
    const bits = meta?.widths?.get(name) ?? 0;
    if (bits > 32 || meta?.clockCandidates?.includes(name) || /(^|[_.])(clk|clock)([_.]|$)/i.test(name)) continue;
    const register = meta?.signalInfo?.get(name)?.kind === 'regs';
    if (!register && best && bits <= best.bits) continue;
    const read = pin(sim, name);
    if (read === unavailable) continue;
    best = new Meter(name, bits, read);
    if (register) break;
  }
  return best ?? new Meter(label);
}

function strobes(read: Sample, write: Sample) {
  return (): ActivitySnapshot['operation'] => {
    const r = read() === 1, w = write() === 1;
    return r === w ? null : w ? 'write' : 'read';
  };
}

// A sampled write can identify a screen update even on a CPU-only model.
// The last eight bytes of each interleaved Apple II row group are unused.
function screenAddress(runner: string, address: number | null) {
  if (address == null) return false;
  if (isAo486Runner(runner)) return address >= 0xb8000 && address < 0xb8000 + 80 * 25 * 2;
  if (runner === 'cpu') return address >= 0x800 && address < 0x800 + 80 * 24;
  if (runner !== 'apple2' && runner !== 'mos6502') return false;
  return (address & 0x7f) < 120 && ((address >= 0x400 && address < 0x800)
    || (address >= 0x2000 && address < 0x4000));
}

export class ActivitySampler {
  private cpu = new Meter('PC');
  private memory = new Meter('Address');
  private cpu1 = new Meter('Core 1 PC');
  private pads?: Meter;
  private ready: Sample = unavailable;
  private bus = new Meter('Data');
  private input = new Meter('Input');
  private display = new Meter('Display');
  private sound = new Meter('Sound');
  private floppy = new FloppyMeter();
  private direction: () => ActivitySnapshot['operation'] = unavailable;
  private dataIn: Sample = unavailable;
  private dataOut: Sample = unavailable;
  private readonly snapshot: ActivitySnapshot;
  private cycle?: number;
  private time = 0;

  constructor(private readonly runner: string, sim: Pins, meta: SignalDirectory | null = null) {
    const read = (name: string) => pin(sim, name);
    const meter = (label: string, bits: number, name: string) => new Meter(label, bits, read(name));
    switch (runner) {
      case 'apple2': {
        // Shared CPU/video address. An inactive write enable alone does not
        // establish a RAM read. The RAM output pin is still observable.
        this.cpu = meter('PC', 16, 'pc_debug');
        this.memory = meter('RAM address', 16, 'ram_addr');
        this.direction = strobes(unavailable, read('ram_we'));
        this.dataIn = read('ram_do');
        this.dataOut = read('d');
        this.input = meter('Key latch', 8, 'k');
        this.display = sim.has_signal('video_address')
          ? meter('Video address', 16, 'video_address') : meter('Video', 1, 'video');
        this.sound = meter('Speaker', 1, 'speaker');
        break;
      }
      case 'cpu':
        this.cpu = meter('PC', 16, 'pc_out');
        this.memory = meter('Address', 16, 'mem_addr');
        this.direction = strobes(read('mem_read_en'), read('mem_write_en'));
        this.dataIn = read('mem_data_in');
        this.dataOut = read('mem_data_out');
        break;
      case 'mos6502': {
        this.cpu = meter('PC', 16, 'reg_pc');
        this.memory = meter('Address', 16, 'addr');
        const rw = read('rw');
        this.direction = () => {
          const bit = rw();
          return bit === 0 ? 'write' : bit === 1 ? 'read' : null;
        };
        this.dataIn = read('data_in');
        this.dataOut = read('data_out');
        break;
      }
      case 'gameboy': {
        this.cpu = meter('PC', 16, 'debug_pc');
        const low = read('ext_bus_addr'), high = read('ext_bus_a15');
        this.memory = new Meter('Cart address', 16, () => {
          const lo = low(), hi = high();
          return lo == null || hi == null ? null : (hi << 15) | lo;
        });
        this.direction = strobes(read('cart_rd'), read('cart_wr'));
        this.dataIn = read('cart_do');
        this.dataOut = read('cart_di');
        this.input = meter('Joypad', 8, 'joystick');
        this.display = sim.runner_frame_count
          ? new Meter('Frame', 32, () => sim.runner_frame_count!()) : meter('LCD', 2, 'lcd_data_gb');
        this.sound = meter('Audio L', 16, 'audio_l');
        break;
      }
      case 'sparc64': {
        // Each 48-bit PC is exactly representable in JS. The W1 memory
        // interface exposes a 40-bit physical address with requester tags.
        const pair = (name: string, bits: number) => {
          const lo = read(name + '_lo'), hi = read(name + '_hi');
          const mask = 2 ** (bits - 32) - 1;
          return () => {
            const low = lo(), high = hi();
            return low == null || high == null ? null : (high & mask) * 0x100000000 + low;
          };
        };
        this.cpu = new Meter('Core 0 PC', 48, pair('core0_pc', 48));
        this.cpu1 = new Meter('Core 1 PC', 48, pair('core1_pc', 48));
        const count = read('wb_count'), we = read('wb_we'), address = pair('wb_addr', 40);
        this.bus = new Meter('Transfers', 32, count);
        this.memory = new Meter('Last address', 40, () => count() ? address() : null);
        this.direction = () => count() ? (we() ? 'write' : 'read') : null;
        this.dataIn = this.dataOut = read('wb_data_lo');
        const stores = read('mailbox_writes'), result = read('mailbox_result');
        this.display = new Meter('Verified rows', 32, () => (stores() ?? 0) & 2 ? result() : null);
        break;
      }
      case 'nvdla':
        this.input = meter('Workload', 2, 'filter');
        this.cpu = meter('CSB writes', 16, 'csb_writes');
        this.memory = meter('Last write', 32, 'last_write');
        this.bus = meter('AXI reads', 16, 'reads');
        this.display = meter('Checked bytes', 16, 'checked');
        break;
      case 'sparc_t2':
        this.input = meter('Enabled', 8, 'enabled');
        this.cpu = meter('Pick mask', 8, 'pick');
        this.memory = meter('Last address', 32, 'wb_address');
        this.bus = meter('Dual picks', 16, 'dual_picks');
        this.display = meter('Inverted', 8, 'inverted');
        break;
      case 'a2o':
        this.input = meter('Chains', 3, 'chains');
        this.cpu = meter('Completion PC', 22, 'pc');
        this.memory = meter('Last address', 32, 'wb_address');
        this.bus = meter('Transfers', 16, 'requests');
        this.display = meter('Product', 32, 'result');
        break;
      case 'boom':
        this.input = meter('Pattern', 32, 'pattern');
        this.cpu = meter('Commits', 16, 'commits');
        this.memory = meter('Last address', 32, 'tl_address');
        this.bus = meter('Requests', 16, 'requests');
        this.display = meter('Count', 32, 'result');
        break;
      case 'sparc_t1':
        this.input = meter('At barrier', 32, 'arrived');
        // The physical board settles thousands of pad events before
        // the first post-reset clock. Keep these separate from retirement.
        this.pads = meter('Pad events', 32, 'pad_events');
        this.ready = read('ready');
        this.cpu = meter('W-stage samples', 32, 'retired');
        this.memory = meter('Translated stores', 8, 'stores');
        this.bus = meter('DRAM reads', 32, 'dram_reads');
        this.display = meter('Good traps', 32, 'good');
        break;
      case 'ao486_cpu':
      case 'ao486': {
        this.cpu = meter('EIP', 32, 'trace_wr_eip');
        const address = read('avm_address');
        this.memory = new Meter('Address', 32, () => {
          const word = address();
          return word == null ? null : word * 4;
        });
        const request = strobes(read('avm_read'), read('avm_write'));
        const wait = read('avm_waitrequest'), lanes = read('avm_byteenable');
        this.direction = () => {
          const op = wait() === 0 ? request() : null;
          return op === 'write' && lanes() === 0 ? null : op;
        };
        // Avalon returns a read burst on later clocks, independently of
        // the request strobes and address currently visible at the pins.
        const valid = read('avm_readdatavalid'), data = read('avm_readdata');
        this.dataIn = () => valid() === 1 ? data() : null;
        this.dataOut = read('avm_writedata');
        this.input = new Meter('Keys', 32, hostCounter(sim, 'keyboard_count'));
        this.display = sim.has_signal('vga_writes') ? meter('VGA writes', 32, 'vga_writes') : new Meter('VGA text');
        this.floppy = new FloppyMeter(hostCounter(sim, 'floppy_sectors_read'),
          hostCounter(sim, 'floppy_sectors_written'), hostCounter(sim, 'floppy_last_lba'));
        break;
      }
      case 'riscv':
      case 'riscv_linux':
      case 'riscv_pipeline':
        this.cpu = this.runner === 'riscv_pipeline' ? meter('Fetch PC', 32, 'inst_addr') : meter('PC', 32, 'debug_pc');
        this.memory = meter('Data address', 32, 'data_addr');
        this.direction = strobes(read('data_re'), read('data_we'));
        this.dataIn = read('data_rdata');
        this.dataOut = read('data_wdata');
        this.input = new Meter('UART RX');
        this.display = new Meter('TX bytes', 32, () => sim.runner_riscv_uart_tx_len?.() ?? null);
        break;
      default: {
        if (isHistorical(runner)) {
          const parts = instruments[runner].instruments;
          for (const part of ['input', 'cpu', 'memory', 'bus', 'display'] as const) {
            const { label, bits, pin } = parts[part];
            this[part] = meter(label, bits, pin);
          }
          break;
        }
        const inputs = sim.input_names?.() ?? [], outputs = sim.output_names?.() ?? [];
        const ports = new Set([...inputs, ...outputs]);
        this.input = representative(sim, meta, inputs, 'Input');
        this.display = representative(sim, meta, outputs, 'Output');
        this.cpu = representative(sim, meta, meta?.names?.filter(name => !ports.has(name)) ?? [], 'Internal');
      }
    }
    if (this.memory.bits && !this.bus.bits) this.bus = new Meter('Data', this.memory.bits === 32 ? 32 : 8);
    this.snapshot = {
      cpu: this.cpu, cpu1: this.cpu1, memory: this.memory, bus: this.bus, input: this.input,
      display: this.display, sound: this.sound, floppy: this.floppy, operation: null,
      address: null, addressBits: this.memory.bits, data: null, dataBits: this.bus.bits
    };
  }

  reset() {
    this.cycle = undefined;
  }

  /** Reuses one snapshot. Callers retaining a history must copy the fields they need. */
  sample(cycle: number, batch?: ActivityBatch | null, now = performance.now()): ActivitySnapshot {
    const first = this.cycle == null || cycle < this.cycle;
    // A status repaint can replay the last batch while paused. Count it once.
    const advanced = !first && cycle !== this.cycle;
    const fade = Math.max(0, now - this.time) / 800;
    this.cycle = cycle;
    this.time = now;
    const view = this.snapshot;
    const operation = this.direction();
    const ao486 = isAo486Runner(this.runner);
    const data = operation === 'write' ? this.dataOut()
      : operation === 'read' || this.runner === 'apple2' || ao486 ? this.dataIn() : null;
    const cpu = this.pads && this.ready() === 0 ? this.pads : this.cpu;
    cpu.observe(first || cpu !== view.cpu, fade);
    view.cpu = cpu;
    this.memory.observe(first, fade);
    if (isProcessor(this.runner)) {
      this.input.observe(first, fade);
      this.bus.observeCount(first, fade);
      this.display.observe(first, fade);
      return view;
    }
    if (this.runner === 'sparc64') {
      this.cpu1.observe(first, fade);
      this.bus.observeCount(first, fade);
      this.display.observe(first, fade);
      view.operation = operation;
      view.address = this.memory.value;
      view.data = data;
      return view;
    }
    this.bus.observe(first, fade, advanced && operation !== view.operation, data);
    this.bus.label = operation === 'write' ? 'Write' : ao486 && data != null ? 'Read data' : operation === 'read' ? 'Read'
      : this.runner === 'apple2' ? 'RAM out' : 'Data';
    if (ao486) {
      this.floppy.sample(first, fade);
      this.input.observeCount(first, fade);
    } else {
      const consumed = advanced && !!batch?.key_cleared;
      this.input.observe(first, fade, consumed || !!batch?.inputSent,
        this.runner === 'gameboy' ? batch?.joystick : undefined);
      if (consumed) this.input.label = 'Consumed';
      else if (batch?.inputSent) this.input.label = 'Sent';
    }
    const screenWrite = operation === 'write' && (view.operation !== operation ||
      this.memory.value !== view.address || data !== view.data) && screenAddress(this.runner, this.memory.value);
    this.display.observe(first, fade, advanced && (!!batch?.text_dirty || screenWrite));
    this.sound.observe(first, fade, advanced && (batch?.speaker_toggles ?? 0) > 0);
    view.operation = operation;
    view.address = this.memory.value;
    view.data = data;
    return view;
  }
}
