import { SparcBoard } from '../../sparc64/board';
import { historicalBatch, historicalHz } from '../../processors/historical_timing';
import { ProcessorBoard } from '../../processors/board';
import { experiments, firstDigit, isProcessor, scoreAddress } from '../../processors/experiments';
import { Ao486Pc, pcCounters } from '../../ao486/pc';
import { isAo486Runner } from '../../ao486/preset';
import { Ao486System } from '../../ao486/system';
import { readMemoryWindow, writeMappedKey } from '../services/machine_io';
import { Apple2Keyboard, hasApple2Keyboard } from '../services/apple2_keyboard';
import { initializeTraceCapture } from '../services/trace_control';
import { programClock } from '../services/program_clock';
import { loadProgram, validateProgram } from '../services/program_loader';
import { resetBoard } from '../services/reset_sequence';
import { bootstrapMos6502Runner, initializeApple2Mode } from '../services/initializer_runtime_service';
import { resolveRunnerIoConfig } from '../../runner/lib/io_config';
import type { WasmIrSimulator } from '../runtime/wasm_ir_simulator';
import type {
  Advance, Execution, MachineCommand, MachineInit, MachineProgram, MachineMetadata, MachineResult, Snapshot
} from '../runtime/machine_protocol';

export function createMachine(sim: WasmIrSimulator, init: MachineInit, create?: () => WasmIrSimulator) {
  let program: MachineProgram | undefined;
  let probe: ReturnType<typeof programClock> | undefined;
  let pc: Ao486Pc | Ao486System | undefined;
  let sparc: SparcBoard | undefined;
  let processor: ProcessorBoard | undefined;
  let keyboard: Apple2Keyboard | undefined;
  let syncInstruction: (() => void) | undefined;
  const io = {
    enabled: false,
    ioConfig: resolveRunnerIoConfig(init.preset),
    baseRomBytes: null
  };
  const inputs: string[] = sim.input_names();
  const outputs: string[] = sim.output_names();
  // UI indices are stable slots in the snapshot, independent of the
  // particular backend's internal signal numbering and aliases.
  const names: string[] = [];
  let indices: number[] = [];
  for (const name of new Set([...init.names, ...inputs, ...outputs, ...init.clocks])) {
    const index = sim.get_signal_idx(name);
    if (index < 0 && !sim.has_signal(name)) continue;
    names.push(name);
    indices.push(index);
  }

  async function boot(): Promise<MachineMetadata> {
    const log: string[] = [];
    const watches: string[] = [];
    if (isProcessor(init.preset.id)) {
      const id = init.preset.id;
      processor = new ProcessorBoard(sim, id, init.preset.variant);
      io.enabled = true;
      watches.push(...io.ioConfig.watchSignals);
      runLimit = debugLimit = experiments[id].batch;
      if (historicalHz(id)) {
        // Grow from a small first call, without capping a 50 MHz board
        // at 65k ticks. Keep per-tick breakpoint probes on a separate budget.
        runCeiling = historicalBatch(id, runLimit);
        if (id === 'i4004') runLimit = runCeiling;
        debugLimit = Math.min(debugLimit, 64);
      }
      log.push(experiments[id].label + ' ready. Reset restarts the selected experiment.');
    } else if (init.preset.id === 'sparc64') {
      sparc = new SparcBoard(sim);
      io.enabled = true;
      watches.push(...io.ioConfig.watchSignals);
      log.push('SPARC64 ready. The two cores draw alternating rows of a Sierpiński triangle.');
    } else if (isAo486Runner(init.preset.id)) {
      if (!init.pcMedia || sim.runner_kind() !== 'ao486') throw new Error('AO486 requires its CPU and boot media');
      const autoStartupKey = init.preset.autoStartupKey !== false;
      pc = io.ioConfig.api === 'ao486_system'
        ? new Ao486System(sim, init.pcMedia, autoStartupKey) : new Ao486Pc(sim, init.pcMedia, autoStartupKey);
      io.enabled = true;
      watches.push(...io.ioConfig.watchSignals);
      const board = pc instanceof Ao486System ? 'AO486 system.v' : 'AO486 CPU with host peripherals';
      log.push(board + ' ready. Drive A is a read-only 1.44 MB floppy.');
      runLimit = 512;
    } else {
      // The source map contains lookup functions used only by the inspector.
      // It is loaded separately in the page. All guest assets stay here.
      await initializeApple2Mode({
        runtime: { sim },
        state: { apple2: io, backend: sim.backend.id },
        preset: { ...init.preset, defaultSrcmap: null },
        transferChunkBytes: init.transferChunkBytes,
        addWatchSignal: (name: string) => watches.push(name),
        fetchImpl: (path: string, options?: RequestInit) => fetch(new URL(path, init.baseURL), options),
        log: (message: string) => log.push(message)
      });
    }
    if (io.enabled && hasApple2Keyboard(sim, io.ioConfig.keyboard.mode)) {
      keyboard = new Apple2Keyboard(sim);
    }
    if (init.preset.id === 'riscv_linux' && Array.isArray(init.preset.defaultAssets)) {
      const offsets = init.preset.defaultAssets.map(asset => Number(asset.offset)).filter(Number.isSafeInteger);
      syncInstruction = sim.riscvInstructionSync(offsets);
      if (syncInstruction) {
        log.push('Linux image exceeds the interpreter instruction store. Synchronizing fetches from RAM.');
        runLimit = 8;
        syncInstruction();
      }
    }
    initializeTraceCapture(sim, !!init.traceEnabled);
    return {
      backend: sim.backend.id, features: sim.features, runner: sim.runner_kind(),
      runnerMode: sim.runner_mode(), memoryMode: sim.memory_mode(),
      inputNames: inputs, outputNames: outputs, names: pc instanceof Ao486Pc ? names.concat(pcCounters) : names,
      registers: sim.reg_count(), signalCount: sim.signal_count(),
      clocks: init.clocks.map(name => [name, sim.clock_mode(name)]),
      io, watches, log
    };
  }

  const retainsRiscvUart = sim.runner_kind() === 'riscv' &&
    (sim.backend.id === 'arcilator' || sim.backend.id === 'verilator');
  let uartLength = -1;

  async function install(image: MachineProgram): Promise<MachineResult> {
    if (processor) return { ok: false, error: 'This model runs a built-in workload. Choose a demo in System.' };
    const trace = sim.trace_enabled();
    let next = sim;
    try {
      // These HDL adapters reset the CPU but retain the UART RX queue and
      // devices. Arcilator's allocator cannot reuse a freed board context.
      // Only editor installs and resets get a fresh instance of that module.
      if (retainsRiscvUart) {
        validateProgram(image, init.preset.id);
        if (!create) throw new Error('Missing RISC-V worker instance factory');
        next = create();
      }
      const clock = programClock(next, image.id);
      const board = await loadProgram(next, image, init.preset.id);
      if (next !== sim) {
        indices = names.map(name => next.get_signal_idx(name));
        sim.destroy();
        sim = next;
      }
      program = image;
      probe = clock;
      pc = board.pc;
      sparc = board.sparc;
      uartLength = -1;
      // The region reserved for user RV32 images fits in the instruction
      // store. No Linux fetch mirroring or file-backed startup is needed.
      syncInstruction = undefined;
      if (keyboard) keyboard = new Apple2Keyboard(sim);
      initializeTraceCapture(sim, trace);
      return { ok: true, snapshot: snapshot() };
    } catch (error) {
      if (next !== sim) next.destroy();
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  function captureIo(frame: Snapshot) {
    if (probe) frame.programPCs = probe.positions();
    if (!io.enabled) return;
    const { sound } = io.ioConfig;
    if (sound.enabled && sound.mode === 'memory_mapped' && sound.addr != null) {
      frame.sound = sim.memory_read_byte(sound.addr, { mapped: true });
    }
    if (sim.runner_kind() === 'riscv') {
      const length = sim.runner_riscv_uart_tx_len();
      if (length !== uartLength) {
        uartLength = length;
        const count = Math.min(length, 65536);
        const bytes = count ? sim.runner_riscv_uart_tx_bytes(length - count, count) : new Uint8Array();
        frame.uart = { length, bytes };
      }
    }
  }

  function snapshot(): Snapshot {
    const enabled = sim.trace_enabled();
    let signals = sim.peekSignals(names, indices);
    if (pc instanceof Ao486Pc) {
      const extended = new Uint32Array(signals.length + pcCounters.length);
      extended.set(signals);
      extended.set(pc.counters(), signals.length);
      signals = extended;
    }
    const frame: Snapshot = {
      signals,
      trace: {
        enabled, changes: sim.trace_change_count(),
        vcd: enabled ? sim.trace_take_live_vcd() : ''
      }
    };
    captureIo(frame);
    if (processor) {
      frame.processorVariant = processor.variant;
      const panel = processor.panel();
      if (panel) {
        frame.retroPanel = panel;
        frame.localMedia = processor.localMedia;
      }
    }
    if (init.preset.id === 'nvdla') {
      // Sample the same AXI memory the board just clocked. This keeps
      // pixels, write coverage and the clock counter on one worker frame.
      const end = processor && processor.variant >= firstDigit ? scoreAddress + 16 : 0xa00;
      frame.dlaMemory = sim.memory_read(0, end);
    }
    return frame;
  }

  // Adjust the next run quantum to keep Pause and input responsive. A
  // single-step command always executes the full requested fragment.
  let runLimit = 4096;
  let runCeiling = 65536;
  let debugLimit = 64;
  function advance({ count, clock, key, breakpoints = [], source, interactive }: Advance): Execution {
    if (!source) probe?.clear();
    const check = source && probe?.check(source);
    const limit = breakpoints.length || check ? debugLimit : runLimit;
    const started = performance.now();
    if (interactive) count = Math.min(count, limit);
    const out: Execution = { cycles_run: 0, key_cleared: false, speaker_toggles: 0, text_dirty: false };
    const stops = breakpoints.map(bp => ({ ...bp, index: sim.get_signal_idx(bp.name) }));
    // One-clock breakpoint probes cannot signal a short batch at VSYNC.
    // Check that boundary explicitly after giving a matching probe priority.
    const picture = interactive && (stops.length || check) && init.preset.id === 'atari2600'
      ? sim.peek('frames') : undefined;
    const initial = check?.(false);
    if (initial) return { ...out, sourceHit: initial };
    while (out.cycles_run < count) {
      const ticks = stops.length || check || syncInstruction ? 1 : count - out.cycles_run;
      const runner = io.enabled && !keyboard && !pc && !sparc && !processor &&
        sim.runner_run_cycles(ticks, key ?? 0, key != null && !out.key_cleared);
      if (processor) {
        const ran = processor.run(ticks, !!interactive);
        out.cycles_run += ran;
        sim.captureTraceIfEnabled();
        if (processor.finished) {
          // A status or cycle breakpoint can coincide with the final edge.
          out.finished = processor.finished;
          if (!ran || !stops.length) return out;
        } else if (ran < ticks) {
          if (!out.cycles_run || !interactive || !historicalHz(init.preset.id)) {
            return { ...out, pendingClock: !out.cycles_run };
          }
          break;
        }
      } else if (sparc) {
        out.cycles_run += sparc.run(ticks);
        sim.captureTraceIfEnabled();
        if (sparc.finished) {
          out.finished = sparc.finished;
          return out;
        }
      } else if (pc) {
        if (key != null && !out.key_cleared) {
          pc.enqueue(key);
          out.key_cleared = true;
        }
        const batch = pc.run(ticks);
        out.cycles_run += ticks;
        if (batch) {
          out.speaker_toggles += batch.speaker_toggles;
          out.text_dirty ||= batch.text_dirty;
        }
        sim.captureTraceIfEnabled();
      } else if (keyboard) {
        keyboard.run(ticks, key, out);
        sim.captureTraceIfEnabled();
      } else if (runner && runner.cycles_run) {
        out.cycles_run += runner.cycles_run;
        out.speaker_toggles += runner.speaker_toggles;
        out.key_cleared ||= !!runner.key_cleared;
        out.text_dirty ||= !!runner.text_dirty;
        syncInstruction?.();
        sim.captureTraceIfEnabled();
      } else {
        if (clock) sim.run_clock_ticks(clock, ticks);
        else sim.run_ticks(ticks);
        out.cycles_run += ticks;
      }
      const sourceHit = check?.(true);
      if (sourceHit) return { ...out, sourceHit };
      for (const { name, index, value } of stops) {
        const current = index < 0 ? sim.peek(name) : sim.peek_by_idx(index);
        if (BigInt(current) === value) {
          out.hit = { signal: name, value };
          return out;
        }
      }
      if (out.finished) return out;
      if (picture !== undefined && sim.peek('frames') !== picture) break;
    }
    if (interactive) {
      const elapsed = Math.max(0.01, performance.now() - started);
      if (count === limit || elapsed > 12) {
        const ceiling = stops.length || check ? 65536 : runCeiling;
        const next = Math.max(1, Math.min(ceiling, limit * 2, Math.floor(12 * out.cycles_run / elapsed)));
        if (stops.length || check) debugLimit = next;
        else runLimit = next;
      }
    }
    return out;
  }

  return async (command: MachineCommand): Promise<MachineResult> => {
    switch (command.type) {
      case 'boot': return { metadata: await boot(), snapshot: snapshot() };
      case 'program': return install(command.program);
      case 'panelInput': return { ok: processor?.input(command.word) ?? false };
      case 'input': {
        if (processor) return { ok: false };
        if (pc) {
          for (const key of command.bytes) pc.enqueue(key);
          return { snapshot: snapshot() };
        }
        const keyboard = io.ioConfig.keyboard;
        if (keyboard.mode === 'uart') {
          sim.runner_riscv_uart_receive_bytes(command.bytes);
          return {};
        }
        for (const key of command.bytes) {
          writeMappedKey((addr, value) => sim.memory_write_byte(addr, value, { mapped: true }), keyboard, key);
        }
        return { snapshot: snapshot() };
      }
      case 'screen':
      case 'read': {
        const { offset, length, mapped, addressSpace } = command;
        if (command.type === 'screen') {
          if (pc) return { bytes: pc.screen() };
          if (sparc) return { bytes: sparc.screen() };
        }
        const read = (start: number, count: number) => pc
          ? pc.read(start, count) : sim.memory_read(start, count, { mapped });
        return { bytes: addressSpace
          ? readMemoryWindow(read, offset, length, addressSpace) : read(offset, length) };
      }
      case 'write': {
        // Keep guest-owned results read-only and never bypass the AO486 HDL cache.
        if (processor || sparc || pc instanceof Ao486System) return { ok: false };
        const ok = pc ? pc.write(command.address, Uint8Array.of(command.value))
          : sim.memory_write_byte(command.address, command.value, { mapped: command.mapped });
        if (program && ok && command.address >= program.address && command.address < program.address + program.bytes.length) {
          program = probe = undefined;
        }
        syncInstruction?.();
        return { ok, snapshot: snapshot() };
      }
      case 'load': {
        if (processor || sparc || pc instanceof Ao486System) return { ok: false };
        const ok = pc ? !command.rom && pc.write(command.offset, command.bytes)
          : command.rom ? sim.runner_load_rom(command.bytes, command.offset)
          : sim.memory_load(command.bytes, command.offset, { isRom: false });
        if (ok) program = probe = undefined;
        syncInstruction?.();
        return { ok, snapshot: snapshot() };
      }
      case 'resetVector': {
        const ok = !processor && !(pc instanceof Ao486System) && sim.runner_set_reset_vector(command.address);
        if (ok && program) {
          program = probe = undefined;
          return { ok, snapshot: snapshot() };
        }
        return { ok };
      }
      case 'vcd': return { vcd: sim.trace_to_vcd() };
      case 'trace':
        if (command.action === 'start') {
          sim.trace_start();
          sim.trace_capture();
        } else if (command.action === 'stop') sim.trace_stop();
        else sim.trace_clear();
        return { snapshot: snapshot() };
      case 'reset': {
        if (program) return install(program);
        // A normal board reset preserves guest RAM and disk. Match the IR
        // simulators' empty console without discarding the loaded images.
        if (retainsRiscvUart) sim.runner_riscv_clear_uart_tx();
        uartLength = -1;
        const enabled = sim.trace_enabled();
        if (processor) processor.reset(command.variant, command.digitImage, command.media);
        else if (sparc) sparc.reset();
        else if (pc instanceof Ao486System) pc.reset();
        else if (command.releaseCycles == null) sim.reset();
        else resetBoard(sim, command.releaseCycles);
        if (init.preset.id === 'mos6502') await bootstrapMos6502Runner({ sim });
        if (pc instanceof Ao486Pc) pc = new Ao486Pc(sim, pc.media, pc.autoStartupKey);
        if (keyboard) keyboard = new Apple2Keyboard(sim);
        syncInstruction?.();
        initializeTraceCapture(sim, enabled);
        return { snapshot: snapshot() };
      }
      case 'advance': return { execution: advance(command), snapshot: snapshot() };
    }
  };
}
