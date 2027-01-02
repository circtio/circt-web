import { interactiveMode } from './historical_timing';
import type { WasmIrSimulator } from '../sim/runtime/wasm_ir_simulator';
import type { Execution } from '../sim/runtime/machine_protocol';
import { drawingVariant, experiments, type Processor } from './experiments';

import { historicalPanels } from './historical_models';
import { isHistorical, validateMedia } from './history';

export class ProcessorBoard {
  private readonly interactive: number;
  variant: number;
  finished?: Execution['finished'];
  private drawing?: Uint8Array;
  private media?: Uint8Array;

  constructor(private sim: WasmIrSimulator, private id: Processor, variant: unknown) {
    if (sim.runner_kind() !== 'processor' || typeof sim.instance.exports.processor_reset !== 'function') {
      throw new Error(experiments[id].label + ' requires its Verilator model');
    }
    this.variant = typeof variant === 'number' && Number.isInteger(variant) &&
      variant >= 0 && variant < experiments[id].variants.length ? variant : experiments[id].default;
    this.interactive = interactiveMode(id);
    this.reset();
  }

  get localMedia() { return !!this.media; }

  panel() {
    if (!isHistorical(this.id)) return;
    const wasm = this.sim.instance.exports;
    const length = wasm.retro_size(this.sim.ctx);
    const ptr = wasm.retro_panel(this.sim.ctx);
    if (!ptr || length !== historicalPanels[this.id].panel) throw new Error('Unexpected panel dimensions');
    return new Uint8Array(this.sim.memoryBuffer(), ptr, length).slice();
  }

  input(word: number) {
    if (!isHistorical(this.id) || !Number.isInteger(word) || word < 0 || word > 0xffffffff) return false;
    this.sim.instance.exports.retro_input(this.sim.ctx, word);
    return true;
  }

  reset(variant = this.variant, image?: Uint8Array, media?: Uint8Array | null) {
    // undefined retains the cartridge on Reset, null ejects it. A URL
    // never selects a file. Validate before replacing the running board.
    if (media != null) validateMedia(this.id, media);
    const cart = media === undefined ? this.media : media?.slice();
    const wasm = this.sim.instance.exports;
    const custom = this.id === 'nvdla' && variant === drawingVariant;
    if (custom) {
      const pixels = image ?? this.drawing;
      if (!(pixels instanceof Uint8Array) || pixels.length !== 28 * 28) {
        throw new Error('Expected a 28 × 28 MNIST image');
      }
      this.drawing = new Uint8Array(pixels);
      new Uint8Array(wasm.memory.buffer, wasm.nvdla_input(), pixels.length).set(this.drawing);
    } else if (image) {
      throw new Error('Only NVDLA handwriting accepts an image');
    }
    if (!Number.isInteger(variant) || variant < 0 || (!custom && variant >= experiments[this.id].variants.length) ||
      !wasm.processor_reset(this.sim.ctx, variant)) {
      throw new Error('Could not reset the processor board');
    }
    if (cart) {
      const ptr = this.sim.alloc(cart.length);
      try {
        new Uint8Array(this.sim.memoryBuffer(), ptr, cart.length).set(cart);
        if (!wasm.retro_load(this.sim.ctx, ptr, cart.length)) throw new Error('Image rejected by the board');
      } finally {
        this.sim.dealloc(ptr, cart.length);
      }
    }
    this.media = cart;
    if (!custom) this.drawing = undefined;
    this.variant = variant;
    this.finished = undefined;
  }

  run(count: number, interactive: boolean) {
    if (this.finished) return 0;
    const before = this.id === 'sparc_t1' ? this.sim.peek('pad_events') : 0;
    const ran = this.sim.instance.exports.processor_run(this.sim.ctx, count, interactive ? this.interactive : 0);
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
