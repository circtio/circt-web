import { GENERATED_RUNNER_PRESETS } from '../runner/config/generated_presets';
import { pipelineModelId } from './simulator';

// Both RV32 cores use the same memory map, UART and interpreter binary.
// Only the pipeline CPU, its circuit diagrams and its guest are distinct.
const rv32 = GENERATED_RUNNER_PRESETS.riscv;

export const pipelinePreset = {
  id: 'riscv_pipeline',
  label: 'RISC-V · Five-stage pipeline',
  simIrPath: './assets/rv32_pipeline/model.json',
  explorerIrPath: './assets/rv32_pipeline/hierarchy.json',
  schematicPath: './assets/rv32_pipeline/schematic.json',
  sourceBundlePath: './assets/rv32_pipeline/sources.json',
  preferredTab: 'ioTab',
  preferredBackend: 'interpreter',
  simulators: {
    interpreter: { ...rv32.simulators.interpreter, model_id: pipelineModelId }
  },
  traceEnabledOnLoad: false,
  defaultBin: {
    path: './assets/rv32_pipeline/uart.bin',
    space: 'main', offset: 0x80000000, startPc: '0x80000000', resetAfterLoad: true
  },
  timing: { cyclesPerHertz: 1, hertzLabel: 'RV32' },
  // Five clocks let samples cover every phase of the 8-clock print loop
  // and 6-clock input poll, including the branch flushes and stalls.
  defaults: { stepTicks: 1, runBatch: 5, uiUpdateCycles: 5, memoryFollowPc: false },
  io: {
    ...rv32.io,
    keyboard: { ...rv32.io.keyboard, upperCase: false },
    watchSignals: ['inst_addr', 'id_pc', 'ex_pc', 'mem_pc_plus4', 'wb_pc_plus4', 'stall', 'flush_if_id']
  }
};
