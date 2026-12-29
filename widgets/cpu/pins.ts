import type { WasmIrSimulator } from '../../app/components/sim/runtime/wasm_ir_simulator';
import pins from '../models/probe_names.json';

/** Both CPU8 programs and the compact examples use these same physical pins. */
export function cpuPins(sim: WasmIrSimulator): Record<string, number> {
  const values: Record<string, number> = { pc_reg__en: sim.peek('pc_reg__en') };
  for (const id of pins.cpu) values[id] = sim.peek(id === 'zero' ? 'zero_flag_out' : id);
  return values;
}
