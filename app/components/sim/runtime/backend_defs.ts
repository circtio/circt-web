export const BROWSER_BACKEND_IDS = Object.freeze(['interpreter', 'compiler', 'arcilator', 'verilator']);

export const BACKEND_DEFS = {
  interpreter: {
    id: 'interpreter',
    label: 'Interpreter',
    wasmPath: './assets/pkg/ir_interpreter.wasm',
    corePrefix: 'sim',
    allocPrefix: 'sim',
    createFn: 'sim_create',
    destroyFn: 'sim_destroy',
    freeErrorFn: 'sim_free_error'
  },
  jit: {
    id: 'jit',
    label: 'JIT',
    wasmPath: './assets/pkg/ir_jit.wasm',
    corePrefix: 'sim',
    allocPrefix: 'sim',
    createFn: 'sim_create',
    destroyFn: 'sim_destroy',
    freeErrorFn: 'sim_free_error'
  },
  compiler: {
    id: 'compiler',
    label: 'Compiler (AOT)',
    wasmPath: './assets/pkg/ir_compiler.wasm',
    corePrefix: 'sim',
    allocPrefix: 'sim',
    createFn: 'sim_create',
    destroyFn: 'sim_destroy',
    freeErrorFn: 'sim_free_error'
  },
  arcilator: {
    id: 'arcilator',
    sampledPins: true,
    label: 'Arcilator (CIRCT)',
    wasmPath: './assets/pkg/apple2_arcilator.wasm',
    corePrefix: 'sim',
    allocPrefix: 'sim',
    createFn: 'sim_create',
    destroyFn: 'sim_destroy',
    freeErrorFn: 'sim_free_error'
  },
  verilator: {
    id: 'verilator',
    sampledPins: true,
    label: 'Verilator',
    wasmPath: './assets/pkg/apple2_verilator.wasm',
    corePrefix: 'sim',
    allocPrefix: 'sim',
    createFn: 'sim_create',
    destroyFn: 'sim_destroy',
    freeErrorFn: 'sim_free_error'
  }
};

export interface SnapshotSource {
  features?: { sampledPins?: boolean; settledBus?: boolean };
  runner_kind?(): string | null;
}

// Some RV32 runners drive these inputs inside the clock tick, then
// release them. A zero in the resulting slot is not a measured RAM word.
// This affects live readouts only. Keep native tracing and stepping intact.
export function canSamplePin(sim: SnapshotSource, name: string) {
  return (name !== 'inst_data' && name !== 'data_rdata') ||
    !sim.features?.sampledPins || sim.features.settledBus || sim.runner_kind?.() !== 'riscv';
}

export function getBackendDef(id: Unsafe) {
  if (id && (BACKEND_DEFS as Record<string, Unsafe>)[id]) {
    return (BACKEND_DEFS as Record<string, Unsafe>)[id];
  }
  return BACKEND_DEFS.interpreter;
}

// The default precompiled binaries contain Apple II. They cannot run an
// unrelated IR simply because it exposes similar ports or a matching ABI.
export function supportsRunnerBackend(preset: Record<string, unknown>, backend: string): boolean {
  if (preset.simulators && typeof preset.simulators === 'object') {
    return Object.hasOwn(preset.simulators, backend);
  }
  if (backend === 'interpreter') return true;
  if (preset.usesManualIr) return false;
  if (preset.id === 'apple2') return ['arcilator', 'verilator', 'compiler'].includes(backend);
  const path = preset[backend + 'WasmPath'];
  return typeof path === 'string' && path.trim().length > 0;
}
