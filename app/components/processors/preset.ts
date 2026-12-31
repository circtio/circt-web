import { experiments, processorIds, variantIndex, type Processor } from './experiments';
import { processorModels } from './models';

export function processorPreset(id: Processor, search: string) {
  const { label, memory, watch, batch } = experiments[id];
  return {
    id, label,
    variant: variantIndex(id, new URLSearchParams(search)),
    simIrPath: './assets/processors/' + id + '/ports.json',
    explorerIrPath: './assets/processors/' + id + '/hierarchy.json',
    preferredTab: 'ioTab',
    preferredBackend: 'verilator',
    simulators: { verilator: processorModels[id] },
    traceEnabledOnLoad: false,
    timing: { cyclesPerHertz: 1, hertzLabel: id === 'nvdla' ? 'DLA' : 'CPU' },
    defaults: { stepTicks: 1, runBatch: batch, uiUpdateCycles: id === 'sparc_t1' ? 1 : batch },
    io: {
      enabled: true, api: 'processor', memory,
      display: { enabled: true, mode: 'processor' },
      keyboard: { enabled: false },
      watchSignals: ['cycles', ...watch, 'status']
    }
  };
}

export function processorPresets(search: string) {
  return Object.fromEntries(processorIds.map(id => [id, processorPreset(id, search)]));
}
