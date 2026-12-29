import { ao486Model } from './model';

// This board runs the complete CPU emitted by the workspace AO486 import.
// The PC bus and BIOS devices live in the simulation worker.
export const ao486Preset = {
  id: 'ao486',
  label: 'AO486 · MS-DOS 6.22',
  simIrPath: './assets/ao486/ports.json',
  explorerIrPath: './assets/ao486/hierarchy.json',
  preferredTab: 'ioTab',
  preferredBackend: 'verilator',
  simulators: { verilator: ao486Model },
  traceEnabledOnLoad: false,
  timing: { cyclesPerHertz: 1, hertzLabel: 'CPU' },
  defaults: { stepTicks: 1, runBatch: 2000, uiUpdateCycles: 2000 },
  io: {
    enabled: true,
    api: 'ao486',
    memory: { addressSpace: 16 * 1024 * 1024, dumpStart: 0x7c00, dumpLength: 512 },
    display: {
      enabled: true, mode: 'vga_text',
      text: { start: 0xb8000, width: 80, height: 25, rowStride: 160 }
    },
    keyboard: { enabled: true, mode: 'bios', upperCase: false },
    watchSignals: ['trace_wr_eip', 'avm_address', 'avm_read', 'avm_write', 'io_write_address']
  }
};
