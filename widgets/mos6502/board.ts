import { describeLocalPlan } from '../../app/components/sim/runtime/execution_plan';
import { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';
import { createWasmImportObject } from '../../app/components/sim/controllers/runtime_controller';
import type { ReadAsset } from '../machine';

/** The standalone core and its memory bridge. The caller supplies the program,
 * the RAM image and the stopping condition. No instruction is emulated here. */
export async function createBoard(read: ReadAsset) {
  const [wasm, plan] = await Promise.all([
    read('assets/pkg/ir_compiler_mos6502.wasm'), read('widgets/models/mos6502.rhdp')
  ]);
  const module = await WebAssembly.compile(wasm as Uint8Array<ArrayBuffer>);
  const instance = new WebAssembly.Instance(module, createWasmImportObject());
  const sim = new WasmIrSimulator(instance, describeLocalPlan(plan), 'compiler', 14, plan);
  if (sim.runner_kind() !== 'mos6502') {
    sim.destroy();
    throw new Error('Expected the standalone MOS 6502');
  }
  const pin = (name: string): number => sim.peek(name);
  function drive(name: string, value: number) {
    if (!sim.poke(name, value)) throw new Error('Invalid MOS 6502 input ' + name);
  }

  function clock() {
    if (sim.runner_run_cycles(1)?.cycles_run !== 1) throw new Error('MOS 6502 clock stalled');
  }

  function reset(entry: number) {
    sim.reset();
    drive('rdy', 1);
    drive('rst', 1);
    clock();
    drive('rst', 0);
    // The stand-alone harness supplies PC through the debug input during
    // reset. Release it before the opcode fetch, including on every replay.
    drive('ext_pc_load_data', entry);
    drive('ext_pc_load_en', 1);
    for (let i = 0; i < 16 && !pin('sync'); i++) clock();
    drive('ext_pc_load_en', 0);
    if (!pin('sync') || pin('addr') !== entry) throw new Error('MOS 6502 did not reach the first fetch');
  }

  function registers() {
    return {
      pc: pin('reg_pc'), reg_a: pin('reg_a'), reg_x: pin('reg_x'), reg_sp: pin('reg_sp'), reg_p: pin('reg_p'),
      opcode: pin('decoder__opcode'), mode: pin('decoder__addr_mode'), baseCycles: pin('decoder__cycles_base'),
      operand: pin('ir__operand'), latch: pin('alatch_addr'), ptrHi: pin('acalc_ptr_addr_hi'),
      effective: pin('agen_eff_addr'), nextAddr: pin('addr'), nextSync: pin('sync'), cpuHalted: pin('halted')
    };
  }

  function step() {
    // In the low phase the bridge sees this bus request. At the rising edge
    // data_in still holds that read, while addr may already point elsewhere.
    const addr = pin('addr'), state = pin('state'), sync = pin('sync'), rw = pin('rw');
    const loadLo = pin('ir__load_operand_lo'), loadHi = pin('ir__load_operand_hi');
    const data_out = pin('data_out');
    clock();
    return { addr, state, sync, rw, loadLo, loadHi, data_out, data: pin('data_in'), ...registers() };
  }

  return {
    load(address: number, bytes: ArrayLike<number>) {
      if (!sim.runner_load_memory(Uint8Array.from(bytes), address)) throw new Error('Unable to load MOS 6502 memory');
    },
    read(address: number): number {
      const bytes = sim.runner_read_memory(address, 1);
      if (bytes.length !== 1) throw new Error('Unable to read MOS 6502 memory');
      return bytes[0];
    },
    initial: () => ({ ...registers(), loadLo: pin('ir__load_operand_lo'), loadHi: pin('ir__load_operand_hi') }),
    reset, registers, step,
    close: () => sim.destroy()
  };
}
