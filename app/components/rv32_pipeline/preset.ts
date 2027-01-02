import { GENERATED_RUNNER_PRESETS } from '../runner/config/generated_presets';
import { pipelineModelId, pipelineVerilator } from './simulator';

// Both RV32 cores use the same memory map, UART and interpreter binary.
// Verilator uses the separate five-stage RTL and its stage registers.
const rv32 = GENERATED_RUNNER_PRESETS.riscv;

export const pipelinePreset = {
  id: 'riscv_pipeline',
  label: 'RISC-V · Five-stage pipeline',
  simIrPath: './assets/rv32_pipeline/model.json',
  explorerIrPath: './assets/rv32_pipeline/hierarchy.json',
  schematicPath: './assets/rv32_pipeline/schematic.json',
  sourceBundlePath: './assets/rv32_pipeline/sources.json',
  preferredTab: 'ioTab',
  preferredBackend: 'verilator',
  simulators: {
    verilator: pipelineVerilator,
    interpreter: { ...rv32.simulators.interpreter, model_id: pipelineModelId }
  },
  traceEnabledOnLoad: false,
  defaultBin: {
    path: './assets/rv32_pipeline/uart.bin',
    space: 'main', offset: 0x80000000, startPc: '0x80000000', resetAfterLoad: true
  },
  timing: { cyclesPerHertz: 1, hertzLabel: 'RV32' },
  // Amortize worker snapshots across a long run. This quantum is coprime
  // with the 8-clock print loop and the 6-clock poll, so sampling sees both
  // stalls and branch flushes. Step and Slow still expose individual clocks.
  defaults: { stepTicks: 1, runBatch: 8191, uiUpdateCycles: 8191, memoryFollowPc: false },
  io: {
    ...rv32.io,
    keyboard: { ...rv32.io.keyboard, upperCase: false },
    watchSignals: ['inst_addr', 'id_pc', 'ex_pc', 'mem_pc_plus4', 'wb_pc_plus4', 'stall', 'flush_if_id']
  }
};
