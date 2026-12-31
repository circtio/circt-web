import type { WasmIrSimulator } from '../sim/runtime/wasm_ir_simulator';
import type { Execution } from '../sim/runtime/machine_protocol';
import { experiments, type Processor } from './experiments';

export class ProcessorBoard {
  variant: number;
  finished?: Execution['finished'];

  constructor(private sim: WasmIrSimulator, private id: Processor, variant: unknown) {
    if (sim.runner_kind() !== 'processor' || typeof sim.instance.exports.processor_reset !== 'function') {
      throw new Error(experiments[id].label + ' requires its Verilator model');
    }
    this.variant = typeof variant === 'number' && Number.isInteger(variant) &&
      variant >= 0 && variant < experiments[id].variants.length ? variant : experiments[id].default;
    this.reset();
  }

  reset(variant = this.variant) {
    if (!Number.isInteger(variant) || variant < 0 || variant >= experiments[this.id].variants.length ||
      !this.sim.instance.exports.processor_reset(this.sim.ctx, variant)) {
      throw new Error('Could not reset the processor board');
    }
    this.variant = variant;
    this.finished = undefined;
  }

  run(count: number, interactive: boolean) {
    if (this.finished) return 0;
    const before = this.id === 'sparc_t1' ? this.sim.peek('pad_events') : 0;
    const ran = this.sim.instance.exports.processor_run(this.sim.ctx, count, Number(interactive));
    const status = this.sim.peek('status');
    if (status === 1) this.finished = 'passed';
    else if (status === 3) this.finished = 'timeout';
    else if (status) this.finished = 'failed';
    const padProgress = interactive && this.id === 'sparc_t1' && before !== this.sim.peek('pad_events');
    if (ran < 0 || ran > count || (!ran && !status && !padProgress)) {
      throw new Error('Invalid processor clock count');
    }
    return ran;
  }
}
