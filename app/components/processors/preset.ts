import { experiments, firstDigit, processorIds, variantIndex, type Processor } from './experiments';
import { processorModels } from './bindings';
import { historicalBatch } from './historical_timing';
import { isHistorical } from './history';

export function processorPreset(id: Processor, search: string) {
  const { label, memory, watch, batch } = experiments[id];
  const variant = variantIndex(id, new URLSearchParams(search));
  const filters = id === 'nvdla' && variant < firstDigit;
  return {
    id, label, variant,
    simIrPath: './assets/processors/' + id + '/ports.json',
    explorerIrPath: './assets/processors/' + id + '/hierarchy.json',
    preferredTab: 'ioTab',
    preferredBackend: 'verilator',
    simulators: { verilator: processorModels[id] },
    traceEnabledOnLoad: false,
    timing: { cyclesPerHertz: 1, hertzLabel: id === 'nvdla' ? 'DLA' : isHistorical(id) ? 'Board' : 'CPU' },
    defaults: { stepTicks: 1, runBatch: historicalBatch(id, batch), uiUpdateCycles: id === 'sparc_t1' ? 1 : batch },
    io: {
      enabled: true, api: 'processor',
      memory: filters ? { addressSpace: 0xa00, dumpStart: 0x800, dumpLength: 128 } : memory,
      display: { enabled: true, mode: 'processor' },
      keyboard: { enabled: false },
      watchSignals: ['cycles', ...watch, 'status']
    }
  };
}

export function processorPresets(search: string) {
  return Object.fromEntries(processorIds.map(id => [id, processorPreset(id, search)]));
}
