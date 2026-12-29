import { describeLocalPlan } from '../../app/components/sim/runtime/execution_plan';
import { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';
import { createWasmImportObject } from '../../app/components/sim/controllers/runtime_controller';
import type { Machine, ReadAsset } from '../machine';
import type { Command, Sample } from '../protocol';

const start = 0x8000;
const defaults = { program: 0, pointer: 0xff, m1200: 0x78, m12fe: 0x34, m12ff: 0x56, m1300: 0x9a };
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, Math.trunc(value)));

/** One absolute or indirect jump on the standalone handwritten core.
 * The board supplies RAM. All bus addresses come from the CPU itself. */
export async function createMos6502(read: ReadAsset, inspect = false): Promise<Machine> {
  const [wasm, plan] = await Promise.all([
    read('assets/pkg/ir_compiler_mos6502.wasm'), read('widgets/models/mos6502.rhdp')
  ]);
  const module = await WebAssembly.compile(wasm as Uint8Array<ArrayBuffer>);
  const instance = new WebAssembly.Instance(module, createWasmImportObject());
  const sim = new WasmIrSimulator(instance, describeLocalPlan(plan), 'compiler', 14, plan);
  const pin = (name: string): number => sim.peek(name);
  let settings = { ...defaults };
  let bus: Sample['pins'] = {};
  let trace: Sample[] = [];
  let ticks = 0;
  const lastRead = () => settings.program ? 5 : 7;

  function drive(name: string, value: number) {
    if (!sim.poke(name, value)) throw new Error('Invalid MOS 6502 input ' + name);
  }

  function clock() {
    if (sim.runner_run_cycles(1)?.cycles_run !== 1) throw new Error('MOS 6502 clock stalled');
  }

  // SYNC marks the next opcode fetch. Stop the experiment before that fetch
  // so an arbitrary user-selected destination is never executed.
  function finished() {
    return ticks > 0 && pin('sync') === 1;
  }

  function sample(): Sample {
    return { ticks, pins: {
      ...settings, ...bus,
      opcode: pin('decoder__opcode'), mode: pin('decoder__addr_mode'), baseCycles: pin('decoder__cycles_base'),
      operand: pin('ir__operand'), latch: pin('alatch_addr'),
      ...(inspect ? { ptrHi: pin('acalc_ptr_addr_hi'), effective: pin('agen_eff_addr') } : {}),
      pc: pin('reg_pc'), nextAddr: pin('addr'), halted: Number(finished())
    } };
  }

  function current(): Sample {
    return inspect ? { ...sample(), trace: trace.slice() } : sample();
  }

  function step() {
    if (finished()) return;
    // The runner bridges RAM in the low phase. By the rising edge data_in
    // holds that read, but addr has already advanced to the next access.
    const addr = pin('addr'), state = pin('state'), sync = pin('sync'), rw = pin('rw');
    const loadLo = pin('ir__load_operand_lo'), loadHi = pin('ir__load_operand_hi');
    if (rw !== 1) throw new Error('Unexpected write during MOS 6502 JMP');
    clock();
    const data = pin('data_in');
    ticks++;
    Object.assign(bus, { addr, data, state, sync, rw, loadLo, loadHi, ['addr' + ticks]: addr, ['data' + ticks]: data });
    if (finished() !== (ticks === lastRead())) throw new Error('Unexpected MOS 6502 JMP instruction length');
    if (inspect) trace.push(sample());
  }

  function replay(reads: number) {
    const { pointer, m1200, m12fe, m12ff, m1300 } = settings;
    if (!sim.runner_load_memory(Uint8Array.of(settings.program ? 0x4c : 0x6c, pointer, 0x12, 0x00), start)
        || !sim.runner_load_memory(Uint8Array.of(m1200), 0x1200)
        || !sim.runner_load_memory(Uint8Array.of(m12fe, m12ff, m1300), 0x12fe)) {
      throw new Error('Unable to load MOS 6502 memory');
    }

    sim.reset();
    drive('rdy', 1);
    drive('rst', 1);
    clock();
    drive('rst', 0);
    // Use the stand-alone core's debug PC input only during reset. Release
    // it before the first opcode is read, including on every replay.
    drive('ext_pc_load_data', start);
    drive('ext_pc_load_en', 1);
    for (let i = 0; i < 16 && !pin('sync'); i++) clock();
    drive('ext_pc_load_en', 0);
    if (!pin('sync') || pin('addr') !== start) throw new Error('MOS 6502 did not reach the first fetch');

    bus = { loadLo: pin('ir__load_operand_lo'), loadHi: pin('ir__load_operand_hi') };
    trace = [];
    ticks = 0;
    while (ticks < Math.min(reads, lastRead())) step();
  }

  function apply(command: Command): Sample {
    if (command.type === 'step') step();
    if (command.type === 'reset') replay(0);
    if (command.type === 'control' && Number.isFinite(command.value)) {
      const { name, value } = command;
      let reads = ticks;
      switch (name) {
        case 'program':
          if (value !== 0 && value !== 1) return current();
          settings.program = value;
          break;
        case 'pointer': settings.pointer = clamp(value, 0xfe, 0xff); break;
        case 'm1200': case 'm12fe': case 'm12ff': case 'm1300':
          settings[name] = clamp(value, 0, 0xff);
          break;
        case 'seek': reads = clamp(value, 0, lastRead()); break;
        case 'example':
          settings = { ...defaults, pointer: clamp(value, 0xfe, 0xff) };
          reads = lastRead();
          break;
        default: return current();
      }
      replay(reads);
    }
    return current();
  }

  try {
    if (sim.runner_kind() !== 'mos6502') throw new Error('Expected the standalone MOS 6502');
    replay(4); // Both operands have arrived. The next step reads the pointer.
    return { current, apply, close: () => sim.destroy() };
  } catch (error) {
    sim.destroy();
    throw error;
  }
}
