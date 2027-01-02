import { historicalHz } from '../../processors/historical_timing';
import { WorkerChannel } from './worker_channel';
import type { SimulationSource } from './simulation_worker';
import type {
  Advance, Execution, MachineCommand, MachineInit, MachineMetadata, MachineProgram, MachineResult, Snapshot, UartTail
} from './machine_protocol';

// Read-only, synchronous inspection of the last accepted hardware boundary.
// All operations that change the design are ordered commands to the worker.
export class WorkerSimulator {
  readonly boardHz?: number;
  readonly runnerId: string;
  private readonly channel: WorkerChannel<MachineInit, MachineCommand, MachineResult>;
  private readonly slots = new Map<string, number>();
  private readonly clocks = new Map<string, string>();
  private metadata!: MachineMetadata;
  private latest!: Snapshot;
  private live = '';
  private uart: UartTail = { length: 0, bytes: new Uint8Array() };
  private input: number[] = [];
  private stopped = false;
  private resetEpoch = 0;
  private panelEpoch = 0;
  finished?: Execution['finished'];
  private advancing?: Promise<MachineResult>;
  get generation() { return this.resetEpoch; }
  // A pending reset cancels earlier requests immediately. The current
  // display belongs to the old run until its replacement arrives.
  get panelGeneration() { return this.panelEpoch; }
  get closed() { return this.stopped; }
  get pendingAdvance() { return this.advancing; }

  constructor(source: SimulationSource, init: MachineInit, private failed: (error: Error) => void) {
    this.runnerId = String(init.preset.id);
    this.boardHz = historicalHz(init.preset.id);
    this.channel = new WorkerChannel('./assets/pkg/simulation_worker.js', source, init, error => {
      this.stopped = true;
      this.failed(error);
    });
  }

  // A paused archive preview can become the foreground simulator without
  // reconstructing memory, replaying inputs or issuing a second boot.
  adopt(id: string, backend: string, failed: (error: Error) => void): MachineMetadata {
    if (this.stopped || this.advancing || this.runnerId !== id || this.metadata?.backend !== backend) {
      throw new Error('Cannot open this simulation at the requested hardware boundary.');
    }
    this.failed = failed;
    return this.metadata;
  }

  private async execute(command: MachineCommand) {
    if (command.type !== 'input') this.flushInput();
    const reply = await this.channel.request(command);
    if (this.stopped) throw new Error('Simulation worker closed');
    if (command.type === 'program' && reply.ok || command.type === 'reset' || (command.type === 'trace' && command.action === 'clear')) this.live = '';
    if (reply.snapshot) {
      if (command.type === 'reset' && !reply.error) this.panelEpoch++;
      this.latest = reply.snapshot;
      if (reply.snapshot.uart) this.uart = reply.snapshot.uart;
      this.live += this.latest.trace.vcd;
    }
    return reply;
  }

  async boot() {
    const { metadata } = await this.execute({ type: 'boot' });
    if (!metadata || !this.latest) throw new Error('Missing simulation worker metadata');
    this.metadata = metadata;
    metadata.names.forEach((name, index) => this.slots.set(name, index));
    for (const [name, mode] of metadata.clocks) this.clocks.set(name, mode);
    return metadata;
  }

  async advance(batch: Omit<Advance, 'type'>) {
    const pending = this.advancing = this.execute({ type: 'advance', ...batch });
    try {
      const { execution } = await pending;
      if (!execution?.cycles_run && !execution?.finished && !execution?.sourceHit && !execution?.pendingClock) {
        throw new Error('Simulation worker did not advance');
      }
      this.finished = execution.finished;
      return execution;
    } finally {
      if (this.advancing === pending) this.advancing = undefined;
    }
  }

  get programPCs() { return this.latest?.programPCs; }
  get processorVariant() { return this.latest?.processorVariant; }
  get retroPanel() { return this.latest?.retroPanel; }
  get localMedia() { return this.latest?.localMedia; }
  async panelInput(word: number) { return (await this.io({ type: 'panelInput', word })).ok; }
  get dlaMemory() { return this.latest?.dlaMemory; }

  async loadProgram(program: MachineProgram) {
    this.resetEpoch++;
    this.input = [];
    const result = await this.execute({ type: 'program', program });
    if (!result.ok) throw new Error(result.error || 'Program could not be loaded');
    this.finished = undefined;
  }

  async reset(releaseCycles?: number, variant?: number, digitImage?: Uint8Array, media?: Uint8Array | null) {
    // Invalidate any multipart step immediately, before its outstanding
    // fragment can schedule work behind this reset.
    this.resetEpoch++;
    const result = await this.io({ type: 'reset', releaseCycles, ...(variant == null ? {} : { variant }),
      ...(digitImage ? { digitImage } : {}), ...(media !== undefined ? { media } : {}) });
    if (result.error) throw new Error(result.error);
    this.finished = undefined;
  }

  // Optional UI operations can outlive the runner that requested them.
  // A rejected request on a closed channel has already been reported or
  // intentionally cancelled by the user switching machines.
  private async io(command: MachineCommand): Promise<MachineResult> {
    try {
      return await this.execute(command);
    } catch (error) {
      if (this.stopped) return {};
      throw error;
    }
  }

  queueInput(byte: number) {
    this.input.push(byte);
    // Paste events deliver an entire line in one task. Flush earlier if
    // another operation needs to see those bytes before the next task.
    if (this.input.length === 1) queueMicrotask(() => this.flushInput());
  }

  private flushInput() {
    if (!this.input.length || this.stopped) return;
    const bytes = Uint8Array.from(this.input);
    this.input = [];
    void this.io({ type: 'input', bytes });
  }

  async readScreen(offset: number, length: number, mapped: boolean) {
    const reply = await this.io({ type: 'screen', offset, length, mapped });
    return reply.bytes ?? new Uint8Array();
  }

  mappedSound() { return this.latest.sound; }
  runner_riscv_uart_tx_len() { return this.uart.length; }
  runner_riscv_uart_tx_bytes(offset: number, length: number) {
    const start = offset - (this.uart.length - this.uart.bytes.length);
    return this.uart.bytes.subarray(Math.max(0, start), Math.max(0, start + length));
  }

  async memory_read(offset: number, length: number, { mapped = true, addressSpace = 0 } = {}) {
    const reply = await this.io({ type: 'read', offset, length, mapped, addressSpace });
    return reply.bytes ?? new Uint8Array();
  }

  async memory_write_byte(address: number, value: number, { mapped = true } = {}) {
    return !!(await this.io({ type: 'write', address, value, mapped })).ok;
  }

  async memory_load(bytes: Uint8Array, offset = 0) {
    return !!(await this.io({ type: 'load', offset, bytes, rom: false })).ok;
  }

  async runner_load_rom(bytes: Uint8Array, offset = 0) {
    return !!(await this.io({ type: 'load', offset, bytes, rom: true })).ok;
  }

  async runner_set_reset_vector(address: number) {
    return !!(await this.io({ type: 'resetVector', address })).ok;
  }

  get features() { return this.metadata.features; }
  runner_kind() { return this.metadata.runner; }
  runner_mode() { return this.metadata.runnerMode; }
  memory_mode() { return this.metadata.memoryMode; }
  input_names() { return this.metadata.inputNames; }
  output_names() { return this.metadata.outputNames; }
  signal_count() { return this.metadata.signalCount; }
  reg_count() { return this.metadata.registers; }
  clock_mode(name: string) { return this.clocks.get(name) ?? 'unknown'; }
  has_signal(name: string) { return this.slots.has(name); }
  get_signal_idx(name: string) { return this.slots.get(name) ?? -1; }
  peek(name: string) { return this.peek_by_idx(this.get_signal_idx(name)); }
  peek_by_idx(slot: number) { return this.latest.signals[slot] ?? 0; }

  async setTrace(action: 'start' | 'stop' | 'clear') {
    await this.execute({ type: 'trace', action });
  }

  async trace_to_vcd() {
    return (await this.execute({ type: 'vcd' })).vcd ?? '';
  }

  trace_enabled() { return this.latest.trace.enabled; }
  trace_change_count() { return this.latest.trace.changes; }
  // The session traces all available signals. A watch only selects a view.
  trace_add_signal(name: string) { return this.has_signal(name); }
  trace_take_live_vcd() {
    const chunk = this.live;
    this.live = '';
    return chunk;
  }

  destroy() {
    this.stopped = true;
    this.channel.destroy();
  }
}
